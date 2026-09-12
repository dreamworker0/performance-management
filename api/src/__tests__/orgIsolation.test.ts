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
 * 호출부에서 이미 좁혀진 조건을 받아 쓰는 곳 — 이 파일 안에서는 격리를 확인할 수 없다.
 * 값으로 추적하려면 타입 검사기가 필요하고, 그건 이 게이트의 목적을 넘는다.
 * 대신 **호출자 전부를 눈으로 확인했다**(2026-09-05): exports.ts:50, statisticsClientService.ts:58,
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

/**
 * id 로 한 건 집어 온 뒤 곧바로 organizationId 를 대조하는 패턴.
 * 실적 수정·삭제가 이 형태다 — 404 를 주기 위해 일부러 먼저 읽는다.
 *   const existing = await prisma.performanceRecord.findFirst({ where: { id } });
 *   if (!existing || existing.organizationId !== organizationId) throw ...
 */
function verifiedRightAfter(src: string, callEnd: number): boolean {
  const tail = src.slice(callEnd, callEnd + 400);
  return /organizationId\s*!==/.test(tail);
}

interface Violation {
  file: string;
  line: number;
  model: string;
  op: string;
  snippet: string;
}

function scan(): { total: number; violations: Violation[] } {
  const files = collectSourceFiles(SRC);
  const re = new RegExp(String.raw`prisma\.([a-zA-Z]+)\.(` + SCOPED_OPS.join('|') + String.raw`)\s*[(<]`, 'g');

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
      if (TRANSITIVELY_SCOPED.has(`${rel}::${model}`)) continue;

      const open = src.indexOf('(', m.index!);
      if (open < 0) continue;
      const args = balancedSlice(src, open);

      if (/organizationId/.test(args)) continue;
      if (scopedViaVariable(src, args)) continue;
      if (verifiedRightAfter(src, open + args.length)) continue;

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
            '정당한 예외라면 이 파일의 SUPER_ADMIN_ONLY·TENANT_ROOT_MODELS 에 **사유와 함께** 넣는다.\n' +
            '사유 없이 목록을 늘려 통과시키지 않는다.',
    ).toEqual([]);
  });

  it('면제 목록의 파일이 실제로 존재한다', () => {
    // 파일이 이름을 바꾸거나 사라지면 면제가 조용히 무의미해진다.
    for (const rel of [...SUPER_ADMIN_ONLY.keys(), ...SCOPED_BY_CALLER.keys()]) {
      expect(() => statSync(join(API_ROOT, rel)), `${rel} 이(가) 없다`).not.toThrow();
    }
  });
});
