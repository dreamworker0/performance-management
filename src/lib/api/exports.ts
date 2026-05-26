import { apiFetchBlob } from './client';

/**
 * 실적 CSV 내보내기.
 * ProgressDashboard 등 컴포넌트에서 직접 fetch() 호출 금지 (CLAUDE.md 절대 규칙 #6).
 * 다운로드 트리거(앵커 클릭)도 여기서 함께 처리하므로 컴포넌트는 이 함수만 호출한다.
 */
export async function downloadPerformanceCSV(params: {
  year: number;
  categoryId?: string;
  filename: string;
}): Promise<void> {
  const q = new URLSearchParams();
  q.set('from', `${params.year}-01-01`);
  q.set('to', `${params.year}-12-31`);
  if (params.categoryId) q.set('categoryId', params.categoryId);

  const blob = await apiFetchBlob(`/exports/performance.csv?${q.toString()}`);

  // 브라우저 다운로드 트리거
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = params.filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(url);
}
