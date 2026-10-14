import { apiFetch } from './client';

export interface ImportPreviewResult {
  success: boolean;
  totalRows: number;
  validCount: number;
  errorCount: number;
  errors: Array<{ row: number; reason: string }>;
}

export interface ImportExecuteResult {
  success: boolean;
  createdCount?: number;
  preRegisteredCount?: number;
  /** 직원 임포트 — 이미 사전 등록됐거나 CSV 안에서 겹쳐 건너뛴 이메일 수 */
  skippedDuplicateCount?: number;
}

/**
 * 카테고리(관항목) CSV 임포트 (dry-run & 실제 실행)
 */
export function importCategories(csvText: string, dryRun: boolean = true): Promise<ImportPreviewResult | ImportExecuteResult> {
  return apiFetch('/import/categories', {
    method: 'POST',
    body: JSON.stringify({ csvText, dryRun }),
  });
}

/**
 * 직원 CSV 임포트 (dry-run & 실제 실행)
 */
export function importUsers(csvText: string, dryRun: boolean = true): Promise<ImportPreviewResult | ImportExecuteResult> {
  return apiFetch('/import/users', {
    method: 'POST',
    body: JSON.stringify({ csvText, dryRun }),
  });
}
