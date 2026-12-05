# E2E 테스트

Playwright. 기본 실행은 `npm run test:e2e`.

## 두 갈래

| 프로젝트 | 대상 | 전제 |
|---|---|---|
| `public` | 랜딩·로그인 화면·약관·기관신청·a11y·PWA — 로그인 없이 보이는 표면 | 없음 (프론트 빌드만) |
| `setup` → `authenticated` | 로그인 뒤 핵심 흐름 | Auth 에뮬레이터 + 로컬 API + 테스트 DB |

`E2E_API_BASE`가 없으면 `setup`·`authenticated`가 통째로 skip되고 `public`만 돈다.
CI(`ci.yml`의 `browser` 잡)는 지금 이 상태다 — 아래 "CI" 절 참고.

## 인증 시나리오 로컬 실행

네 가지가 동시에 떠 있어야 한다.

```bash
# 1) Auth 에뮬레이터 (9099)
npx firebase emulators:start --only auth

# 2) 테스트 DB에 스키마 + 시드
#    ⚠️ 운영 DB를 절대 쓰지 말 것. Neon 테스트 브랜치나 로컬 PostgreSQL을 쓴다.
export DATABASE_URL="postgresql://.../e2e_test"
cd api && npx prisma migrate deploy && npm run db:seed && cd ..

# 3) 로컬 API (8080)
cd api && npm run dev

# 4) 프론트 빌드 — 에뮬레이터에 붙는 번들이어야 한다
VITE_USE_EMULATOR=true npm run build

# 5) 실행
export E2E_API_BASE=http://localhost:8080
npm run test:e2e
```

시드(`api/src/lib/seed.ts`)가 만드는 것: 승인 기관 1 + 사용자 3(admin·employee·nutritionist)
+ 사업 트리(root→leaf) + 이용자 2 + 등록 명단.

`e2e/auth.setup.ts`는 그 UID와 **같은 UID**로 에뮬레이터 계정을 만든다. API는 역할·기관을
클레임이 아니라 DB의 User 행에서 읽으므로(`api/src/middleware/auth.ts`), UID가 어긋나면
로그인은 되는데 API가 404를 낸다. 픽스처가 UID 불일치를 감지해 바로 실패시킨다.

발급된 토큰은 `e2e/.auth/`에 남는다 — `.gitignore`에 있다.

## 덮는 흐름

`authenticated-flows.spec.ts`

1. 관리자가 이용자를 등록하고 목록에서 검색해 찾는다
2. 직원이 개별 실적(INDIVIDUAL)을 입력하고 목록에서 확인한다
3. 권한 없는 역할(영양사)이 실적·상담·내보내기·통계 API에서 403을 받는다
   — 2026-09-03에 닫은 페이지 권한 게이트의 회귀 방어. 대시보드 통계는 열려 있는지도
   함께 본다(과잉 차단 방지).

## 알려진 한계 — 브라우저 UI 로그인은 자동화돼 있지 않다

인증 시나리오는 실제 서버·실제 DB를 상대로 돌지만 **DOM은 지나지 않는다.**
앱의 유일한 로그인 경로가 Google 팝업(`signInWithPopup`)이라 브라우저 세션을 안정적으로
만들 수 없기 때문이다. 에뮬레이터 계정 선택 위젯을 자동화하는 방법이 있긴 하나 위젯 DOM에
의존해 잘 깨진다.

후속 과제 — 둘 중 하나가 서면 UI 흐름까지 덮을 수 있다.

- 개발·에뮬레이터 모드에서만 노출되는 이메일/비밀번호 로그인 경로를 앱에 둔다
  (`VITE_USE_EMULATOR=true`일 때만). 가장 확실하다.
- 에뮬레이터 계정 선택 위젯 자동화를 한 번 검증해 헬퍼로 고정한다.

## CI

**매 커밋 CI(`ci.yml`의 `browser` 잡)에서 인증 시나리오와 Lighthouse까지 돈다(2026-09-25~).** 프론트·API가 바뀐 커밋에서만 돌고, 시크릿이 없는 dependabot PR은 건너뛴다. 예전 `nightly.yml`은 지웠다(CI가 셀프호스티드로 옮겨 비용 이유가 사라졌다). 2026-12-05부터 CI는 다시 GitHub 호스티드에서 돈다. 저장소가 공개라 호스티드 분이 무료다.

같은 잡 안에서 위 로컬 절차를 재현한다.

- `postgres:16` 서비스 컨테이너(일회성) → `prisma migrate deploy` → `db:seed`
- Auth 에뮬레이터(`firebase-tools@15.31.0 emulators:start --only auth`) — 러너별 포트를 쓰려고 에뮬레이터 설정만 바꾼 임시 `firebase.e2e.json`으로 띄운다
- 로컬 API(`node dist/index.js`, `FIREBASE_AUTH_EMULATOR_HOST`)
- `E2E_API_BASE`로 `npx playwright test`
- **`scripts/check-authenticated-e2e.ts`가 JSON 리포트를 보고 인증 시나리오가 skip 됐으면 실패시킨다.** skip은 Playwright 기준으로 실패가 아니라서, 배선이 한 군데만 끊겨도 초록으로 보이기 때문이다.

셀프호스티드로 돌릴 때의 전제(2026-09-14~12-05에 해당했고, 지금은 호스티드라 해당 없음):
- **포트**: 한 PC에서 러너가 여러 대 돈다. 러너 이름의 숫자(`perf-1` → 1)로 포트 묶음(에뮬레이터·API·프리뷰·Lighthouse)을 나눈다. 로컬 기본값은 그대로다(`E2E_PREVIEW_PORT` 미설정 시 5178).
- **Chromium 시스템 라이브러리**: 러너 사용자는 sudo 비밀번호가 필요해 잡이 설치하지 못한다. 러너 머신(WSL)에서 한 번 `sudo npx playwright install-deps chromium`. 빠져 있으면 "브라우저 실행 환경 점검" 단계가 이 안내와 함께 실패한다.

실제 계정·운영 시크릿은 쓰지 않는다(에뮬레이터 + 임시 PII 키).
