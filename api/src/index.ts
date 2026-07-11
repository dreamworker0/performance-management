// .env 명시적 로드 — 다른 import보다 먼저 실행돼야 process.env가 채워진 상태로 모듈이 초기화됨.
// tsx watch는 .env를 자동 로드하지 않고, Prisma의 dotenv는 타이밍이 늦어 다른 키(KAKAO 등)에 닿지 않을 수 있음.
// cwd 의존성을 피하기 위해 이 파일 위치를 기준으로 ../.env(=api/.env)를 직접 읽어 파싱한다.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
{
  const here = dirname(fileURLToPath(import.meta.url));
  // 개발: src/index.ts → api/.env. 빌드 후: dist/index.js → api/.env. 두 경로 모두 ../.env.
  const candidates = [resolve(here, '../.env'), resolve(process.cwd(), '.env')];
  let loaded: string | null = null;
  for (const path of candidates) {
    if (!existsSync(path)) continue;
    try {
      const text = readFileSync(path, 'utf8');
      // BOM 제거 + 줄 단위 KEY=VALUE 파싱. 따옴표는 양쪽이 같으면 벗김.
      const clean = text.replace(/^\uFEFF/, '');
      for (const rawLine of clean.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eq = line.indexOf('=');
        if (eq <= 0) continue;
        const key = line.slice(0, eq).trim();
        let value = line.slice(eq + 1).trim();
        if (
          (value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))
        ) {
          value = value.slice(1, -1);
        }
        // 기존 환경변수(예: Cloud Run에서 주입된 값)는 덮어쓰지 않음
        if (process.env[key] === undefined) process.env[key] = value;
      }
      loaded = path;
      break;
    } catch (err) {
      console.error('[API] .env 파싱 실패:', path, err);
    }
  }
  if (loaded) console.log(`[API] .env 로드: ${loaded}`);
  else console.warn('[API] .env 파일을 찾지 못함 — 운영 환경변수에 의존');
}

// Sentry는 다른 모듈보다 먼저 init되어야 자동 계측이 정상 동작.
import { initSentry } from './lib/sentry.js';
initSentry();

import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import swaggerJSDoc from 'swagger-jsdoc';
import swaggerUi from 'swagger-ui-express';
import { errorHandler } from './middleware/errorHandler.js';
import apiRouter from './routes/index.js';
import { assertPiiKeyConfigured } from './lib/pii.js';
import { checkReadiness } from './lib/health.js';

// 운영에서 PII 암호화 키가 없거나 잘못되면 부팅 중단(fail-closed) — 개인정보 평문 저장 방지.
assertPiiKeyConfigured();

const app = express();
const PORT = process.env.PORT ?? 8080;

// ── 프록시 신뢰 ──────────────────────────────────────────────────
// Cloud Run은 단일 프록시(1홉)를 거쳐 X-Forwarded-For를 설정한다.
// 이를 신뢰해야 express-rate-limit이 실제 클라이언트 IP로 사용자를 구분한다.
// (미설정 시 모든 요청이 프록시 IP로 묶여 분당 300 제한이 전체 합산으로 동작)
// 'true'(전체 신뢰)가 아닌 1홉만 신뢰해 IP 스푸핑 여지를 줄인다.
app.set('trust proxy', 1);

// ── 보안 헤더 ────────────────────────────────────────────────────
app.use(helmet());

// ── CORS (프론트엔드 도메인만 허용) ─────────────────────────────
const allowedOrigins = (process.env.CORS_ORIGINS ?? 'http://localhost:5173').split(',');
app.use(cors({
  origin: (origin, cb) => {
    // origin이 없으면 같은 서버 또는 curl 등 → 허용
    if (!origin) { cb(null, true); return; }
    // 명시적 허용 목록
    if (allowedOrigins.includes(origin)) { cb(null, true); return; }
    // 개발 편의: localhost는 포트 무관 허용 (Vite가 5173→5174→... 로 자동 변경할 수 있음)
    if (/^http:\/\/localhost(:\d+)?$/.test(origin)) { cb(null, true); return; }
    cb(new Error('CORS 허용되지 않는 출처입니다.'));
  },
  credentials: true,
}));

// ── 기본 미들웨어 ────────────────────────────────────────────────
app.use(compression());
app.use(express.json({ limit: '1mb' }));

