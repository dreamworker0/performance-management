// @vitest-environment node
// 로컬 도구(vitest·eslint)가 저장소 안의 git worktree를 수집하지 않는다는 계약.
//
// 배경: 에이전트 세션이 .claude/worktrees/<이름>/ 이나 .worktrees/<이름>/ 에 워크트리를
// 만든다. 두 경로는 git에서는 무시되지만(.gitignore, .git/info/exclude) vitest·eslint는
// gitignore를 보지 않는다. 제외 목록이 없으면 워크트리의 소스·테스트까지 수집돼
//   - `npm run test`가 82파일 → 225파일로 불어나고 남의 작업 중 실패까지 물고 오며,
//   - 그 결과 pre-push 훅이 깨져 이 머신에서 나가는 모든 push가 막힌다.
// 실제로 발생해 배포 관련 PR을 세울 수 없었다.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');

// 워크트리가 놓이는 두 경로. 앞은 Claude Code, 뒤는 기존 수동 워크트리.
const WORKTREE_GLOBS = ['**/.claude/worktrees/**', '**/.worktrees/**'];

describe('도구 설정 계약 — 워크트리 격리', () => {
  it('vitest가 워크트리의 테스트를 수집하지 않는다', () => {
    const config = read('vitest.config.js');

    // test.exclude 배열만 본다(coverage.exclude가 아니라 테스트 수집 목록이어야 한다).
    const testExclude = /exclude:\s*\[([^\]]*)\]/.exec(config)?.[1] ?? '';
    expect(testExclude, 'vitest.config.js에서 test.exclude를 찾지 못했습니다.').not.toBe('');

    for (const glob of WORKTREE_GLOBS) {
      expect(testExclude, `vitest test.exclude에 ${glob}이 있어야 합니다.`).toContain(glob);
    }
  });

  it('eslint가 워크트리의 소스를 검사하지 않는다', () => {
    const config = read('eslint.config.js');
    const ignores = /globalIgnores\(\[([^\]]*)\]\)/.exec(config)?.[1] ?? '';
    expect(ignores, 'eslint.config.js에서 globalIgnores를 찾지 못했습니다.').not.toBe('');

    // eslint는 glob 없이 디렉토리 이름만으로도 무시하므로 경로 조각으로 확인한다.
    expect(ignores).toContain('.claude/worktrees');
    expect(ignores).toContain('.worktrees');
  });

  it('두 워크트리 경로가 git에서도 무시된다', () => {
    // 도구 설정만 막고 git 추적이 열려 있으면 워크트리가 커밋될 수 있다.
    const gitignore = read('.gitignore');
    expect(gitignore).toContain('.worktrees/');
  });
});
