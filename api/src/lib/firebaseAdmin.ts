// firebase-admin 14부터 레거시 네임스페이스 API(admin.apps·admin.credential·
// admin.auth·admin.app)가 제거됐다. 모듈러 API(firebase-admin/app, /auth)를 쓴다.
import { initializeApp, getApps, applicationDefault, cert, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { logger } from './logger.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

function initApp(): App {
  // 핫 리로드·중복 import로 두 번 초기화되는 것을 막는다.
  const existing = getApps();
  if (existing.length) return existing[0];

  // 운영(Cloud Run)에서는 런타임 서비스 계정의 ADC를 사용한다.
  // K_SERVICE는 Cloud Run이 자동 주입하는 환경변수. projectId를 명시해
  // 토큰 검증 "aud"를 FIREBASE_PROJECT_ID로 고정한다.
  if (process.env.K_SERVICE) {
    return initializeApp({
      credential: applicationDefault(),
      projectId: process.env.FIREBASE_PROJECT_ID,
    });
  }

  // 로컬 개발: 명시적으로 서비스 계정 JSON을 로드한다.
  // (gcloud ADC 캐시가 다른 프로젝트를 가리켜 "aud" 불일치가 나는 것을 방지)
  // api/src/lib → ../../ → api/firebase-service-account.json
  const serviceAccountPath = resolve(__dirname, '../../firebase-service-account.json');
  if (existsSync(serviceAccountPath)) {
    const serviceAccount = JSON.parse(readFileSync(serviceAccountPath, 'utf-8'));
    return initializeApp({
      credential: cert(serviceAccount),
      projectId: process.env.FIREBASE_PROJECT_ID,
    });
  }

  // CI·단위 테스트: 자격증명 파일이 없음. 토큰 검증은 테스트에서 모킹되므로
  // projectId만으로 초기화한다 — import 시점 크래시 방지가 목적.
  logger.warn('firebase-service-account.json 없음 — 자격증명 없이 초기화 (CI/테스트 전용)');
  return initializeApp({ projectId: process.env.FIREBASE_PROJECT_ID ?? 'test-project' });
}

export const app: App = initApp();
export const auth: Auth = getAuth(app);
