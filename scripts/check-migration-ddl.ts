/**
 * 새 Prisma 마이그레이션의 DDL이 재실행에 안전한지 검사한다.
 *
 * 배경: 운영 `_prisma_migrations`에 롤백 처리된 실패가 5건 있다. 마이그레이션이 다섯 번
 * 깨져 사람이 수동으로 복구했다는 뜻이다. 확보한 로그 원문 하나:
 *
 *   Migration name: 20260703120000_add_performance_record_soft_delete
 *   Database error code: 42701
 *   A migration failed to apply. New migrations cannot be applied before the error is recovered from.
 *
 * 42701 = duplicate_column. 대상 객체가 이미 있는데 가드 없는 DDL을 실행해 죽은 것이다.
 * 이 프로젝트는 과거에 db push·수동 DDL로 운영 스키마를 바꾼 이력이 있어(W12
 * baseline_drift_repair 참고) "이력에는 없지만 객체는 이미 있는" 상태가 실제로 생긴다.
 *
 * 그리고 실패는 한 번으로 끝나지 않는다 — Prisma는 실패한 마이그레이션을 failed로
 * 기록하고, resolve로 풀기 전까지 **이후 모든 마이그레이션을 막는다.**
 *
 * 그래서 새 마이그레이션은 멱등해야 한다. IF NOT EXISTS(또는 DO 블록)로 감싸면
 * 객체가 이미 있어도 무해하게 통과한다. W12의 baseline_drift_repair가 그 방식이다.
 *
 * 기존 마이그레이션은 검사하지 않는다 — 적용 이력 보존을 위해 과거 파일은 수정하지
 * 않는 것이 이 저장소의 규칙이다(20260731000000 주석 참고). FROZEN에 동결한다.
 *
 * 사용법: npx tsx scripts/check-migration-ddl.ts
 */
import { existsSync, readdirSync, readFileSync } from 'fs';
import { join, resolve } from 'path';

const ROOT = resolve(import.meta.dirname, '..');
const MIGRATIONS_DIR = join(ROOT, 'api', 'prisma', 'migrations');

/**
 * 검사 면제 — 2026-09-05 기준 이미 존재하던 마이그레이션 27개.
 *
 * 적용 이력 보존을 위해 과거 마이그레이션 SQL은 수정하지 않는다. 이 목록에
 * **새 항목을 추가해 검사를 통과시키지 않는다** — 새 마이그레이션은 멱등하게 쓴다.
 */
const FROZEN = new Set([
  '20260523040114_m1_domain_expansion',
  '20260523051522_m2_performance_records',
  '20260523053452_m3_drop_legacy_models',
  '20260523060000_add_client_number_policy',
  '20260523073416_add_client_status_actors',
  '20260523165136_add_client_status_change_history',
  '20260524000000_add_client_extra_fields',
  '20260525000000_category_year_scope',
  '20260525120000_add_allow_non_assignee_input',
  '20260526000000_add_admin_page_permissions',
  '20260526215930_add_assigned_team_ids',
  '20260528000000_drop_category_is_internal',
  '20260528010000_org_role_permission_templates',
  '20260528020000_add_category_instructor_user_ids',
  '20260531000000_add_mobile_page_permissions',
  '20260612000000_widen_client_pii_columns_for_encryption',
  '20260618000000_add_feedbacks',
  '20260619000000_remove_disability_types',
  '20260703120000_add_performance_record_soft_delete',
  '20260706160000_add_user_fcm_token',
  '20260706170000_add_org_workflow_fields',
  '20260711000000_add_composite_tenant_fk',
  '20260731000000_drop_require_reservation_approval',
  '20260822000000_perf_unique_exclude_soft_deleted',
  '20260828000000_add_client_search_fields',
  '20260903120000_baseline_drift_repair',
  '20260903130000_add_composite_indexes',
]);

/**
 * 가드가 필요한 DDL.
 *
 * `IF NOT EXISTS` / `IF EXISTS` 를 자체 문법으로 지원하는 문만 다룬다.
 * ALTER TABLE ... ADD CONSTRAINT 처럼 문법이 없는 것은 DO 블록으로 감싸야 하므로
 * 아래 hasDoBlock() 으로 따로 인정한다.
 */
