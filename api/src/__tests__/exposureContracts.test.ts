/**
 * 운영에서 밖으로 나가면 안 되는 것들의 소스 레벨 계약.
 *
 * index.ts는 import만으로 서버를 띄우므로 supertest로 감쌀 수 없다.
 * 대신 되돌아가기 쉬운 한 줄들을 소스에서 직접 확인한다.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const apiRoot = fileURLToPath(new URL('../..', import.meta.url));
const read = (p: string) => readFileSync(resolve(apiRoot, p), 'utf8');

describe('운영 노출 계약', () => {
  it('Swagger UI는 production에서 마운트하지 않는다', () => {
    const src = read('src/index.ts');
    // 무인증으로 전체 엔드포인트·스키마를 공개하던 자리
    expect(src).toContain("process.env.NODE_ENV !== 'production'");
    const mountLine = src.split(/\r?\n/).find((l) => l.includes("app.use('/api-docs'"));
    expect(mountLine).toBeDefined();
    // 가드 블록 안에 들여쓰여 있어야 한다 (톱레벨 마운트 복귀 방지)
    expect(mountLine?.startsWith('  ')).toBe(true);
  });

  it('시크릿의 길이·접두사를 로그에 남기지 않는다', () => {
    for (const file of ['src/index.ts', 'src/routes/addressLookup.ts']) {
      const src = read(file);
      expect(src).not.toContain('KAKAO_REST_API_KEY.length');
      expect(src).not.toMatch(/kakaoKey\.length\}/);
      expect(src).not.toMatch(/slice\(0,\s*8\)/);
    }
  });

  it('이메일을 남기는 로그는 마스킹을 거친다', () => {
    for (const file of ['src/middleware/auth.ts', 'src/routes/organizations.ts']) {
      expect(read(file)).toContain('maskEmail');
    }
  });
});
