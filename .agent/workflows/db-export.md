---
description: 운영 데이터 백업 — Firestore 자동 백업 확인 + Neon PostgreSQL pg_dump
---
# /db-export (운영 데이터 백업) 워크플로우

저장소가 두 곳이므로 백업도 두 갈래다. 상세 절차·복구는 [OPERATIONS.md §4](../../OPERATIONS.md)가 원본이다.

1. **Firestore (레거시 도메인)** — 매일 03:00 KST `backupFirestore` 함수가 자동 백업한다. 수동 확인:
   ```
   gcloud storage ls gs://performance-management-e52ed.firebasestorage.app/backups/firestore/ | tail -3
   ```

2. **PostgreSQL/Neon (신규 도메인 — 이용자·사업·실적)** — 매일 03:00 KST `.github/workflows/pg-backup.yml`이 자동 덤프한다(최근 90개 보관). 확인:
   ```
   gcloud storage ls gs://performance-management-e52ed.firebasestorage.app/backups/pg/ | tail -5
   ```
   마이그레이션·대량 import 직전에는 한 번 더 뜬다. `gh workflow run pg-backup.yml`이 가장 간단하고, 손으로 뜨려면:
   ```
   pg_dump "$DATABASE_URL" --no-owner --no-acl --format=custom --file=backup_$(date +%Y%m%d).dump
   gcloud storage cp backup_*.dump gs://performance-management-e52ed.firebasestorage.app/backups/pg/
   ```

3. **주의** — 이용자 연락처·주소는 암호문(enc:v1:)으로 덤프된다. `PII_ENCRYPTION_KEY`(Secret Manager) 없이는 복구해도 읽을 수 없다 → [rules/pii-encryption.md](../rules/pii-encryption.md).
