/**
 * D10(organizationId 격리)의 기계 검사.
 *
 * .agent/agents.md §1.4 에서 D10 은 🔴 최상위(보안) 등급인데, 2026-09-05 2차 감사에서
 * 21개 금지 항목 중 **기계 검사가 붙은 것은 D1~D6(ESLint)·D9 일부·D20(CI)뿐**이고
 * D10 은 "문서만"이라는 것이 드러났다. 가장 무거운 규칙이 가장 약하게 지켜지고 있었다.
 *
 * 이 테스트는 api/src 전체를 정적 스캔해 조직 격리 조건 없이 여러 행을 건드리는
 * Prisma 호출을 잡는다. 2026-09-05 기준 위반 0건이며, 그 상태를 고정한다.
 *
 * ── 왜 단순 grep 이 아닌가 ────────────────────────────────────────
 * `where` 를 인라인으로 쓰지 않고 변수로 조립하는 코드가 많다(통계·내보내기·목록).
 * 인자 문자열만 보면 그런 호출이 전부 위반으로 잡혀 게이트가 소음이 된다 —
 * 실제로 순수 스캔은 136건 중 37건을 물었고, 조사해 보니 전부 정당했다.
 * 그래서 아래 다섯 가지를 구조적으로 인정한다. **줄 번호 화이트리스트는 쓰지 않는다**
 * (코드가 움직이면 썩고, 무엇을 왜 봐줬는지 남지 않는다).
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const API_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const SRC = join(API_ROOT, 'src');

/** 여러 행을 한 번에 건드리는 연산 — 격리가 빠지면 타 기관 데이터가 섞인다. */
const SCOPED_OPS = [
  'findMany',
  'findFirst',
  'updateMany',
  'deleteMany',
  'count',
  'aggregate',
  'groupBy',
] as const;

/**
 * 파일 단위 면제 — 전 기관을 보는 것이 목적인 라우터.
 * 라우터가 `requireSuperAdmin` 으로 등록돼 있다(api/src/routes/index.ts).
 * 새 파일을 여기 추가하려면 그 라우터가 정말 superAdmin 전용인지 먼저 확인한다.
 */
const SUPER_ADMIN_ONLY = new Map<string, string>([
  ['src/routes/platformStats.ts', 'requireSuperAdmin — 플랫폼 전체 집계가 목적'],
  [
    'src/services/platformStatsService.ts',
    'platformStats.ts 의 쿼리를 그대로 옮겨 담은 서비스(3차 라운드 W4). 쿼리는 무변경이고, ' +
      '유일한 호출자인 routes/platformStats.ts 가 requireSuperAdmin 뒤에 마운트돼 있다',
  ],
  ['src/routes/superAdmins.ts', 'requireSuperAdmin — 슈퍼관리자 계정 관리'],
  [
    'src/services/superAdminService.ts',
    'routes/superAdmins.ts 의 쿼리를 그대로 옮겨 담은 서비스(3차 라운드 W4). 쿼리는 무변경이고, ' +
      '호출자가 그 라우트 하나뿐이라 위 사유가 그대로 적용된다',
  ],
  [
    // 3차 라운드 W4에서 쿼리가 services/feedbackService.ts 로 옮겨갔다. 라우트 파일은
    // 더 이상 prisma 를 import 하지 않지만, 라우트가 다시 쿼리를 갖게 되면 사유가
    // 그대로 유효하므로 항목은 남겨 둔다.
    'src/routes/feedbacks.ts',
    '플랫폼 도메인(사용자→운영자). 읽기·답변·초안 경로가 전부 requireSuperAdmin이고, ' +
      '작성은 무소속 사용자도 해야 해서 orgGuard 앞에 등록돼 있다',
  ],
  [
    'src/services/feedbackService.ts',
    'routes/feedbacks.ts 의 쿼리를 그대로 옮겨 담은 서비스(3차 라운드 W4). 쿼리는 무변경이고, ' +
      '호출자가 그 라우트 하나뿐이라 위 사유가 그대로 적용된다',
  ],
]);

