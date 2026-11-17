import { PrismaClient } from '@prisma/client';
import { encryptProfileWriteData, encryptNestedProfileWrite, decryptResultDeep } from './pii.js';
import { invalidateAuthCacheForWrite } from './authUserCache.js';
import { withConnectRetry } from './dbConnectRetry.js';

// ── soft delete: 읽기 시 삭제된 레코드 자동 제외 ────────────────────────
// 확장이 모든 쿼리에 적용되므로 "서비스마다 필터를 흩뿌리다 하나 빠뜨려 누출"되는 위험이 없다.
// 복구·감사 등으로 삭제분을 조회하려면 where에 deletedAt를 명시하면(escape hatch) 유지된다.
//
// ⚠️ 저장소에 "삭제됨"을 나타내는 방식이 네 가지 병존한다(2026-09-03 전수 감사, DB 스키마 7.0).
//   1. PerformanceRecord — deletedAt + 아래 확장이 자동 제외 (이 파일)
//   2. Organization      — status + deletedAt + purgedAt (3단계 생애주기, 30일 유예 후 파기)
//   3. User              — status(EmploymentStatus) + disabledAt (재직 상태가 곧 차단)
//   4. Feedback          — 하드 삭제
// 각각 이유가 있어 생긴 차이지만(기관은 복구 기간이 필요하고, 직원은 재직 상태 자체가
// 도메인 개념이다), 새 모델을 추가할 때 어느 쪽을 따를지 판단할 기준이 없다.
// 통일 방향은 정하지 않았다 — 정할 때는 조회 경로(확장 자동 제외 vs 명시 필터)와
// 복구 요구사항을 같이 봐야 한다. 지금 손대면 네 도메인의 조회 규칙이 한꺼번에 바뀐다.
const SOFT_DELETE_MODELS = new Set(['PerformanceRecord']);
const SOFT_DELETE_READ_OPS = new Set([
  'findMany', 'findFirst', 'findFirstOrThrow', 'count', 'aggregate', 'groupBy',
]);

// ── 복호화 순회 대상 모델 ────────────────────────────────────────────
// 암호화 대상은 ClientProfile의 phone/address뿐이므로, 결과에 프로필이 섞일 수 있는
// 모델만 순회한다. 과거에는 모든 모델·모든 쿼리 결과를 전수 순회해서, 통계 조회처럼
// 수십만 행을 읽는 경로에서 한 건도 복호화하지 않으면서 전체 트리를 훑는 비용을 냈다.
//
// 목록 기준 — ClientProfile을 직접 조회하거나 relation으로 닿을 수 있는 모델.
// 누락 시 암호문이 그대로 응답에 나가는 방향으로 실패하므로 넉넉하게(보수적으로) 잡는다.
// Client를 include할 수 있는 모델은 전부 포함하고, 확실히 닿을 수 없는 것만 제외한다
// (User·Team·Organization·AdminDistrict·IncomeBracket·PartnerType·PartnerOrganization·
//  Payment·Feedback·CategoryYearPolicy — 여기에는 PII relation 경로가 없다).
//
// 새로 Client(또는 ClientProfile)를 include하는 모델이 생기면 여기에 추가해야 한다.
// 중첩 경유 복호화는 통합 테스트가 검증한다
// (__tests__/integration/dbConstraints.integration.test.ts).
const PII_MODELS = new Set([
  'ClientProfile',
  'Client',
  'PerformanceRecord',
  'ProgramEnrollment',
  'CounselingRecord',
  'ClientStatusChange',
  'Category',
]);

// ── ClientProfile 개인정보(연락처·주소) 투명 암·복호화 ──────────────
// 쓰기: clientProfile 직접 쓰기 + client 경유 중첩 쓰기의 PII 필드를 암호화.
// 읽기: 쿼리 결과 트리를 순회하며 enc:v1: 접두사 문자열만 복호화.
//   (Prisma result 확장은 relation 경유 조회에 적용되지 않는 버그가 있어 — prisma/prisma#25479 —
//    결과 후처리 방식을 쓴다. 어떤 중첩 깊이로 조회해도 동일하게 동작한다.)
// birthDate를 암호화하지 않는 이유는 lib/pii.ts 상단 주석 참고.

