/**
 * 마이그레이션 계약 테스트 — DB 없이 마이그레이션 SQL 자체를 검사한다.
 *
 * 통합 테스트(__tests__/integration/)는 실제 DB가 있어야 돌지만, 여기 있는 검사는
 * 파일만 읽으므로 CI에서 항상 실행된다. "스키마 계층 안전장치가 조용히 무력화되는" 종류의
 * 회귀를 즉시 잡는 것이 목적이다.
 *
 * 배경: 부분 UNIQUE 인덱스(M2)와 soft delete(그 6주 뒤)가 따로 도입되면서 인덱스가
 * 삭제된 행까지 유일성을 점유했고, 실적을 지우고 다시 입력하면 409로 막혔다.
 * 두 기능이 서로를 모른 채 각각 옳았기 때문에 어떤 테스트도 이를 잡지 못했다.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../prisma/migrations');

/** 모든 마이그레이션 SQL을 적용 순서(디렉터리명 오름차순)대로 이어 붙인다. */
function allMigrationSql(): string {
  return readdirSync(MIGRATIONS_DIR)
    .filter((name) => !name.endsWith('.toml'))
    .sort()
    .map((name) => {
      try {
        return readFileSync(join(MIGRATIONS_DIR, name, 'migration.sql'), 'utf8');
      } catch {
        return '';
      }
    })
    .join('\n');
}

/**
 * 특정 인덱스의 "최종" 정의를 뽑는다 — 재정의(DROP 후 CREATE)가 있으면 마지막 것.
 * CREATE UNIQUE INDEX "name" ... ; 까지를 한 덩어리로 잡는다.
 */
function finalIndexDefinition(sql: string, indexName: string): string | null {
  const re = new RegExp(`CREATE UNIQUE INDEX\\s+"${indexName}"([\\s\\S]*?);`, 'g');
  const matches = [...sql.matchAll(re)];
  if (matches.length === 0) return null;
  return matches[matches.length - 1]![0];
}

const PERF_UNIQUE_INDEXES = ['perf_individual_unique', 'perf_partner_unique', 'perf_staff_unique'];

describe('마이그레이션 계약', () => {
  const sql = allMigrationSql();

  it('실적 부분 UNIQUE 인덱스 3개가 정의되어 있다', () => {
    for (const name of PERF_UNIQUE_INDEXES) {
      expect(finalIndexDefinition(sql, name), `${name} 정의 없음`).not.toBeNull();
    }
  });

  it.each(PERF_UNIQUE_INDEXES)(
    '%s는 soft delete된 행을 제외한다 (삭제 후 재입력이 막히지 않도록)',
    (indexName) => {
      const def = finalIndexDefinition(sql, indexName);
      expect(def).not.toBeNull();
      // WHERE 절에 deletedAt IS NULL이 없으면 삭제된 행이 유일성을 점유한다.
      expect(def!.replace(/\s+/g, ' ')).toMatch(/"deletedAt"\s+IS\s+NULL/i);
    },
  );

  it('performance_records에 유형별 필수 필드 CHECK 제약이 있다', () => {
    expect(sql).toMatch(/ADD CONSTRAINT "perf_type_fields_check" CHECK/);
  });

  it('실적·명단의 복합 테넌트 외래키가 있다', () => {
    // (organizationId, clientId) → clients(organizationId, id) 형태의 FK.
    // 타 기관 참조를 DB가 거부하는 최후 방어선이라 사라지면 안 된다.
    const normalized = sql.replace(/\s+/g, ' ');
    expect(normalized).toMatch(
      /ALTER TABLE "performance_records" ADD CONSTRAINT [^ ]+ FOREIGN KEY \("organizationId", "clientId"\)/i,
    );
    expect(normalized).toMatch(
      /ALTER TABLE "program_enrollments" ADD CONSTRAINT [^ ]+ FOREIGN KEY \("organizationId", "clientId"\)/i,
    );
  });
});