/**
 * 모델 단위 면제 — Organization 은 테넌트 그 자체라 organizationId 컬럼이 없다.
 * 이 모델의 격리는 라우트 권한(requireSuperAdmin)과 자기 참조 조건(id·applicantUid·
 * inviteCode)이 담당한다.
 */
const TENANT_ROOT_MODELS = new Set(['organization']);

/**
 * 모델 단위 면제 — 기관과 무관한 전역 데이터라 organizationId 컬럼이 없다.
 * 새 모델을 넣으려면 "모든 기관이 같은 값을 봐야 한다"가 참인지 먼저 확인한다.
 */
const GLOBAL_MODELS = new Map<string, string>([
  ['holiday', '전국 공휴일 — 공공데이터 포털 값의 캐시. 모든 기관이 같은 달력을 본다(2026-10-16 Firestore system/holidays 이관)'],
  ['holidayYear', '전국 공휴일을 연도별로 마지막에 받아 온 시각 — holiday 와 같은 전역 캐시'],
]);

/**
 * 호출부에서 이미 좁혀진 조건을 받아 쓰는 곳 — 이 파일 안에서는 격리를 확인할 수 없다.
 * 값으로 추적하려면 타입 검사기가 필요하고, 그건 이 게이트의 목적을 넘는다.
 * 대신 **호출자 전부를 눈으로 확인했다**(2026-09-05): exports.ts:50(2026-09-25 services/exportService.ts 로 이동), statisticsClientService.ts:58,
 * statisticsPerformanceService.ts:98·267·390 — 모두 organizationId 를 포함한다.
 */
const SCOPED_BY_CALLER = new Map<string, string>([
  [
    'src/lib/statsGuard.ts',
    'where 를 파라미터로 받는 가드 헬퍼. 호출자 3곳이 모두 organizationId 를 담아 넘긴다',
  ],
]);

/**
 * 다른 조건을 통해 전이적으로 격리되는 호출 — (파일, 모델) 단위로 사유를 남긴다.
 * 줄 번호를 쓰지 않는 이유: 코드가 움직이면 썩고, 무엇을 왜 봐줬는지가 남지 않는다.
 */
const TRANSITIVELY_SCOPED = new Map<string, string>([
  [
    'src/services/performanceRecordService.ts::programEnrollment',
    '직전 assertValidCategory(organizationId, …) 가 categoryId 의 소속을 검증한다. ' +
      '20260711000000_add_composite_tenant_fk 의 복합 FK 가 DB 수준에서도 교차 참조를 거부한다',
  ],
]);

function collectSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) {
      if (entry === '__tests__' || entry === 'node_modules') continue;
      collectSourceFiles(p, out);
    } else if (entry.endsWith('.ts') && !entry.endsWith('.d.ts')) {
      out.push(p);
    }
  }
  return out;
}

/** 여는 괄호에서 시작해 균형이 맞는 닫는 괄호까지 잘라낸다. */
function balancedSlice(src: string, open: number): string {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '(') depth++;
    else if (src[i] === ')') {
      depth--;
      if (depth === 0) return src.slice(open, i + 1);
    }
  }
  return src.slice(open);
}

/** 같은 파일에서 변수 선언을 찾아 organizationId 를 담는지 본다. */
function varHasOrgId(src: string, varName: string): boolean {
  // 같은 이름이 여러 번 선언될 수 있으므로(통계 서비스에 recordWhere 가 3개)
  // 하나라도 organizationId 가 없으면 통과시키지 않는다.
  const decls = [
    ...src.matchAll(new RegExp(String.raw`(?:const|let)\s+${varName}\b[^=;]*=\s*\{`, 'g')),
  ];
  if (decls.length === 0) return false;
  return decls.every((d) => {
    const braceOpen = src.indexOf('{', d.index! + d[0].length - 1);
    let depth = 0;
    let end = braceOpen;
    for (let i = braceOpen; i < src.length; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}') {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    return /organizationId/.test(src.slice(braceOpen, end + 1));
  });
}

/**
 * 조건을 변수로 조립해 넘긴 경우를 따라간다. 세 형태가 실제로 쓰인다:
 *   { where: recordWhere, ... }   통계 서비스
 *   { where, select, ... }        축약형 — 목록·내보내기
 *   (queryOptions as never)       인자 전체가 변수 — 실적 목록
 */
