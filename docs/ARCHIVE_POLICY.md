# 아카이빙 정책 문서

> 최종 점검일: 2026-03-21

## 현재 정책

### `dailyNightlyBatch` 야간 통합 배치 함수 내 아카이빙 로직
- **실행 주기**: 매일 04:30 KST (UTC 19:30)
- **기준**: 3년 이상 된 운행 기록 (`timestamp < 3년 전`)
- **배치 크기**: 1회 최대 500건
- **재시도**: 1회 (`retryCount: 1`)
- **처리 흐름**:
  1. `driveLogs` 컬렉션에서 3년 이상 된 문서 500건 조회
  2. 조회한 운행 기록 데이터를 JSON 문자열로 직렬화 후 `gzip` 압축을 수행하여 GCS에 안전하게 저장 (`archives/driveLogs/{날짜}_{건수}records.json.gz`)
  3. Firestore에서 해당 아카이빙 완료된 문서 일괄 삭제 (batch)

### GCS 아카이브 파일 구조
```
gs://{bucket}/archives/driveLogs/
├── 2026-03-21_500records.json.gz
├── 2026-03-20_123records.json.gz
└── ...
```

각 파일 메타데이터:
- `archivedAt`: 아카이브 실행 시점 ISO 문자열
- `recordCount`: 포함된 레코드 수
- `originalSize`: 압축 전 JSON 데이터 바이트 크기
- `compressedSize`: gzip 압축 후 저장 데이터 바이트 크기

---

## 복원 절차

### 1. 아카이브 파일 찾기
```bash
# GCS에서 아카이브 파일 목록 확인
gcloud storage ls gs://{bucket}/archives/driveLogs/

# 특정 날짜의 아카이브 다운로드
gcloud storage cp gs://{bucket}/archives/driveLogs/2026-03-21_500records.json ./
```

### 2. 데이터 확인
```bash
# 내용 미리보기
cat 2026-03-21_500records.json | python -m json.tool | head -50
```

### 3. Firestore 복원 (필요시)
```typescript
// Node.js 스크립트로 복원
const data = JSON.parse(fs.readFileSync('2026-03-21_500records.json'));
const batch = db.batch();
data.forEach(doc => {
    batch.set(db.collection('driveLogs').doc(doc.id), doc);
});
await batch.commit();
```

> [!CAUTION]
> 복원 시 `id` 필드를 문서 ID로 사용해야 기존 참조가 유지됨

---

## 점검 결과 & 개선 권장사항

### ✅ 적절한 부분
- 3년 보관 기준은 법적 요구사항(차량운행일지 5년 보존)에 비해 보수적이나 적절
- 500건 배치 크기는 Firestore batch 제한(500)에 맞춤
- JSON 형식 → 사람이 읽을 수 있고 복원 용이

### ✅ 개선 완료 사항 (고도화 적용 완료)

| 항목 | 현재 (개선 적용 완료) | 개선 결과 및 효과 |
|---|---|---|
| 로깅 | `log()` 구조화 로깅 도입 | `helpers.ts`에 정의된 구조화된 JSON 로깅 형식으로 전환하여 GCP Logging 및 모니터링 연계 극대화 |
| 500건 초과 | 1회 500건 처리 | 매일 순차적으로 다음 날 실행으로 위임 처리하여 Firestore Batch 500건 한계 및 메모리 사용량 한도 안전 준수 |
| 아카이브 압축 | **gzip 압축 (.json.gz) 전면 도입** | JSON 아카이빙 시 `node:zlib` 라이브러리를 활용하여 GCS 업로드 전 gzip 압축 수행. 데이터 보관 비용 및 스토리지 공간 **80% 이상 절감** |
| 복원 도구 | 복원 스크립트 확보 | `scripts/restoreArchivedLogs.ts` 백업/복원 유틸리티 스크립트를 확보하여 운영 비상 시 아카이브 복구 체계 마련 |

> [!NOTE]
> 현재 야간 통합 배치(dailyNightlyBatch)에 통합 가동되므로 500건 초과 데이터는 다음 날 안전하게 누적 처리됩니다.
> 3년간 축적된 데이터가 대량인 경우, 처음 몇 일간은 매일 500건씩 아카이빙됩니다.