// ── Rate Limit (기관당 분당 300 요청) ───────────────────────────
app.use('/api', rateLimit({
  windowMs: 60_000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: '요청이 너무 많습니다. 잠시 후 다시 시도해주세요.' },
}));

// ── API 응답 캐시 금지 ──────────────────────────────────────────
// 인증된 API 응답(특히 /users/me)이 브라우저·CDN(Fastly)에 캐시되면,
// 미가입 시점의 404가 가입 후에도 재생되어 로그인이 막히는 문제가 있었다.
// 모든 /api 응답에 no-store를 강제해 어떤 캐시 계층도 보관하지 못하게 한다.
app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// ── Health Check ─────────────────────────────────────────────────
// Liveness — 프로세스 생존만 확인(의존성 점검 없음). 빠르게 200을 반환한다.
// Cloud Run liveness 프로브·단순 업타임 체크용.
app.get('/health', (_req, res) => res.json({ status: 'ok' }));

// Readiness — DB 연결·필수 설정을 확인해 트래픽을 받을 준비가 됐는지 반환한다.
// 실패 시 503. Cloud Run startup/readiness 프로브를 이 경로로 지정하면
// DB에 닿지 못하는 깨진 리비전이 트래픽을 받지 않는다.
//   gcloud run deploy ... --startup-probe httpGet.path=/health/ready,initialDelaySeconds=5,periodSeconds=10
app.get('/health/ready', async (_req, res) => {
  const { ready, checks } = await checkReadiness();
  res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'not_ready', checks });
});

// ── Swagger UI (OpenAPI 3.0) ─────────────────────────────────────
const swaggerOptions: swaggerJSDoc.Options = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: '실적관리프로그램 API',
      version: '1.0.0',
      description: '실적관리프로그램 백엔드 API 문서 (JSDoc Swagger)',
    },
    servers: [
      {
        url: 'http://localhost:8080',
        description: '로컬 개발 서버',
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
    },
    security: [
      {
        bearerAuth: [],
      },
    ],
  },
  apis: [
    resolve(dirname(fileURLToPath(import.meta.url)), './routes/*.ts'),
    resolve(dirname(fileURLToPath(import.meta.url)), './routes/*.js'),
  ],
};

const swaggerSpec = swaggerJSDoc(swaggerOptions);
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

// ── API 라우트 ───────────────────────────────────────────────────
app.use('/api', apiRouter);

// ── 에러 핸들러 ──────────────────────────────────────────────────
app.use(errorHandler);

const server = app.listen(PORT, () => {
  console.log(`[API] 실적관리 API 서버 시작 — port ${PORT}`);
  // 주요 외부 의존성 환경변수 로드 상태 — 누락 시 운영자가 즉시 알 수 있게 표시.
  const kakaoKey = process.env.KAKAO_REST_API_KEY;
  if (kakaoKey && kakaoKey.length > 0) {
    console.log(`[API] KAKAO_REST_API_KEY: 로드됨 (길이 ${kakaoKey.length})`);
  } else {
    console.warn('[API] ⚠ KAKAO_REST_API_KEY 미설정 — 행정동 자동 추론 비활성');
  }
});

// ── Graceful Shutdown ────────────────────────────────────────────
// Cloud Run은 새 리비전 배포·스케일다운 시 SIGTERM 후 10초 내 종료를 기대한다.
// 신규 연결을 끊고 진행 중인 요청을 마친 뒤 DB 커넥션을 정리해야
// 배포 중 요청 끊김·트랜잭션 강제 롤백을 막을 수 있다.
let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[API] ${signal} 수신 — graceful shutdown 시작`);
  // server.close: 신규 연결 거부, 진행 중 요청 완료 대기
  server.close(async () => {
    try {
      const { prisma } = await import('./lib/prisma.js');
      await prisma.$disconnect();
      console.log('[API] DB 연결 종료 완료');
    } catch (err) {
      console.error('[API] DB 연결 종료 실패:', err);
    }
    process.exit(0);
  });
  // Cloud Run 강제 종료(10초) 전에 자체 타임아웃으로 마무리
  setTimeout(() => {
    console.warn('[API] shutdown 타임아웃 — 강제 종료');
    process.exit(1);
  }, 8_000).unref();
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

export default app;