function scopedViaVariable(src: string, args: string): boolean {
  const inner = args.slice(1, -1).trim();

  // 인자 전체가 식별자인 형태
  const whole = inner.match(/^([A-Za-z_$][\w$]*)(?:\s+as\s+[\w<>[\]|.\s]+)?$/);
  if (whole) return varHasOrgId(src, whole[1]!);

  // where: someVar  /  where: someVar as never
  const named = args.match(/where:\s*([A-Za-z_$][\w$]*)\b(?!\s*:)/);
  if (named && named[1] !== 'where') return varHasOrgId(src, named[1]!);
  if (named && named[1] === 'where') return varHasOrgId(src, 'where');

  // { where, ... } 축약형
  if (/[{,]\s*where\s*[,}]/.test(args)) return varHasOrgId(src, 'where');

  return false;
}

// "id 로 한 건 집어 온 뒤 메모리에서 organizationId 를 대조"하는 패턴(verifiedRightAfter)을
// 면제하던 자리다. 실적 수정·삭제 2곳뿐이었고 2026-10-18 where 로 옮겨 면제를 지웠다 —
// 대조 한 줄이 빠지면 곧바로 교차 기관 쓰기라 단건 조회와 같은 이유로 인정하지 않는다.

interface Violation {
  file: string;
  line: number;
  model: string;
  op: string;
  snippet: string;
}

function scan(): { total: number; violations: Violation[] } {
  const files = collectSourceFiles(SRC);
  // tx 는 $transaction(async (tx) => …) 콜백의 클라이언트다. 예전에는 prisma. 만 봐서
  // 트랜잭션 안의 쿼리는 격리 검사를 통째로 건너뛰었다(2026-10-03 감사).
  const re = new RegExp(String.raw`(?:prisma|tx)\.([a-zA-Z]+)\.(` + SCOPED_OPS.join('|') + String.raw`)\s*[(<]`, 'g');

  let total = 0;
  const violations: Violation[] = [];

  for (const abs of files) {
    const rel = relative(API_ROOT, abs).split('\\').join('/');
    const src = readFileSync(abs, 'utf8');

    for (const m of src.matchAll(re)) {
      total++;
      const model = m[1]!;
      const op = m[2]!;

      if (SUPER_ADMIN_ONLY.has(rel)) continue;
      if (SCOPED_BY_CALLER.has(rel)) continue;
      if (TENANT_ROOT_MODELS.has(model)) continue;
      if (GLOBAL_MODELS.has(model)) continue;
      if (TRANSITIVELY_SCOPED.has(`${rel}::${model}`)) continue;

      const open = src.indexOf('(', m.index!);
      if (open < 0) continue;
      const args = balancedSlice(src, open);

      if (/organizationId/.test(args)) continue;
      if (scopedViaVariable(src, args)) continue;

      violations.push({
        file: rel,
        line: src.slice(0, m.index!).split('\n').length,
        model,
        op,
        snippet: args.replace(/\s+/g, ' ').slice(0, 100),
      });
    }
  }

  return { total, violations };
}

// ── 단건 조회(findUnique) ─────────────────────────────────────────
// 위 scan 은 여러 행을 건드리는 연산만 보고, findUnique 는 "id 로 한 건"이라 빠져 있었다.
// 그런데 실제 교차 기관 위험은 단건 경로에 몰려 있다 — 2026-09-25 평가에서
// `findUnique({ where: { id } })` 뒤 메모리 비교 11곳이 나왔다. 지금은 비교가 다 맞지만
// 한 줄만 빠져도 타 기관 이용자·직원을 읽고 고친다. 그래서 단건은 "직후 비교" 면제를
// 두지 않고, 쿼리 조건에 organizationId 가 있어야만 통과시킨다.

