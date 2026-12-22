/**
 * api/scripts/sync-faq.mjs --check — api 사본이 shared/ 정본과 같은지 보는 CI 검사.
 *
 * 스크립트는 자기 위치를 기준으로 경로를 잡으므로, 임시 폴더에 같은 구조를 만들어 돌린다.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../../..');
const NAMES = ['faqData.ts', 'fiscalYear.ts', 'categoryGroupKey.ts', 'ageBand.ts', 'miniMarkdown.ts'];

let dir: string;
const shared = (name: string) => join(dir, 'shared', name);
const copy = (name: string) => join(dir, 'api/src/lib', name);
const check = () =>
  spawnSync(process.execPath, [join(dir, 'api/scripts/sync-faq.mjs'), '--check'], { encoding: 'utf8' });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'shared-copies-'));
  for (const d of ['shared', 'api/src/lib', 'api/scripts']) mkdirSync(join(dir, d), { recursive: true });
  copyFileSync(join(ROOT, 'api/scripts/sync-faq.mjs'), join(dir, 'api/scripts/sync-faq.mjs'));
  for (const name of NAMES) {
    writeFileSync(shared(name), `// ${name}\n`);
    writeFileSync(copy(name), `// ${name}\n`);
  }
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('shared 사본 동기화 검사', () => {
  it('모두 같으면 통과한다 — 줄바꿈 차이는 무시한다', () => {
    writeFileSync(copy('faqData.ts'), '// faqData.ts\r\n');
    expect(check().status).toBe(0);
  });

  it('사본이 뒤처지면 실패하고, 파일을 고치지 않은 채 어느 파일인지 알려준다', () => {
    writeFileSync(shared('faqData.ts'), '// 새 FAQ\n');
    const result = check();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('api/src/lib/faqData.ts');
    expect(result.stderr).not.toContain('ageBand.ts');
    expect(readFileSync(copy('faqData.ts'), 'utf8')).toBe('// faqData.ts\n');
  });

  it('정본이나 사본이 없으면 실패한다', () => {
    rmSync(shared('ageBand.ts'));
    rmSync(copy('miniMarkdown.ts'));
    const result = check();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('ageBand.ts');
    expect(result.stderr).toContain('miniMarkdown.ts');
  });

  it('CI에서 항상 도는 정적 검사 잡에 걸려 있다', () => {
    const ci = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8').replace(/\r\n/g, '\n');
    const staticJob = ci.slice(ci.indexOf('\n  static:\n'), ci.indexOf('\n  frontend:\n'));
    expect(staticJob).toContain('run: node api/scripts/sync-faq.mjs --check');
  });
});
