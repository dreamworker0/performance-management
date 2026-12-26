# 🔄 배포 롤백 전략

> 프로덕션 장애 발생 시 안전하게 이전 상태로 되돌리는 절차.

---

## 장애 시 롤백 순서

> **Rules → Functions → Cloud Run API → Hosting** 순서로 롤백한다.
> 데이터 접근 규칙이 가장 먼저 안전해야 하고, 프론트엔드는 마지막에 복구한다.

```
1. Firestore/Storage Rules 롤백  (데이터 보호 최우선)
2. Cloud Functions 롤백           (서버 로직 복구)
3. Cloud Run API 롤백             (도메인 API 복구 — 리비전 트래픽 전환)
4. Hosting 롤백                   (프론트엔드 복구)
```

---

## 1. Firebase Hosting 롤백

### 방법 A: Firebase Console (가장 빠름)
1. [Firebase Console](https://console.firebase.google.com) → Hosting
2. **릴리즈 기록**에서 이전 버전 옆 `⋮` 클릭
3. **"롤백"** 선택 → 즉시 반영 (캐시 무효화 포함)

### 방법 B: CLI
firebase CLI에는 되돌리기 전용 명령이 없다. 이전 **버전 ID**를 라이브 채널로 복제한다.
```bash
firebase hosting:clone performance-management-e52ed@<VERSION_ID> performance-management-e52ed:live
```
버전 ID를 CLI로 조회할 수 없으므로(배포 로그나 Hosting REST API에서 찾아야 한다) 급할 때는 방법 A가 낫다.

### 방법 C: 이전 커밋으로 재배포
```bash
git log --oneline -5                    # 이전 정상 커밋 확인
git checkout <commit-hash>              # 해당 커밋으로 이동
npm run build                           # 빌드
firebase deploy --only hosting          # Hosting만 배포
git checkout master                     # 원래 브랜치로 복귀
```

---

## 2. Cloud Functions 롤백

### 방법 A: 이전 커밋에서 재배포 (추천)
```bash
git log --oneline -5                    # 이전 정상 커밋 확인
git checkout <commit-hash>              # 해당 커밋으로 이동
cd functions && npm ci && npm run build # 의존성 설치 + 빌드
cd .. && firebase deploy --only functions --project performance-management-e52ed
git checkout master                     # 원래 브랜치로 복귀
```

### 방법 B: GCP Console에서 트래픽 전환
1. [Cloud Console](https://console.cloud.google.com) → Cloud Functions
2. 해당 함수 선택 → **수정 버전** 탭
3. 이전 버전으로 트래픽 100% 전환

### 특정 함수만 롤백
```bash
# 특정 함수만 재배포
firebase deploy --only functions:ocrDocument,functions:askAI
```

---

## 2-1. Cloud Run API 롤백 (performance-management-api, asia-northeast3)

Cloud Run은 배포마다 불변 리비전을 남기므로, 롤백 = 이전 정상 리비전으로 트래픽 100% 전환이다(재빌드 불필요, 가장 빠름).

> **자동 롤백 (2026-09-25~)**: `deploy-api.yml` 이 배포 후 검증(`/health/ready`·트래픽 100%)에 실패하면 배포 직전에 기록한 리비전으로 트래픽을 **자동으로** 되돌린다. 잡은 실패로 남아 실패 메일이 간다. 로그의 `직전 리비전 ... 으로 롤백했다` 줄을 확인하고 원인을 고친 뒤 다시 배포한다.
> 아래 수동 절차가 필요한 경우: 검증은 통과했는데 운영에서 문제가 드러났을 때, 배포 직전에 트래픽이 분할돼 있어 롤백 대상이 기록되지 않았을 때, 되돌린 리비전의 검증까지 실패했을 때.

### 방법 A: 이전 리비전으로 트래픽 전환 (추천)
```bash
# 리비전 목록 확인 (최신순)
gcloud run revisions list --service performance-management-api \
  --region asia-northeast3 --project performance-management-e52ed

# 직전 정상 리비전으로 트래픽 100% 전환
gcloud run services update-traffic performance-management-api \
  --region asia-northeast3 --project performance-management-e52ed \
  --to-revisions <REVISION_NAME>=100
```

### 방법 B: GCP Console
1. Cloud Console → Cloud Run → `performance-management-api`
2. **수정 및 롤백** → 리비전 목록에서 이전 정상 리비전 선택 → 트래픽 100%

### ⚠️ 마이그레이션 주의 (중요)
- 리비전 롤백은 **애플리케이션 코드**만 되돌린다. **DB 스키마는 되돌아가지 않는다.**
- 이번 배포에 파괴적 마이그레이션(컬럼/테이블 삭제 등)이 포함됐다면, 코드만 롤백해도
  구버전 코드가 이미 바뀐 스키마와 불일치해 오류가 날 수 있다.
- **원칙: 파괴적 마이그레이션은 롤백(down)하지 말고 롤포워드(수정 마이그레이션 추가)로 해결**한다.
  스키마 복구가 불가피하면 Cloud SQL 시점 복구(PITR)·백업으로 복구를 검토한다([OPERATIONS.md](OPERATIONS.md) 4.4).
- **`00173-k4m`과 그 이전 리비전으로 되돌리지 않는다.** 2026-12-26 Cloud SQL 전환 전의 리비전이라 읽기 전용으로 남은 옛 Neon을 본다 —
  저장이 전부 실패하고 전환 뒤의 자료가 보이지 않는다.

---

## 3. Firestore Rules 롤백

### 방법 A: Firebase Console (가장 빠름)
1. Firebase Console → Firestore → **규칙** 탭
2. **규칙 기록** 클릭 → 이전 버전 선택
3. **되돌리기** 버튼

### 방법 B: Git에서 이전 규칙 복원
```bash
git log --oneline -- firestore.rules    # 이전 정상 버전 확인
git checkout <commit-hash> -- firestore.rules
firebase deploy --only firestore:rules --project performance-management-e52ed
```

### Storage Rules도 동일
```bash
git checkout <commit-hash> -- storage.rules
firebase deploy --only storage --project performance-management-e52ed
```

---

## 4. 배포 전 체크리스트

배포 전에 아래 항목을 확인하여 롤백 필요성을 최소화한다:

- [ ] `npm run build` 성공
- [ ] `npx vitest run` 전체 테스트 통과
- [ ] `cd functions && npm run build && npm test` Functions 빌드+테스트 통과
- [ ] `npx tsc --noEmit` 타입 체크 통과
- [ ] Firestore Rules 변경 시 → `firebase deploy --only firestore:rules` 먼저 단독 배포

> **💡 Tip**: 워크플로우 `/deploy`를 사용하면 빌드→테스트→배포를 한 번에 실행합니다.

---

## 5. 장애 대응 커뮤니케이션

| 단계 | 행동 |
|------|------|
| **감지** | Sentry 알림 또는 사용자 피드백으로 장애 확인 |
| **판단** | Cloud Functions 로그 확인 (`/logs` 워크플로우) |
| **롤백** | 위 순서에 따라 영향 범위에 맞게 롤백 |
| **확인** | 서비스 정상 동작 확인 (주요 기능 수동 테스트) |
| **원인 분석** | 장애 원인 파악 후 수정 → 재배포 |