/** schema.prisma 에서 organizationId 컬럼을 가진 모델(=테넌트 격리 대상)을 읽는다. */
function tenantModels(): Set<string> {
  const schema = readFileSync(join(API_ROOT, 'prisma', 'schema.prisma'), 'utf8');
  const out = new Set<string>();
  for (const m of schema.matchAll(/model\s+(\w+)\s*\{([\s\S]*?)\n\}/g)) {
    if (/^\s*organizationId\s/m.test(m[2]!)) out.add(m[1]![0]!.toLowerCase() + m[1]!.slice(1));
  }
  return out;
}

/**
 * 로그인한 본인을 자기 uid 로 조회하는 형태 — 격리 대상이 아니다(자기 자신은 타 기관이 아니다).
 * uid 는 authenticate 가 검증한 토큰에서 온다.
 */
const SELF_LOOKUP = /where:\s*\{\s*id:\s*(?:uid|r\.uid|decoded\.uid)\s*\}/;

/**
 * (파일::함수) 단위 면제. 함수 이름으로 잡는 이유는 위와 같다 — 줄 번호는 썩는다.
 * 새 항목은 그 함수가 왜 기관 경계를 넘어 한 건을 봐야 하는지 적는다.
 */
const FIND_UNIQUE_EXEMPT = new Map<string, string>([
  [
    'src/services/userService.ts::restoreUser',
    'requireSuperAdmin 전용(routes/users.ts POST /restore). 복원 대상은 무소속이거나 차단된 계정이라 ' +
      '기관 조건으로 좁힐 수 없다 — 이메일로 찾은 Auth uid 의 PG 행 유무를 본다',
  ],
  [
    'src/lib/notification.ts::sendToUser',
    'FCM 토큰 한 칸만 읽는다. 누구에게 보낼지는 호출자가 기관 안에서 정한다',
  ],
]);

