import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// 실적 화면의 날짜 칸은 모두 붙여넣기를 받아야 한다 — 한 곳만 빠지면 "여기는 안 된다"가 된다(의견 C-2).
const DIR = join(process.cwd(), 'src/components/admin');

describe('실적 화면 날짜 칸', () => {
  const files = readdirSync(DIR).filter((f) => /^Record.*\.tsx$/.test(f));

  it.each(files)('%s 의 날짜 칸마다 onPaste가 있다', (file) => {
    const inputs = readFileSync(join(DIR, file), 'utf8').split('<input').slice(1)
      .map((s) => s.slice(0, s.indexOf('/>')))
      .filter((s) => s.includes('type="date"'));
    for (const input of inputs) expect(input).toContain('onPaste=');
  });
});
