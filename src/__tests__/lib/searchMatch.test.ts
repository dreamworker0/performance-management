import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { matchesSearch, normalizeForSearch } from '../../lib/searchMatch';

// 현장 요청(2026-10): 사업 관리만 띄어쓰기 없이 찾히고, 실적 입력 등 다른 메뉴는
// 띄어써야만 찾혔다. 모든 메뉴 검색을 같은 규칙으로 맞춘다.
describe('searchMatch', () => {
  it('공백을 지우고 소문자로 바꾼다', () => {
    expect(normalizeForSearch(' 1인가구 커뮤니티\tABC ')).toBe('1인가구커뮤니티abc');
    expect(normalizeForSearch(null)).toBe('');
    expect(normalizeForSearch(undefined)).toBe('');
  });

  it('검색어에 띄어쓰기가 없어도 띄어 쓴 이름을 찾는다', () => {
    expect(matchesSearch('1인가구커뮤니티', '1인가구 커뮤니티')).toBe(true);
  });

  it('이름에 없는 띄어쓰기를 검색어에 넣어도 찾는다', () => {
    expect(matchesSearch('경제자립 지원', '경제자립지원서비스(결연후원금)')).toBe(true);
  });

  it('대소문자를 가리지 않는다', () => {
    expect(matchesSearch('abc', 'xABCx')).toBe(true);
  });

  it('여러 값 중 하나라도 걸리면 통과하고, 빈 값은 건너뛴다', () => {
    expect(matchesSearch('홍길동', null, undefined, '', '홍 길동')).toBe(true);
    expect(matchesSearch('홍길동', null, '김철수')).toBe(false);
  });

  it('검색어가 비었거나 공백뿐이면 전부 통과한다', () => {
    expect(matchesSearch('', '아무거나')).toBe(true);
    expect(matchesSearch('   ', '아무거나')).toBe(true);
  });
});

// 메뉴마다 `toLowerCase().includes(q)`를 따로 쓰던 것이 불일치의 원인이었다.
// 검색어 비교를 다시 직접 쓰지 않도록 화면 코드를 정적으로 검사한다.
describe('검색 비교 단일화 계약', () => {
  const SRC = resolve(__dirname, '../..');

  function walk(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) return name === '__tests__' ? [] : walk(full);
      return /\.(ts|tsx)$/.test(name) ? [full] : [];
    });
  }

  it('검색어를 toLowerCase().includes로 직접 비교하는 곳이 없다 — lib/searchMatch를 쓴다', () => {
    // 검색어로 흔히 쓰는 이름(q·s·query·search·searchQuery·searchTerm)을 대상으로 한다.
    const pattern = /\.toLowerCase\(\)\.includes\(\s*(q|s|query|search|searchQuery|searchTerm)\b/;
    const offenders = walk(SRC)
      .filter((f) => pattern.test(readFileSync(f, 'utf-8')))
      .map((f) => relative(SRC, f).replace(/\\/g, '/'));
    expect(offenders).toEqual([]);
  });
});
