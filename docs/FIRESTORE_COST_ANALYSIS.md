# Firestore 비용 분석

> 기준: `firestore.indexes.json` 및 `functions/src/index.ts` (2026-07-31)

## 1. 현재 복합 인덱스

현재 복합 인덱스는 6개이며, `fieldOverrides`는 없습니다.

| 컬렉션 그룹 | 필드 |
|---|---|
| `notifications` | `targetUid` 오름차순, `createdAt` 내림차순, `__name__` 내림차순 |
| `notifications` | `targetUid` 오름차순, `read` 오름차순, `createdAt` 내림차순, `__name__` 내림차순 |
| `organizations` | `inviteCode` 오름차순, `status` 오름차순, `__name__` 오름차순 |
| `organizations` | `status` 오름차순, `createdAt` 내림차순, `__name__` 내림차순 |
| `organizations` | `status` 오름차순, `deletedAt` 내림차순, `__name__` 내림차순 |
| `mealServiceLogs` | `organizationId` 오름차순, `date` 내림차순, `__name__` 내림차순 |

각 복합 인덱스는 관련 컬렉션의 쓰기마다 함께 갱신되므로, 월간 비용 검토 시 Firestore 사용량과 인덱스 저장 용량을 함께 확인합니다.

## 2. 현재 배치 작업의 비용 특성

| 함수 | 실행 시점 | 주요 작업 | 비용 관찰 지점 |
|---|---|---|---|
| `backupFirestore` | 매일 03:00 (KST) | Firestore 전체 내보내기를 Cloud Storage에 시작 | 내보내기 작업과 백업 객체 저장 용량 |
| `dailyNightlyBatch` | 매일 04:30 (KST) | 삭제 예정 기관 정리와 기관 인증서 이미지 정리 | 대상 기관 수에 따른 Firestore·Storage 읽기/쓰기·삭제 |
| `syncHolidaysScheduled` | 매월 1일 06:00 (KST) | 공휴일 API 정보를 Firestore `system/holidays`에 동기화 | 공휴일 문서 읽기/쓰기와 외부 API 호출 |

## 3. 정기 점검

1. Firebase Console의 Firestore 사용량에서 읽기·쓰기·삭제와 저장 용량 추이를 확인합니다.
2. Cloud Storage에서 `backups/firestore/`의 백업 보존 용량을 확인합니다.
3. Cloud Functions 로그에서 세 배치 작업의 성공·실패와 실행 시간을 확인합니다.
