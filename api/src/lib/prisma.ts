import { PrismaClient } from '@prisma/client';
import { encryptProfileWriteData, encryptNestedProfileWrite, decryptResultDeep } from './pii.js';

// ── soft delete: 읽기 시 삭제된 레코드 자동 제외 ────────────────────────
// 확장이 모든 쿼리에 적용되므로 "서비스마다 필터를 흩뿌리다 하나 빠뜨려 누출"되는 위험이 없다.
// 복구·감사 등으로 삭제분을 조회하려면 where에 deletedAt를 명시하면(escape hatch) 유지된다.
const SOFT_DELETE_MODELS = new Set(['PerformanceRecord']);
const SOFT_DELETE_READ_OPS = new Set([
  'findMany', 'findFirst', 'findFirstOrThrow', 'count', 'aggregate', 'groupBy',
]);

// ── ClientProfile 개인정보(연락처·주소) 투명 암·복호화 ──────────────
// 쓰기: clientProfile 직접 쓰기 + client 경유 중첩 쓰기의 PII 필드를 암호화.
// 읽기: 쿼리 결과 트리를 순회하며 enc:v1: 접두사 문자열만 복호화.
//   (Prisma result 확장은 relation 경유 조회에 적용되지 않는 버그가 있어 — prisma/prisma#25479 —
//    결과 후처리 방식을 쓴다. 어떤 중첩 깊이로 조회해도 동일하게 동작한다.)
// birthDate를 암호화하지 않는 이유는 lib/pii.ts 상단 주석 참고.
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

          const result = await query(args);

          // 읽기 경로 복호화 — 중첩 include/select 어디에 있든 결과 트리에서 치환
          decryptResultDeep(result);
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