// ── ⚠️ DATABASE_URL은 로컬에서 운영을 가리키지 않는다 ──────────────────
// api/.env 의 DATABASE_URL은 Neon **개발 브랜치**(ep-broad-sea-…)이고,
// 운영은 별도 엔드포인트(ep-summer-sun-…)다. 둘 다 같은 Neon ap-southeast-1에
// 있어 호스트 문자열만으로는 구별되지 않는다.
//
// 그래서 `npx prisma migrate status` 같은 명령을 그냥 돌리면 개발 브랜치 상태가
// 나오는데, 이것을 운영 상태로 오인하기 쉽다. 2026-09-05 2차 감사에서 실제로
// 개발 브랜치의 미적용 마이그레이션 5건을 운영 드리프트로 읽었다(운영은 최신이었다).
//
// 어느 DB인지 가장 빠른 판별 신호는 performance_records 행 수다.
// 운영을 보려면 값을 화면에 띄우지 말고 그 세션에서만 덮어쓴다:
//   $env:DATABASE_URL = (gcloud secrets versions access latest \
//     --secret=DATABASE_URL --project=performance-management-e52ed)
//   ... ; Remove-Item Env:\DATABASE_URL
function createPrismaClient() {
  return new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
  }).$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          // soft delete: 읽기 연산에 deletedAt: null 자동 주입(명시 시 존중)
          if (model && SOFT_DELETE_MODELS.has(model) && SOFT_DELETE_READ_OPS.has(operation)) {
            const a = args as Record<string, unknown>;
            const where = (a.where ?? {}) as Record<string, unknown>;
            if (where.deletedAt === undefined) {
              where.deletedAt = null;
              a.where = where;
            }
          }

          // 쓰기 경로 암호화
          if (model === 'ClientProfile') {
            const a = args as Record<string, unknown>;
            if (operation === 'create' || operation === 'update' || operation === 'updateMany') {
              encryptProfileWriteData(a.data);
            } else if (operation === 'createMany') {
              const rows = Array.isArray(a.data) ? a.data : [a.data];
              for (const row of rows) encryptProfileWriteData(row);
            } else if (operation === 'upsert') {
              encryptProfileWriteData(a.create);
              encryptProfileWriteData(a.update);
            }
          } else if (model === 'Client') {
            const a = args as Record<string, unknown>;
            if (operation === 'create' || operation === 'update') {
              encryptNestedProfileWrite(a.data);
            } else if (operation === 'upsert') {
              encryptNestedProfileWrite(a.create);
              encryptNestedProfileWrite(a.update);
            }
          }

          // 새 연결 수립이 늦어 P1001이 나면 한 번 다시 시도한다(lib/dbConnectRetry.ts).
          // 위의 암호화는 이미 끝났으므로 같은 args로 다시 불러도 이중 암호화되지 않는다.
          const result = await withConnectRetry(() => query(args), model ? `${model}.${operation}` : operation);

          // 인증 캐시 무효화 — User·Organization 쓰기가 성공하면 이 인스턴스의 캐시를 지운다.
          // 쓰기 지점마다 붙이면 새 코드가 빠뜨리므로 여기 한 곳에서 한다(lib/authUserCache.ts).
          invalidateAuthCacheForWrite(model, operation, args);

          // 읽기 경로 복호화 — 중첩 include/select 어디에 있든 결과 트리에서 치환.
          // PII가 닿을 수 없는 모델(Category·User·Organization 등)은 순회를 건너뛴다.
          if (!model || PII_MODELS.has(model)) {
            decryptResultDeep(result);
          }
          return result;
        },
      },
    },
  });
}

type ExtendedPrismaClient = ReturnType<typeof createPrismaClient>;

const globalForPrisma = globalThis as unknown as { prisma?: ExtendedPrismaClient };

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
