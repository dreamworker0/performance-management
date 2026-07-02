---
name: add-excel-export
description: 새 Excel(.xlsx) 내보내기 함수를 추가할 때 기존 패턴(src/lib/excelExport.ts)을 따르는 가이드. 실적·이용자·통계 집계표 다운로드.
---

# Excel 내보내기 모듈 추가 스킬

이 앱의 데이터 내보내기는 두 갈래다. 새 기능이 어느 쪽인지 먼저 판단한다.

| 방식 | 파일 | 언제 |
|------|------|------|
| **클라이언트 사이드 `.xlsx`** | `src/lib/excelExport.ts` | 화면에 이미 로드된 데이터를 그대로(서식·병합·소계 포함) 내려받을 때. `xlsx` 라이브러리를 브라우저에서 동적 import. |
| **서버 사이드 CSV** | `src/lib/api/exports.ts` | 대용량·서버 집계가 필요할 때. Cloud Run `/exports/*` 엔드포인트가 CSV를 생성하고 `apiFetchBlob`으로 받아 다운로드. |

> 컴포넌트에서 `fetch()`를 직접 부르지 않는다(CLAUDE.md 절대 규칙 #6). 서버 내보내기는 반드시 `src/lib/api/exports.ts`를 경유한다.

## 기존 Excel 모듈 현황

모든 클라이언트 `.xlsx` 함수는 `src/lib/excelExport.ts` 한 파일에 모여 있다:

| 함수 | 시트명 | 용도 |
|------|--------|------|
| `downloadPerformanceExcel` | 실적내역 | 실적 5유형 목록(일자·사업분류·대상자·참가인원 등)을 평면 시트로 다운로드 |
| `downloadCategoryStatsExcel` | 실적집계표 | "사업 분류별 실적" 테이블(이중 헤더·소계·병합) 그대로 다운로드 |
| `downloadAgeStatsExcel` | 나이대별_실적 | "나이대별 실적" 테이블(이중 헤더·소계·병합) 그대로 다운로드 |

서버 CSV(참고): `src/lib/api/exports.ts` — `downloadPerformanceCSV({ year, categoryId?, filename })`.

## 공통 패턴 (클라이언트 `.xlsx`)

모든 Excel export 함수는 동일한 구조를 따른다.

### 1. 함수 시그니처

```ts
export async function downloadXxxExcel(
  records: PerformanceRecord[],
  filename = '기본파일명',
  { onError }: { onError?: (msg: string) => void } = {},
): Promise<boolean> {
```

- 반환은 `Promise<boolean>` — 성공 `true`, 빈 데이터/오류 `false`.
- 실패 메시지는 `throw` 대신 `onError` 콜백으로 넘긴다(컴포넌트에서 `showToast`로 표시).

### 2. 함수 구조 (5단계)

```ts
// 1단계: 빈 데이터 체크
if (!records || records.length === 0) {
  onError?.('다운로드할 데이터가 없습니다.');
  return false;
}

try {
  // 2단계: xlsx 동적 import (번들 최적화)
  const XLSX = await import('xlsx');

  // 3단계: 데이터 변환 (한글 헤더 사용)
  const rows = records.map((rec) => ({
    '일자': formatDate(rec.date),
    '사업명': rec.category?.name || '',
    '실적유형': RECORD_TYPE_LABEL[rec.recordType] || rec.recordType,
    '참가인원(명)': rec.headCount || 0,
    // ...
  }));

  // 4단계: 워크시트 생성 + 열 너비 설정
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 12 }, // 일자
    { wch: 20 }, // 사업명
    { wch: 12 }, // 실적유형
    { wch: 12 }, // 참가인원(명)
  ];

  // 5단계: 워크북 생성 및 다운로드
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '시트명');
  XLSX.writeFile(wb, `${filename}.xlsx`);
  return true;
} catch (err) {
  const msg = err instanceof Error ? err.message : '엑셀 생성 중 오류가 발생했습니다.';
  onError?.(msg);
  return false;
}
```

### 3. 이중 헤더·소계·병합이 필요한 집계표

`downloadCategoryStatsExcel` / `downloadAgeStatsExcel`처럼 화면 테이블 모양(이중 헤더, 소계 행, 셀 병합)을 그대로 옮길 때는 `json_to_sheet` 대신 **`aoa_to_sheet`(2차원 배열) + `ws['!merges']`** 를 쓴다. 두 함수의 `merges` 계산 로직을 참고해 재활용한다.

## 새 Excel 함수 추가 절차

1. **타입 확인**: 넘겨받을 데이터 타입(`PerformanceRecord`, `CategoryStatRow` 등)을 import. 새 집계 행이면 `excelExport.ts`에 인터페이스 추가.
2. **함수 구현**: 위 5단계 패턴 그대로 `src/lib/excelExport.ts`에 추가.
3. **컴포넌트 연동**: 해당 페이지 다운로드 버튼에 연결.

```tsx
import { downloadPerformanceExcel } from '../../lib/excelExport';

const handleExcelDownload = async () => {
  await downloadPerformanceExcel(records, `실적내역_${year}`, {
    onError: (msg) => showToast(msg, 'error'),
  });
};
```

## 핵심 규칙

1. **동적 import 필수**: `const XLSX = await import('xlsx')` — 번들 크기 최적화.
2. **한글 헤더**: 열 키는 반드시 한글로 작성(사용자가 바로 읽을 수 있도록).
3. **열 너비(wch)**: 한글 기준 `wch` 값 설정(일자 12, 사업명 20, 이름 15, 참가인원 12, 메모 25 등).
4. **빈 데이터 체크 + try/catch**: 빈 배열이면 `onError`로 알리고 `false` 반환. 생성 로직 전체를 `try/catch`로 감싸 오류도 `onError`로 전달.
5. **파일 하나에 통합**: 새 함수는 기존 `excelExport.ts`에 추가(별도 파일 생성하지 않음).
6. **날짜 포맷**: 신규 도메인 날짜는 API에서 ISO 문자열로 온다. 파일 상단 `formatDate(string | Date)` 헬퍼로 `YYYY-MM-DD` 정규화해 재사용한다(Firestore Timestamp 변환은 이 도메인에 없다).
7. **서버 CSV는 API 경유**: 대용량·서버 집계 내보내기는 `src/lib/excelExport.ts`가 아니라 `src/lib/api/exports.ts`(`apiFetchBlob`)에 추가한다.
