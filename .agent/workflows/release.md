---
description: 프로젝트 버전업 및 배포 전 릴리즈 태그와 노트 생성 자동화
---
# /release 워크플로우

새로운 버전 배포를 준비하고, 깃 태그를 생성하는 파이프라인. 배포 전 변경사항이나 의존성 업데이트를 최종 점검할 때 사용합니다.

1. **상태 검증 & Lint 체크**
   - 워크스페이스가 깨끗한지(`git status`) 확인합니다.
   - `npm run lint` 로 잠재적인 문법 오류가 없는지 파악합니다.

2. **버전 올리기**
   사용자의 지시에 따라(Patch, Minor, Major 중 하나) 최신 `master`에서 만든 작업 브랜치에서 버전을 올립니다.
   ```bash
   git fetch origin
   git switch -c chore/release-v<버전> origin/master
   npm version patch --no-git-tag-version
   ```

3. **Changelog 발췌**
   최근 릴리즈(직전 Tag) 이후의 커밋 로그를 보여주어 사용자가 릴리즈 노트 초안을 작성하게 돕거나, AI가 이를 요약해줍니다.

4. **Sentry Release 연동 (권장)**
   명시적으로 Sentry CLI를 사용하거나, 새 버전에 매칭되는 Sentry Release 태그가 제대로 파싱되어 연동될 수 있는지 점검합니다. 필요한 경우 릴리즈 노트를 Sentry 측에도 업데이트합니다.

5. **PR 머지 후 태그 push**
   `master`는 보호돼 있어 버전 커밋도 PR로 올립니다.
   ```bash
   git commit -am "chore: 버전을 v<버전>으로 올린다"
   git push -u origin HEAD
   gh pr create --base master --fill
   ```
   CI가 통과하고 사용자가 승인하면 머지하고, **그 PR의 머지 커밋**에 태그를 붙입니다. `origin/master`에 붙이면 그사이 머지된 다른 커밋에 붙을 수 있습니다.
   ```bash
   gh pr merge <번호> --squash --delete-branch
   git fetch origin
   gh pr view <번호> --json mergeCommit --jq .mergeCommit.oid
   git tag v<버전> <위에서 나온 머지 커밋 SHA>
   git push origin v<버전>
   ```