const RULES: Array<{ label: string; pattern: RegExp; guarded: RegExp }> = [
  {
    label: 'ADD COLUMN',
    pattern: /\bADD\s+COLUMN\b/i,
    guarded: /\bADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\b/i,
  },
  {
    label: 'DROP COLUMN',
    pattern: /\bDROP\s+COLUMN\b/i,
    guarded: /\bDROP\s+COLUMN\s+IF\s+EXISTS\b/i,
  },
  {
    label: 'CREATE TABLE',
    pattern: /\bCREATE\s+TABLE\b/i,
    guarded: /\bCREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\b/i,
  },
  {
    label: 'DROP TABLE',
    pattern: /\bDROP\s+TABLE\b/i,
    guarded: /\bDROP\s+TABLE\s+IF\s+EXISTS\b/i,
  },
  {
    label: 'CREATE INDEX',
    // UNIQUE·CONCURRENTLY 변형을 모두 포함한다
    pattern: /\bCREATE\s+(?:UNIQUE\s+)?INDEX\b/i,
    guarded: /\bCREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:CONCURRENTLY\s+)?IF\s+NOT\s+EXISTS\b/i,
  },
  {
    label: 'DROP INDEX',
    pattern: /\bDROP\s+INDEX\b/i,
    guarded: /\bDROP\s+INDEX\s+IF\s+EXISTS\b/i,
  },
];

/** CREATE TYPE 은 IF NOT EXISTS 문법이 없다 — DO 블록으로만 멱등하게 만들 수 있다. */
const CREATE_TYPE = /\bCREATE\s+TYPE\b/i;

/** 주석·문자열을 걷어낸 SQL. 주석 안의 예시 DDL을 위반으로 잡지 않기 위해서다. */
function stripComments(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ') // 블록 주석
    .split('\n')
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n');
}

/** 파일이 DO $$ ... $$ 블록을 쓰는가 (조건부 실행으로 멱등성을 확보한 경우). */
function hasDoBlock(sql: string): boolean {
  return /\bDO\s+\$\$/i.test(sql);
}

interface Violation {
  migration: string;
  label: string;
  line: number;
  text: string;
}

if (!existsSync(MIGRATIONS_DIR)) {
  console.error(`❌ 마이그레이션 디렉터리를 찾을 수 없습니다: ${MIGRATIONS_DIR}`);
  process.exit(1);
}

const violations: Violation[] = [];
let checked = 0;

for (const name of readdirSync(MIGRATIONS_DIR).sort()) {
  const sqlPath = join(MIGRATIONS_DIR, name, 'migration.sql');
  if (!existsSync(sqlPath)) continue;
  if (FROZEN.has(name)) continue;

  checked += 1;
  const raw = readFileSync(sqlPath, 'utf8');
  const sql = stripComments(raw);
  const doBlock = hasDoBlock(sql);
  const lines = sql.split('\n');

  lines.forEach((line, i) => {
    for (const rule of RULES) {
      if (rule.pattern.test(line) && !rule.guarded.test(line)) {
        violations.push({ migration: name, label: rule.label, line: i + 1, text: line.trim() });
      }
    }
    // CREATE TYPE 은 파일 어딘가에 DO 블록이 있으면 그 안에서 감쌌다고 본다.
    if (CREATE_TYPE.test(line) && !doBlock) {
      violations.push({
        migration: name,
        label: 'CREATE TYPE',
        line: i + 1,
        text: line.trim(),
      });
    }
  });
}

if (violations.length > 0) {
  console.error(`\n❌ 재실행에 안전하지 않은 DDL ${violations.length}건\n`);
  let current = '';
  for (const v of violations) {
    if (v.migration !== current) {
      current = v.migration;
      console.error(`  ${current}/migration.sql`);
    }
    console.error(`    ${String(v.line).padStart(4)}: [${v.label}] ${v.text}`);
  }
  console.error(
    '\n새 마이그레이션은 멱등해야 합니다 — IF NOT EXISTS / IF EXISTS 로 감싸거나,\n' +
      '문법이 없는 문(CREATE TYPE·ADD CONSTRAINT)은 DO $$ 블록으로 조건부 실행하세요.\n' +
      '\n' +
      '이유: 이 저장소는 과거 db push·수동 DDL로 운영 스키마를 바꾼 이력이 있어\n' +
      '"이력에는 없지만 객체는 이미 있는" 상태가 실제로 생깁니다. 가드 없는 DDL은\n' +
      '거기서 42701(duplicate_column) 등으로 죽고, Prisma는 그 뒤 모든 마이그레이션을\n' +
      '막습니다. 운영에서 이미 5번 일어났습니다.\n' +
      '\n' +
      '참고: api/prisma/migrations/20260903120000_baseline_drift_repair/migration.sql\n',
  );
  process.exit(1);
}

console.log(`✅ 새 마이그레이션 ${checked}개의 DDL이 재실행에 안전합니다 (동결 ${FROZEN.size}개 제외).`);
