# AGENTS.md

이 파일은 에이전트 도구(Claude Code, Antigravity 등) 공용 진입점이다. 실제 규칙은 아래 두 SoT를 따른다.

- **프로젝트 메타 (스택·디렉토리·명령어·도메인 모델·절대 규칙 10개)**: [CLAUDE.md](CLAUDE.md)
- **에이전트 행동 헌법 (Don'ts, 자동 교정 루프, 서브 에이전트 활용 정책)**: [.agent/agents.md](.agent/agents.md)

두 문서가 충돌하면 [`.agent/agents.md` §1.4 충돌 해소 원칙](.agent/agents.md)을 적용한다. 도메인 규칙(예: `organizationId` 격리)이 양쪽에 등장하면 `.agent/agents.md`가 우선.

## 에이전트 도구별 주의

| 도구 | 자동 로드 파일 | 비고 |
|---|---|---|
| Claude Code | `CLAUDE.md` 하나뿐. 헌법은 `CLAUDE.md` 머리의 `@.agent/agents.md` import로 함께 로드된다 | `.agent/rules/`·`.agent/skills/`·`.agent/workflows/`는 **자동으로 읽히지 않는다** — `CLAUDE.md` 링크를 따라가거나, `.claude/skills/`의 포인터 스킬(자동 발동)·`.claude/commands/`의 포인터 명령으로 노출된 것만 쓰인다. `AGENTS.md`(이 파일)도 읽지 않는다. `.claude/hooks/`로 시크릿 차단(Write/Edit/Bash)·배포 게이트(미검증 시 차단)·fetch() 직접 호출 감지·라우터 Prisma import 감지 hook 활성화 |
| Antigravity | `AGENTS.md`(이 파일), `.agent/**` | Claude 전용 hook은 발동하지 않음. 동일 가드가 필요하면 Antigravity 자체 룰 시스템에 별도 설정 필요 |

## 응답 언어 & 커밋 스타일

- 응답·주석·커밋 메시지 모두 **한국어**
- 커밋: Conventional Commits (`feat:`, `fix:`, `chore:`, `refactor:`, `docs:`, `test:`) — commitlint로 강제
