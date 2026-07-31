# [GUARD-2] 배포 전 검증 체크리스트

> **미러 대상**: `.claude/hooks/deploy-gate.mjs` (Claude Code에서는 차단 hook으로 강제)  
> **적용 대상**: Antigravity 에이전트 자율 점검 (배포 명령 제안 전 필수 확인)

---

## 강제 방식 (Claude Code)

Claude Code에서는 `deploy-gate.mjs` 훅이 `firebase deploy` / `gcloud run deploy` 직접 배포를 **차단(deny)**한다. 통과 조건은 둘 중 하나:

1. **검증 마커** — `pre-deploy-check`가 전 항목 통과 시 `.claude/.deploy-verified` 마커를 기록(30분 유효). 마커가 신선하면 통과.
2. **비상 우회** — 명령 앞에 `SKIP_DEPLOY_GATE=1`을 붙이면 게이트를 건너뛴다(비상 배포 전용, 권장하지 않음).

> CI 경유 배포(`git push origin master`, `gh run rerun`)는 CI 파이프라인이 검증하므로 게이트 대상이 아니다. Antigravity는 이 훅의 보호를 받지 못하므로 아래 체크리스트를 **자율적으로** 수행한다.

---

## 규칙 요약

에이전트는 아래 배포 명령을 **제안하거나 실행하기 전**, 체크리스트를 순서대로 확인한다.  
하나라도 통과하지 못하면 **배포 명령을 제안하지 않고** 실패한 단계를 사용자에게 보고한다.

---

## 배포 명령 목록 (이 명령 전 반드시 체크)

```
firebase deploy
firebase deploy --only hosting
firebase deploy --only functions
firebase deploy --only firestore:rules
gcloud run deploy
npm run deploy (내부적으로 위 명령 포함 시)
/deploy 워크플로우 실행
```

---

## 배포 전 필수 체크리스트

### Step 1 — Node.js 22 확인
```bash
fnm use 22 && node --version
# 22 권장(런타임 일치). Node 24도 빌드 가능 — 과거 Rollup 실패는 Vite 8이 해소.
```

### Step 2 — 타입 체크
```bash
npm run type-check
# 오류 0개 확인
```

### Step 3 — Lint
```bash
npm run lint
# 오류 0개 확인 (warning은 허용)
```

### Step 4 — 단위 테스트 (변경 관련)
```bash
npm test
# 변경된 파일 관련 테스트 전체 통과
```

### Step 5 — 프론트엔드 빌드 검증 (Hosting 배포 시)
```bash
npm run build
# 빌드 성공 확인
```

### Step 6 — API 스키마 migration 순서 확인 (Prisma 변경 시)
- migration SQL의 additive/파괴적 호환성을 검토한다.
- 운영 적용은 `.github/workflows/deploy-api.yml`의 별도 `migrate_only` run으로만 수행한다.
- additive는 `migrate_only` → `deploy_only`, 파괴적 변경은 `deploy_only` → `/health/ready`·트래픽 확인 → `migrate_only` 순서인지 확인한다.

### Step 7 — 신규 라우트 등록 확인
- `api/src/routes/` 에 새 라우터 파일 추가 시 `api/src/routes/index.ts`에 등록됐는지 확인

### Step 8 — Firestore 인덱스 동기화
- `firestore.indexes.json` 변경 시 배포 범위에 `--only firestore:indexes` 포함 확인

---

## 배포 후 확인 항목

- [ ] Firebase Hosting 도메인에서 정상 로드되는지 확인
- [ ] Cloud Run `/api/health` 엔드포인트 응답 확인
- [ ] Sentry에서 새 에러 스파이크 없는지 모니터링 (배포 후 5분)
- [ ] CHANGELOG.md 또는 업데이트 소식 반영 여부

---

## 배포 체크 실패 시 보고 형식

```
[GUARD-2 경고] 배포 전 검증 실패
- 실패 단계: Step N — {단계명}
- 오류 요약: {에러 메시지 요약}
- 권장 조치: {해결 방법}
배포 명령 실행을 중단합니다. 위 문제를 해결한 후 다시 요청해 주세요.
```

---

## 관련 규칙

- CLAUDE.md 절대 규칙 #2: Prisma 운영 migration·API 배포 분리
- CLAUDE.md 절대 규칙 #3: 신규 API 라우트 routes/index.ts 등록
- `.agent/agents.md` §2: 자동 교정 루프 (배포 전 Step 1~4 포함)
- `.agent/agents.md` §4 배포 체크리스트
- `.agent/workflows/deploy.md`: 전체 배포 자동화 워크플로우
