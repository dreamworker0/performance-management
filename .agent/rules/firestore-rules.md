---
description: Firestore & Storage 보안 규칙 수정 가이드. firestore.rules 또는 storage.rules를 수정할 때 반드시 참고한다.
---

# 🔒 Firestore & Storage 보안 규칙 가이드

이 문서는 `firestore.rules`와 `storage.rules`를 수정할 때 따라야 할 규칙이다.

---

## 1. 지금 구조 — 클라이언트는 Firestore를 쓰지 않는다

2026-10-16부터 프론트엔드에는 Firestore SDK가 없다. 데이터는 전부 Cloud Run API로 읽고 쓴다. 남은 Firestore 문서(`organizations` 미러 등)는 서버가 Admin SDK로 다루며, **Admin SDK는 규칙을 거치지 않는다.**

그래서 `firestore.rules`는 클라이언트 접근을 막는 것이 기본이다. 유일한 예외는 `system/*`의 슈퍼관리자 읽기다. 규칙이 없는 경로도 기본으로 거부된다. 경계는 [docs/FIRESTORE_BOUNDARY.md](../../docs/FIRESTORE_BOUNDARY.md)를 본다.

- 새 데이터는 Firestore 컬렉션이 아니라 Prisma 모델과 API로 추가한다([add-api-route](../skills/add-api-route/SKILL.md)).
- 서버 전용 컬렉션을 추가했다면 닫혀 있음을 분명히 적는다.

```
match /collectionName/{docId} {
  allow read, write: if false; // 서버(Admin SDK) 전용
}
```

- 클라이언트 읽기·쓰기를 다시 여는 변경은 보안 규칙 변경이므로 사용자에게 먼저 확인한다([agents.md §5.4](../agents.md)).

## 2. 권한 판단은 토큰 클레임으로 한다

헬퍼 함수는 문서를 조회하지 않고 `request.auth.token`의 `role`·`orgId`만 본다. 클레임은 API가 가입·역할 변경 시점에 설정한다. 이메일이나 UID를 규칙에 적지 않는다.

| 함수 | 파일 | 뜻 |
|---|---|---|
| `isSignedIn()` | firestore | 로그인 여부 |
| `isSuperAdmin()` | 둘 다 | `role == 'superAdmin'` |
| `isOrgMember(orgId)` | 둘 다 | 토큰의 `orgId`가 같은지 |
| `isOrgAdmin(orgId)` | firestore | 그 기관의 `admin` |
| `isOrgStaffManager(orgId)` | firestore | 그 기관의 `admin` 또는 `teamLeader` |
| `isOrgDocumentReader(orgId)` | storage | 그 기관의 `admin` 또는 `teamLeader` |
| `isOwner(uid)` | firestore | 본인 여부 |

App Check는 쓰지 않는다. 규칙에서 `request.app`을 요구하지 않는다.

## 3. Storage Rules

클라이언트가 직접 올리는 곳은 `storage.rules`뿐이다. 정본은 그 파일이고, 지금 경로는 이렇다.

| 경로 | 읽기 | 쓰기 |
|---|---|---|
| `organizations/{orgId}/**` | 기관 관리자·팀장, 슈퍼관리자 | 서버만 |
| `mealServicePhotos/{orgId}/{파일}` | 그 기관 소속, 슈퍼관리자 | 그 기관 소속이 새 파일만, 5MB 미만 이미지 |
| `feedbacks/ocr-report/{userId}/{파일}` | 본인, 슈퍼관리자 | 서버만 |
| `feedbacks/{userId}/{파일}` | 본인, 슈퍼관리자 | 기관에 속한 본인 또는 슈퍼관리자, 5MB 미만 이미지 |

새 경로를 열 때는 네 가지를 모두 건다: 기관 또는 본인 확인, 크기 제한, MIME 제한, 덮어쓰기·삭제 허용 여부. `request.auth != null`만으로 열지 않는다. 로그인만 하면 다른 기관 파일까지 닿는다.

## 4. 주의사항

1. **규칙은 OR로 합쳐진다.** 겹치는 `match` 중 하나라도 허용하면 허용된다. 순서로 막을 수 없으므로 넓은 와일드카드를 두지 않는다.
2. **배포하면 모든 사용자에게 적용된다.** 규칙은 `master` push 뒤 CI가 성공하면 자동 배포된다.

## 5. 검증

규칙을 고치면 테스트도 함께 고친다. Java가 필요하다.

```bash
npm run test:rules           # firestore-tests/rules.test.ts
npm run test:rules:storage   # storage-tests/rules.test.ts
```

다음을 확인한다: 허용할 역할은 되는지, **다른 기관 사용자**와 **비로그인 사용자**는 막히는지. CI의 '보안 규칙' 잡이 같은 테스트를 돌린다. 수동 배포는 비상용이다([deploy-rules.md](../workflows/deploy-rules.md)).
