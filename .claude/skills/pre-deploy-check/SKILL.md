---
name: pre-deploy-check
description: Firebase 배포 직전에 type-check, lint, test, 번들 크기, 인덱스 동기화, 환경 변수, CHANGELOG 갱신을 일괄 점검한다. 사용자가 "배포 전 점검", "배포 준비", "릴리즈 준비", "배포 가능한지 확인" 등을 요청할 때 발동한다.
---

# 배포 전 점검 (pre-deploy-check)

사회복지관 실적관리 PWA(`performance-management`)의 배포 직전 루틴. Firebase Hosting + Cloud Run API + Cloud Functions 3개 표면을 함께 점검한다.

## 발동 조건

- 사용자가 "배포 준비", "배포 전 점검", "배포해도 되는지 확인", "릴리즈 노트 갱신" 등을 명시했을 때
- `firebase deploy` 실행 직전
- `chore: 배포 전 ...` 커밋 직전

## 점검 순서 (순서 중요)

### 1. Node 버전 확인

```bash
node --version  # 22 권장(Functions·Cloud Run 런타임 일치). 24도 빌드 가능 — Vite 8이 과거 Rollup 실패 해소
```

런타임(Functions·Cloud Run)이 22이므로 22를 권장한다. 24로 빌드해도 무방하지만, 런타임 불일치가 의심되면 `fnm use 22`로 맞춘 뒤 재확인.

### 2. 정적 검사 (병렬 실행 가능)

```bash
npm run type-check
npm run lint
```

- 에러 0건이 통과 조건. 경고(warning)는 lint-staged에서 `--max-warnings=0`으로 막혀 있으므로 사실상 0건이어야 함.
- 실패 시 사용자에게 보고하고 중단. 자의로 코드를 고치지 말 것.

### 3. 단위 테스트

```bash
npm test
```

- 새로 추가/수정된 코드 경로에 대한 테스트가 누락되지 않았는지 함께 확인.
- Firestore Rules를 수정했다면 `npm run test:rules`도 실행.

### 4. 번들 사이즈 점검

```bash
npm run build
```

- `postbuild` 훅이 `scripts/check-bundle-size.ts`로 자동 체크. 임계치 초과 시 빌드가 실패한다.
- 통과 시 `dist/` 산출물 확인.

### 5. Firestore 인덱스 동기화

서버 쪽 Firestore(API의 기관 미러·Functions)에 새 복합 쿼리(`where + orderBy` 등)가 추가됐다면 `firestore.indexes.json`에 인덱스가 있는지 확인(프론트는 Firestore를 쓰지 않는다):

```bash
# 최근 변경된 firestore 쿼리 검토
git diff master -- api/src/ functions/src/ | grep -n "collection(\|where(\|orderBy("
```

인덱스 누락은 운영에서만 터지는 사일런트 실패. 의심되면 사용자에게 확인 요청.

### 6. 환경 변수 점검

```bash
# 새 VITE_* 변수가 코드에 추가됐는데 .env.local.example에 빠졌는지
git diff master -- src/ | grep -oE 'VITE_[A-Z_]+'
```

`functions/src/`에 새 `process.env.*` 참조가 추가됐다면 Firebase Functions 환경변수에도 설정 필요(`firebase functions:config` 또는 `.env`).

### 7. CHANGELOG 갱신

`CHANGELOG.md`에 이번 배포 분 변경사항이 반영됐는지 확인. Phase 단위 작업이면 Phase 번호 포함. 누락 시 사용자에게 작성 의사 확인 후 진행 (자동으로 임의 작성 금지).

### 8. Cloud Functions 헬스 체크 (선택)

```bash
curl -s https://performance-management-api-909413375963.asia-northeast3.run.app/health
# 기대: {"status":"ok"}. Functions 로그는 `firebase functions:log`
```

배포 *후* 점검 용도이지만, 직전 배포가 의심스럽거나 외부 API 의존성 변경이 있다면 사전 한 번 더. (전체 절차는 `.agent/workflows/health.md`)

### 9. 배포 게이트 마커 기록 (전 항목 통과 시에만)

위 1~8단계에서 **차단 항목이 하나도 없을 때만** 마커를 기록한다. 이 마커가 있어야 `deploy-gate` 훅이 `firebase deploy` / `gcloud run deploy`를 통과시킨다(마커 없으면 차단).

```bash
node -e "require('fs').writeFileSync('.claude/.deploy-verified', new Date().toISOString())"
```

- 마커 유효 기간은 **30분**. 점검 후 시간이 지나 배포하면 다시 점검·기록해야 한다.
- 차단 항목이 하나라도 있으면 **마커를 만들지 말 것**. 게이트가 배포를 막아야 한다.
- 마커는 `.gitignore` 대상(커밋되지 않음).

## 보고 형식

각 단계 결과를 다음 형식으로 요약:

```
✓ Node 22.x 확인
✓ type-check 통과
✓ lint 통과 (0 errors, 0 warnings)
✓ 단위 테스트 49/49 통과
✓ 빌드 성공 (번들 크기 임계치 내)
⚠ firestore.indexes.json — 새 쿼리 X건 검토 필요: <파일:라인>
✗ CHANGELOG.md — 이번 배포 분 항목 누락

배포 가능 여부: 차단 (CHANGELOG 갱신 필요)
```

차단 항목이 있으면 사용자 확인 전까지 `firebase deploy` 제안하지 말 것.

## 자주 놓치는 것

- **Functions index.ts export 누락** — 새 함수를 `functions/src/index.ts`에서 export하지 않으면 배포돼도 호출 불가.
- **Cloud Run 라우트 등록 누락** — 새 라우트를 `api/src/routes/index.ts`에 등록하지 않으면 Cloud Run에 노출되지 않는다.
- **Prisma 마이그레이션 미적용** — 스키마 변경 후 `npm run api:db:migrate` 없이 Cloud Run 배포 시 운영 쿼리 실패.
- **firestore.rules 변경 후 룰 테스트 누락** — `npm run test:rules`는 별도로 돌려야 한다.
- **PWA 캐시 무효화** — `public/sw.js`나 `index.html` cache-control 변경 없이 배포 시 구버전이 잔존.