/** 인자에서 `where: { … }` 블록만 잘라낸다. 없으면 빈 문자열. */
function whereClause(args: string): string {
  const at = args.search(/\bwhere:\s*\{/);
  if (at < 0) return '';
  const braceOpen = args.indexOf('{', at);
  let depth = 0;
  for (let i = braceOpen; i < args.length; i++) {
    if (args[i] === '{') depth++;
    else if (args[i] === '}') {
      depth--;
      if (depth === 0) return args.slice(braceOpen, i + 1);
    }
  }
  return args.slice(braceOpen);
}

/** 매치 위치에서 거슬러 올라가 가장 가까운 함수 선언 이름을 찾는다. */
function enclosingFunction(src: string, index: number): string {
  const before = src.slice(0, index);
  const all = [...before.matchAll(/(?:function\s+([A-Za-z_$][\w$]*)|const\s+([A-Za-z_$][\w$]*)\s*=\s*async)/g)];
  const last = all.at(-1);
  return last ? (last[1] ?? last[2] ?? '?') : '?';
}

function scanFindUnique(): { total: number; violations: Array<Violation & { fn: string }> } {
  const tenants = tenantModels();
  const files = collectSourceFiles(SRC);
  const re = /(?:prisma|tx)\.([a-zA-Z]+)\.(findUnique(?:OrThrow)?)\s*[(<]/g;

  let total = 0;
  const violations: Array<Violation & { fn: string }> = [];

  for (const abs of files) {
    const rel = relative(API_ROOT, abs).split('\\').join('/');
    const src = readFileSync(abs, 'utf8');

    for (const m of src.matchAll(re)) {
      const model = m[1]!;
      if (!tenants.has(model)) continue;
      total++;

      if (SUPER_ADMIN_ONLY.has(rel)) continue;
      if (TRANSITIVELY_SCOPED.has(`${rel}::${model}`)) continue;

      const fn = enclosingFunction(src, m.index!);
      if (FIND_UNIQUE_EXEMPT.has(`${rel}::${fn}`)) continue;

      const open = src.indexOf('(', m.index!);
      const args = balancedSlice(src, open);
      // where 부분만 본다 — `select: { organizationId: true }` 는 격리가 아니라 비교용으로
      // 가져오는 것이라 인자 전체를 보면 바로 그 메모리 비교 패턴이 통과해 버린다.
      if (/organizationId/.test(whereClause(args))) continue;
      if (model === 'user' && SELF_LOOKUP.test(args)) continue;

      violations.push({
        file: rel,
        line: src.slice(0, m.index!).split('\n').length,
        model,
        op: m[2]!,
        fn,
        snippet: args.replace(/\s+/g, ' ').slice(0, 80),
      });
    }
  }

  return { total, violations };
}


// ── 단건 쓰기(update·delete·upsert) ──────────────────────────────
// 단건 조회와 같은 이유로 단건 쓰기도 where 에 organizationId 를 요구한다. Prisma 6 의
// extendedWhereUnique 가 고유키 옆에 다른 조건을 허용하므로 `update({ where: { id, organizationId } })`
// 로 쓸 수 있다(mealServiceLogService 가 먼저 이렇게 썼다). 2026-10-18 이전에는 이 경로가 전부
// "앞에서 기관 조회를 거쳤다"에 기대고 있었다 — 지금 버그는 아니지만 앞 조회가 빠지거나 바뀌면
// 다른 기관 행을 고치고 지운다. where 에 넣으면 앞 조회와 별개로 쿼리 자체가 잠긴다.
const SINGLE_WRITE_OPS = ['update', 'delete', 'upsert'] as const;

/**
 * (파일::함수) 단위 면제 — 기관 경계를 넘어 한 건을 써야 하는 함수. 사유를 적는다.
 */
const SINGLE_WRITE_EXEMPT = new Map<string, string>([
  [
    'src/services/userService.ts::restoreUser',
    'FIND_UNIQUE_EXEMPT 와 같은 사유 — requireSuperAdmin 전용이고, 복원 대상은 무소속이거나 다른 기관에 ' +
      '남은 계정이라 지금 기관으로 좁히면 upsert 가 create 로 빠져 고유키 충돌이 난다',
  ],
  [
    'src/lib/seed.ts::main',
    '개발 DB 시드(npm run db:seed). 요청을 받지 않는 로컬 스크립트이고, 고정 uid·명단을 ' +
      '기관과 무관하게 다시 맞추는 것이 목적이다',
  ],
]);

function scanSingleWritesSource(rel: string, src: string, tenants: Set<string>) {
  const re = new RegExp(String.raw`(?:prisma|tx)\.([a-zA-Z]+)\.(` + SINGLE_WRITE_OPS.join('|') + String.raw`)\s*[(<]`, 'g');
  let total = 0;
  const violations: Array<Violation & { fn: string }> = [];
  if (SUPER_ADMIN_ONLY.has(rel)) return { total, violations };

  for (const m of src.matchAll(re)) {
    const model = m[1]!;
    if (!tenants.has(model)) continue;
    total++;

    if (TRANSITIVELY_SCOPED.has(`${rel}::${model}`)) continue;
    const fn = enclosingFunction(src, m.index!);
    if (SINGLE_WRITE_EXEMPT.has(`${rel}::${fn}`)) continue;

    const open = src.indexOf('(', m.index!);
    const args = balancedSlice(src, open);
    // where 만 본다 — data 안의 organizationId(upsert create 등)는 격리 조건이 아니다.
    if (/organizationId/.test(whereClause(args))) continue;
    if (model === 'user' && SELF_LOOKUP.test(args)) continue;

    violations.push({
      file: rel,
      line: src.slice(0, m.index!).split('\n').length,
      model,
      op: m[2]!,
      fn,
      snippet: args.replace(/\s+/g, ' ').slice(0, 80),
    });
  }
  return { total, violations };
}

function scanSingleWrites() {
  const tenants = tenantModels();
  let total = 0;
  const violations: Array<Violation & { fn: string }> = [];
  for (const abs of collectSourceFiles(SRC)) {
    const rel = relative(API_ROOT, abs).split('\\').join('/');
    const r = scanSingleWritesSource(rel, readFileSync(abs, 'utf8'), tenants);
    total += r.total;
    violations.push(...r.violations);
  }
  return { total, violations };
}


// ── 동적 호출 (prisma[model]) ────────────────────────────────────
// 위 두 스캔은 `prisma.<모델>.<연산>` 형태만 읽는다. 모델 이름을 변수로 넘기는
// `(prisma[model] as any).findFirst(...)` 는 정규식에 걸리지 않아, 2026-09-25 에
// masterService 의 소속 확인이 findUnique({ id }) + 메모리 비교로 남아 있어도 아무도 몰랐다.
// 동적 호출은 모델을 특정할 수 없으므로 **테넌트 모델이라고 가정하고** 같은 규칙을 건다:
// 여러 행·단건 조회 연산과 단건 쓰기(update·delete·upsert, 2026-10-18 추가)는 where 에
// organizationId 가 있어야 한다.
const DYNAMIC_CHECKED_OPS = new Set<string>([
  ...SCOPED_OPS, 'findUnique', 'findUniqueOrThrow', 'findFirstOrThrow', ...SINGLE_WRITE_OPS,
]);
const DYNAMIC_CALL = /\(\s*(?:prisma|tx)\[\s*[A-Za-z_$][\w$]*\s*\](?:\s+as\s+[\w<>]+)?\s*\)\.(\w+)\s*\(|(?:prisma|tx)\[\s*[A-Za-z_$][\w$]*\s*\]\.(\w+)\s*\(/g;

function scanDynamicSource(rel: string, src: string): { total: number; violations: Violation[] } {
  let total = 0;
  const violations: Violation[] = [];
  if (SUPER_ADMIN_ONLY.has(rel)) return { total, violations };
  for (const m of src.matchAll(DYNAMIC_CALL)) {
    total++;
    const op = (m[1] ?? m[2])!;
    if (!DYNAMIC_CHECKED_OPS.has(op)) continue;
    const open = src.indexOf('(', m.index! + m[0].length - 1);
    const args = balancedSlice(src, open);
    if (/organizationId/.test(whereClause(args))) continue;
    if (scopedViaVariable(src, args)) continue;
    violations.push({
      file: rel,
      line: src.slice(0, m.index!).split('\n').length,
      model: '(동적)',
      op,
      snippet: args.replace(/\s+/g, ' ').slice(0, 80),
    });
  }
  return { total, violations };
}

function scanDynamic(): { total: number; violations: Violation[] } {
  let total = 0;
  const violations: Violation[] = [];
  for (const abs of collectSourceFiles(SRC)) {
    const rel = relative(API_ROOT, abs).split('\\').join('/');
    const r = scanDynamicSource(rel, readFileSync(abs, 'utf8'));
    total += r.total;
    violations.push(...r.violations);
  }
  return { total, violations };
}

// ── 원시 SQL ($queryRaw·$executeRaw) ─────────────────────────────
// 모델 호출이 아니라서 위 스캔이 하나도 보지 못한다. 테이블을 읽거나 쓰는 SQL 은 문자열 안에
// "organizationId" 조건을 담아야 한다(2026-10-18 추가 — 그때 7곳은 면제 2곳을 빼고 모두 충족).
// $queryRawUnsafe 처럼 SQL 을 변수로 넘기면 내용을 볼 수 없으므로 위반으로 잡는다 — 쓰려면
// 면제에 사유를 적는다.
const RAW_SQL_CALL = /(?:prisma|tx)\.\$(?:queryRaw|executeRaw)(?:Unsafe)?\s*(?:<[^`(]*?>)?\s*([`(])/g;

/** 파일 단위 면제 — SUPER_ADMIN_ONLY 파일은 따로 건너뛴다. */
const RAW_SQL_EXEMPT = new Map<string, string>([
  ['src/lib/health.ts', '헬스체크 `SELECT 1` — 테이블을 읽지 않는다'],
]);

function scanRawSqlSource(rel: string, src: string): { total: number; violations: Violation[] } {
  let total = 0;
  const violations: Violation[] = [];
  if (SUPER_ADMIN_ONLY.has(rel) || RAW_SQL_EXEMPT.has(rel)) return { total, violations };
  for (const m of src.matchAll(RAW_SQL_CALL)) {
    total++;
    const open = m.index! + m[0].length - 1;
    const sql = m[1] === '`' ? src.slice(open, src.indexOf('`', open + 1) + 1) : balancedSlice(src, open);
    if (/"organizationId"/.test(sql)) continue;
    violations.push({
      file: rel,
      line: src.slice(0, m.index!).split('\n').length,
      model: '(SQL)',
      op: m[0].includes('execute') ? 'executeRaw' : 'queryRaw',
      snippet: sql.replace(/\s+/g, ' ').slice(0, 80),
    });
  }
  return { total, violations };
}

function scanRawSql(): { total: number; violations: Violation[] } {
  let total = 0;
  const violations: Violation[] = [];
  for (const abs of collectSourceFiles(SRC)) {
    const rel = relative(API_ROOT, abs).split('\\').join('/');
    const r = scanRawSqlSource(rel, readFileSync(abs, 'utf8'));
    total += r.total;
    violations.push(...r.violations);
  }
  return { total, violations };
}

describe('D10 — organizationId 격리 (정적 검사)', () => {
  it('여러 행을 건드리는 Prisma 호출에 조직 격리 조건이 빠지지 않았다', () => {
    const { total, violations } = scan();

    // 스캔 자체가 고장나면(경로 변경 등) 조용히 0건이 되어 게이트가 무력해진다.
    expect(total).toBeGreaterThan(100);

    const report = violations
      .map((v) => `  ${v.file}:${v.line}  ${v.model}.${v.op}  ${v.snippet}`)
      .join('\n');

    expect(
      violations,
      violations.length === 0
        ? ''
        : `organizationId 조건 없는 Prisma 호출 ${violations.length}건 (전체 ${total}건):\n${report}\n\n` +
            'CLAUDE.md 절대 규칙 1 / agents.md D10 — 모든 DB 쿼리는 organizationId 조건을 포함한다.\n' +
            '정당한 예외라면 이 파일의 SUPER_ADMIN_ONLY·TENANT_ROOT_MODELS·GLOBAL_MODELS 에 **사유와 함께** 넣는다.\n' +
            '사유 없이 목록을 늘려 통과시키지 않는다.',
    ).toEqual([]);
  });

  it('단건 조회(findUnique)도 organizationId 를 쿼리 조건에 담는다', () => {
    const { total, violations } = scanFindUnique();

    expect(total).toBeGreaterThan(20);

    const report = violations
      .map((v) => `  ${v.file}:${v.line}  ${v.model}.${v.op} (${v.fn})  ${v.snippet}`)
      .join('\n');

    expect(
      violations,
      violations.length === 0
        ? ''
        : `organizationId 없이 id 로만 집는 findUnique ${violations.length}건 (전체 ${total}건):\n${report}\n\n` +
            '`findFirst({ where: { id, organizationId } })` 로 바꾼다. 가져온 뒤 메모리에서\n' +
            '`x.organizationId !== organizationId` 로 비교하는 방식은 비교 한 줄이 빠지면 곧바로\n' +
            '교차 기관 노출이라 인정하지 않는다. 정당한 예외는 FIND_UNIQUE_EXEMPT 에 **사유와 함께** 넣는다.',
    ).toEqual([]);
  });

  it('테넌트 모델의 단건 쓰기(update·delete·upsert)도 where 에 organizationId 를 담는다', () => {
    const { total, violations } = scanSingleWrites();

    // 스캔이 고장나 0건이 되면 게이트가 무력해진다.
    expect(total).toBeGreaterThan(20);

    const report = violations
      .map((v) => `  ${v.file}:${v.line}  ${v.model}.${v.op} (${v.fn})  ${v.snippet}`)
      .join('\n');

    expect(
      violations,
      violations.length === 0
        ? ''
        : `where 에 organizationId 없는 단건 쓰기 ${violations.length}건 (전체 ${total}건):\n${report}\n\n` +
            '`update({ where: { id, organizationId }, data })` 처럼 where 에 넣는다(Prisma 6 extendedWhereUnique).\n' +
            '앞에서 기관 조회를 거쳤더라도 넣는다 — 앞 조회가 빠지면 곧바로 교차 기관 쓰기다.\n' +
            '정당한 예외는 SINGLE_WRITE_EXEMPT 에 **사유와 함께** 넣는다.',
    ).toEqual([]);
  });

  it('단건 쓰기 스캐너가 격리 누락을 실제로 잡는다(자가 점검)', () => {
    const tenants = new Set(['client']);
    const bad = `await prisma.client.update({ where: { id }, data: { organizationId } });\n` +
      `await tx.client.delete({ where: { id } });`;
    const good = `await prisma.client.update({ where: { id, organizationId }, data });\n` +
      `await prisma.holiday.delete({ where: { id } });`;
    expect(scanSingleWritesSource('src/services/fake.ts', bad, tenants).violations.map((v) => v.op)).toEqual(['update', 'delete']);
    expect(scanSingleWritesSource('src/services/fake.ts', good, tenants).violations).toEqual([]);
  });

  it('동적 호출(prisma[model])도 조회·단건 쓰기 연산은 where 에 organizationId 가 있어야 한다', () => {
    const { total, violations } = scanDynamic();
    // 스캔이 고장나 0건이 되면 게이트가 무력해진다 — masterService 에 동적 호출이 있다.
    expect(total).toBeGreaterThan(0);
    expect(
      violations,
      violations.map((v) => `  ${v.file}:${v.line}  ${v.op}  ${v.snippet}`).join('\n'),
    ).toEqual([]);
  });

  it('동적 호출 스캐너가 격리 누락을 실제로 잡는다(자가 점검)', () => {
    const bad = `const x = await (prisma[model] as any).findFirst({ where: { id } });\n` +
      `const y = await prisma[model].findMany({ where: { name } });
` +
      `await (prisma[model] as any).update({ where: { id }, data });
` +
      `await prisma[model].delete({ where: { id } });`;
    const good = `const x = await (prisma[model] as any).findFirst({ where: { id, organizationId } });\n` +
      `await (prisma[model] as any).update({ where: { id, organizationId }, data });
` +
      `await (prisma[model] as any).create({ data: { ...data, organizationId } });`;
    expect(scanDynamicSource('src/services/fake.ts', bad).violations.map((v) => v.op)).toEqual(['findFirst', 'findMany', 'update', 'delete']);
    expect(scanDynamicSource('src/services/fake.ts', good).violations).toEqual([]);
  });

  it('원시 SQL($queryRaw·$executeRaw)도 "organizationId" 조건을 담는다', () => {
    const { total, violations } = scanRawSql();
    // 스캔이 고장나 0건이 되면 게이트가 무력해진다 — spacelessSearch·categoryService 에 있다.
    expect(total).toBeGreaterThan(3);
    expect(
      violations,
      violations.map((v) => `  ${v.file}:${v.line}  ${v.op}  ${v.snippet}`).join('\n') +
        '\n\nSQL 안에 "organizationId" = ${organizationId} 조건을 넣는다. 정당한 예외는 RAW_SQL_EXEMPT 에 사유와 함께.',
    ).toEqual([]);
  });

  it('원시 SQL 스캐너가 격리 누락을 실제로 잡는다(자가 점검)', () => {
    const bad = 'await prisma.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "clients" WHERE "name" = ${n}`;\n' +
      'await tx.$executeRaw`UPDATE categories SET path = ${p} WHERE id = ${id}`;\n' +
      'await prisma.$queryRawUnsafe(sql, organizationId);';
    const good = 'await prisma.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "clients" WHERE "organizationId" = ${o}`;\n' +
      'await tx.$executeRaw`UPDATE categories SET path = ${p} WHERE "organizationId" = ${o}`;';
    expect(scanRawSqlSource('src/services/fake.ts', bad).violations.map((v) => v.op)).toEqual(['queryRaw', 'executeRaw', 'queryRaw']);
    expect(scanRawSqlSource('src/services/fake.ts', good).violations).toEqual([]);
  });

  it('면제 목록의 파일이 실제로 존재한다', () => {
    // 파일이 이름을 바꾸거나 사라지면 면제가 조용히 무의미해진다.
    for (const rel of [...SUPER_ADMIN_ONLY.keys(), ...SCOPED_BY_CALLER.keys(), ...RAW_SQL_EXEMPT.keys()]) {
      expect(() => statSync(join(API_ROOT, rel)), `${rel} 이(가) 없다`).not.toThrow();
    }
  });
});
