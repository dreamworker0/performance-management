/**
 * 문서의 저장소 내부 링크가 실제 파일을 가리키는지 검사한다.
 *
 * 배경: 도메인을 Firestore → PostgreSQL로 이관하면서 파일이 사라졌는데 문서는 계속
 * 그 파일을 안내하고 있었다. CLAUDE.md는 에이전트가 그대로 따르는 지시서라
 * 일반 문서보다 드리프트 비용이 크다. 실제로 있었던 사례:
 *   - docs/FIRESTORE_BOUNDARY.md → src/lib/firestore/feedbacks.ts (이관 후 삭제된 파일)
 *   - CLAUDE.md "새 실적 필드 추가 → src/types/records.ts" (폐기된 레거시 파일)
 *
 * 검사 대상: 마크다운 링크 `[텍스트](경로)` 중 저장소 내부 상대 경로.
 * 제외: http(s)·mailto·앵커(#)만 있는 링크.
 *
 * 사용법: npx tsx scripts/check-doc-links.ts
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'fs';
import { dirname, join, relative, resolve } from 'path';

const ROOT = resolve(import.meta.dirname, '..');

/** 검사할 문서 위치 — 루트 마크다운 + docs/ + .agent/ + .claude/ */
const DOC_ROOTS = ['.', 'docs', '.agent', '.claude'];

/**
 * 링크 검사에서 제외할 디렉터리.
 *
 * `worktrees`는 `.claude/worktrees/` — 에이전트 세션이 만드는 로컬 작업 사본이다.
 * CI 러너에는 존재하지 않으므로 CI는 늘 통과하는데, 로컬에서는 사본 안의 낡은 문서가
 * 잡혀 **저장소 본체가 깨끗해도 항상 exit 1**이 났다(2026-09-05 감사에서 위반 6건이
 * 전부 worktree 사본이었다). 로컬과 CI가 다른 답을 내는 게이트는 "원래 빨갛다"고
 * 학습시켜 게이트 자체를 무력하게 만든다.
 */
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'coverage', 'build', 'worktrees']);

/**
 * 검사에서 제외할 문서 경로 조각.
 * docs/plans/는 날짜가 박힌 계획 스냅샷이라 당시 구조를 그대로 남겨 두는 것이 맞다 —
 * 지금 구조에 맞춰 고치면 기록으로서의 가치가 사라진다.
 */
const SKIP_DOCS = ['docs/plans/'];

function collectDocs(): string[] {
  const out: string[] = [];
  const walk = (dir: string, depth: number) => {
    for (const entry of readdirSync(dir)) {
      if (SKIP_DIRS.has(entry)) continue;
      const p = join(dir, entry);
      if (statSync(p).isDirectory()) {
        walk(p, depth + 1);
      } else if (entry.endsWith('.md')) {
        out.push(p);
      }
    }
  };
  for (const r of DOC_ROOTS) {
    const abs = join(ROOT, r);
    if (!existsSync(abs)) continue;
    if (r === '.') {
      // 루트는 하위 디렉터리를 훑지 않는다 (DOC_ROOTS의 나머지가 담당)
      for (const entry of readdirSync(abs)) {
        if (entry.endsWith('.md')) out.push(join(abs, entry));
      }
    } else {
      walk(abs, 0);
    }
  }
  return out;
}

interface Broken {
  doc: string;
  line: number;
  target: string;
}

const broken: Broken[] = [];

for (const doc of collectDocs()) {
  const rel = relative(ROOT, doc).split('\\').join('/');
  if (SKIP_DOCS.some((skip) => rel.startsWith(skip))) continue;

  const lines = readFileSync(doc, 'utf8').split('\n');
  lines.forEach((line, i) => {
    // 코드 블록 표시 줄은 건너뛴다 (예시 경로가 많다)
    if (line.trimStart().startsWith('```')) return;

    for (const m of line.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
      const raw = m[1]!;
      // 외부 URL·메일·앵커·로컬 파일 URL은 검사 대상이 아니다
      if (/^(https?:|mailto:|#|file:)/.test(raw)) continue;

      // 앵커·쿼리 제거
      const target = raw.split('#')[0]!.split('?')[0]!;
      if (!target) continue;

      // 문서 기준 상대 경로와 저장소 루트 기준 경로를 모두 인정한다 —
      // 문서마다 관례가 달라(루트 기준으로 적은 문서가 많다) 둘 다 유효한 안내로 본다.
      const candidates = [resolve(dirname(doc), target), resolve(ROOT, target)];
      if (!candidates.some(existsSync)) {
        broken.push({ doc: relative(ROOT, doc), line: i + 1, target: raw });
      }
    }
  });
}

if (broken.length > 0) {
  console.error(`\n❌ 존재하지 않는 파일을 가리키는 문서 링크 ${broken.length}건\n`);
  for (const b of broken) {
    console.error(`  ${b.doc}:${b.line}  →  ${b.target}`);
  }
  console.error(
    '\n파일이 이관·삭제되면 문서도 함께 고쳐야 합니다.\n' +
      'CLAUDE.md는 에이전트가 그대로 따르는 지시서라 특히 중요합니다.\n',
  );
  process.exit(1);
}

console.log('✅ 문서의 내부 링크가 모두 실제 파일을 가리킵니다.');
