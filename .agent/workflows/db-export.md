---
description: 운영 데이터 백업 — Firestore 자동 백업 확인 + Cloud SQL PostgreSQL 내보내기
---
# /db-export (운영 데이터 백업) 워크플로우

저장소가 두 곳이므로 백업도 두 갈래다. 상세 절차·복구는 [OPERATIONS.md §4](../../OPERATIONS.md)가 원본이다.

1. **Firestore (레거시 도메인)** — 매일 03:00 KST `backupFirestore` 함수가 자동 백업한다. 수동 확인:
   ```
   gcloud storage ls gs://performance-management-e52ed.firebasestorage.app/backups/firestore/ | tail -3
   ```

2. **PostgreSQL/Cloud SQL (신규 도메인 — 이용자·사업·실적)** — 매일 03:00 KST `.github/workflows/pg-backup.yml`이 서울 버킷으로 자동 내보낸다(최근 90개 보관). 확인:
   ```
   gcloud storage ls gs://performance-management-e52ed.firebasestorage.app/backups/pg/ | tail -5
   ```
   마이그레이션·대량 import 직전에는 한 번 더 뜬다. `gh workflow run pg-backup.yml`이 기본이다. 추가로 인스턴스 안에도 남기려면(인스턴스와 함께 사라질 수 있어 대신하지는 못한다):
   ```
   gcloud sql backups create --instance perfmgmt-prod --project performance-management-e52ed
   ```

3. **주의** — 이용자 연락처·주소는 암호문(enc:v1:)으로 백업된다. `PII_ENCRYPTION_KEY`(Secret Manager) 없이는 복구해도 읽을 수 없다 → [rules/pii-encryption.md](../rules/pii-encryption.md).
