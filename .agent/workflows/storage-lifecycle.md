---
description: Cloud Storage의 임시 폴더에 쌓이는 데이터에 수명 주기를 설정하여 비용을 절감하는 워크플로우 파일
---

# Cloud Storage 자동 삭제(Lifecycle) 설정 워크플로우

Firebase Cloud Storage는 시간이 지남에 따라 임시 파일들(`temp/`, `ocr_images/` 등)이 누적되어 하드디스크 보관 요금이 증가할 수 있습니다. 
이를 방지하기 위해 생성해놓은 `storage-lifecycle.json` 규칙을 수명 주기에 등록해야 합니다.

| 경로 | 보관 | 이유 |
|---|---|---|
| `temp/`, `ocr_images/` | 30일 | 비용 |
| `backups/firestore/` | 90일 | **개인정보 파기 약속** — 기관 데이터를 파기해도 백업에 남는다. 처리방침 제7조의 "백업은 최대 90일 이내 삭제"가 이 규칙에 기대고 있다(2026-10-05). PG 덤프(`backups/pg/`)는 `pg-backup.yml`이 90개만 남기므로 여기서 다루지 않는다 |

> ⚠️ 2026-10-05 확인 당시 운영 버킷(`performance-management-e52ed.firebasestorage.app`)에는 **규칙이 하나도 걸려 있지 않았다**(`lifecycle_config: null`). 파일만 있고 적용된 적이 없었다. 규칙 파일을 고치면 아래 2번을 다시 실행해야 반영된다.

이 워크플로우를 실행하려면 먼저 **GCP(Google Cloud CLI)가 설치**되어 있고, 로그인이 되어 있어야 합니다.

1. 터미널(혹은 PowerShell)에서 다음 명령을 실행하여 현재 로그인 상태와 프로젝트를 확인합니다.
```bash
gcloud auth login
gcloud config set project [YOUR_PROJECT_ID]
```

2. 루트 경로에 저장된 `storage-lifecycle.json` 파일을 운영 버킷에 적용합니다. 적용 즉시 기준보다 오래된 파일이 삭제 대상이 된다(실제 삭제는 하루 안에 진행).
```bash
gcloud storage buckets update gs://performance-management-e52ed.firebasestorage.app --lifecycle-file=storage-lifecycle.json
```

3. 올바르게 설정되었는지 다음 명령으로 확인합니다.
```bash
gcloud storage buckets describe gs://performance-management-e52ed.firebasestorage.app --format="default(lifecycle_config)"
```

`temp/`·`ocr_images/`는 30일, `backups/firestore/`는 90일이 지나면 자동 삭제된다.
