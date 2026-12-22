import { apiFetch } from './client';
import type { CategoryNode, CategoryYearPolicy } from '../../types/category';
import { CategoriesResponseSchema } from '../../schemas/api';

export function getCategories(year?: number, myScope?: boolean): Promise<CategoryNode[]> {
  const params = new URLSearchParams();
  if (year !== undefined) params.set('year', String(year));
  if (myScope) params.set('myScope', 'true');
  const qs = params.toString() ? `?${params.toString()}` : '';
  return apiFetch(`/categories${qs}`, { schema: CategoriesResponseSchema });
}

export function getCategory(id: string): Promise<CategoryNode> {
  return apiFetch(`/categories/${id}`);
}

export interface CreateCategoryInput {
  parentId?: string | null;
  name: string;
  year?: number;
}

export function createCategory(data: CreateCategoryInput): Promise<CategoryNode> {
  return apiFetch('/categories', { method: 'POST', body: JSON.stringify(data) });
}

export interface UpdateCategoryInput {
  name?: string;
  isActive?: boolean;
  targetCount?: number | null;
  targetUniquePeople?: number | null;
  targetTotalPeople?: number | null;
  isPaid?: boolean | null;
  assignedUserIds?: string[];
  assignedTeamIds?: string[];
  instructorUserIds?: string[];
  isMealService?: boolean;
}

export function updateCategory(id: string, data: UpdateCategoryInput): Promise<CategoryNode> {
  return apiFetch(`/categories/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
}

/** 분류 이동 결과. dryRun 이면 category 가 null 이고 아무것도 바뀌지 않는다. */
export interface CategoryMoveResult {
  dryRun: boolean;
  category: CategoryNode | null;
  fromPath: string;
  toPath: string;
  /** 함께 옮겨지는 활성 실적 수 (하위 사업 포함) */
  recordCount: number;
  /** 함께 옮겨지는 출석부 등록 명단 수 */
  enrollmentCount: number;
  /** 옮겨지는 항목 수 (자기 + 하위) */
  movedNodeCount: number;
  /** 옮길 곳이 사업 단위였다면 true — 옮긴 뒤 상위 항목으로 바뀐다 */
  targetWasLeaf: boolean;
  /** 옮긴 뒤 하위가 없어 사업 단위로 돌아가는 원래 상위 항목 */
  emptiedParent: { id: string; name: string } | null;
}

/**
 * 사업(또는 하위가 딸린 분류)을 다른 상위 항목 아래로 옮긴다. 실적은 사업과 함께 옮겨진다.
 * parentId 가 null 이면 맨 위(1단계)로. dryRun 으로 먼저 함께 옮겨질 실적 건수를 확인한다.
 */
export function moveCategory(
  id: string,
  data: { parentId: string | null; dryRun?: boolean },
): Promise<CategoryMoveResult> {
  return apiFetch(`/categories/${id}/move`, { method: 'POST', body: JSON.stringify(data) });
}

export function deleteCategory(id: string): Promise<void> {
  return apiFetch(`/categories/${id}`, { method: 'DELETE' });
}

export interface BulkDeleteCategoriesResult {
  requestedCount: number;
  deletedCount: number;
  skippedCount: number;
  deleted: string[];
  skipped: Array<{ id: string; name: string; reason: string }>;
}

export function bulkDeleteCategories(ids: string[]): Promise<BulkDeleteCategoriesResult> {
  return apiFetch('/categories/bulk-delete', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
}

export interface CategoryMetaPatch {
  isActive?: boolean;
  isPaid?: boolean | null;
  targetCount?: number | null;
  targetUniquePeople?: number | null;
  targetTotalPeople?: number | null;
  /** replace: 덮어쓰기 · add: 기존에 더하기 · clear: 모두 해제. 없으면 담당자는 그대로. */
  assigneeMode?: 'replace' | 'add' | 'clear';
  assignedUserIds?: string[];
  assignedTeamIds?: string[];
  instructorUserIds?: string[];
}

export function bulkUpdateCategories(
  ids: string[],
  patch: CategoryMetaPatch,
): Promise<{ updatedCount: number }> {
  return apiFetch('/categories/bulk-update', {
    method: 'POST',
    body: JSON.stringify({ ids, patch }),
  });
}

export interface BulkCategoryRow {
  names: string[];
  isActive?: boolean;
  isPaid?: boolean | null;
  targetCount?: number | null;
  targetUniquePeople?: number | null;
  targetTotalPeople?: number | null;
  /** 담당 팀·담당자 — 일괄 업로드·등록 화면에서 행마다 실어 보낸다. */
  assignedUserIds?: string[];
  assignedTeamIds?: string[];
}

export interface BulkCategoryResult {
  totalRows: number;
  successCount: number;
  skippedCount: number;
  updatedCount: number;
  failedCount: number;
  pathNodesCreated: number;
  success: Array<{ row: number; id: string; name: string; path: string; action: 'create' | 'skip' | 'update' }>;
  failed: Array<{ row: number; name: string; reason: string }>;
}

export function bulkCreateCategories(
  rows: BulkCategoryRow[],
  year?: number,
  mode?: 'create' | 'upsert',
): Promise<BulkCategoryResult> {
  return apiFetch('/categories/bulk', {
    method: 'POST',
    body: JSON.stringify({
      rows,
      ...(year !== undefined ? { year } : {}),
      ...(mode !== undefined ? { mode } : {}),
    }),
  });
}

// ── 회계연도별 단계 정책 ─────────────────────────────────────────
export function getCategoryYearPolicies(): Promise<CategoryYearPolicy[]> {
  return apiFetch('/categories/policies');
}

export function getCategoryYearPolicy(year: number): Promise<CategoryYearPolicy | null> {
  return apiFetch<CategoryYearPolicy>(`/categories/policies/${year}`).catch((err: unknown) => {
    if (err && typeof err === 'object' && 'status' in err && (err as { status: number }).status === 404) {
      return null;
    }
    throw err;
  });
}

export function upsertCategoryYearPolicy(data: { fiscalYear: number; levelLabels: string[] }): Promise<CategoryYearPolicy> {
  return apiFetch('/categories/policies', { method: 'PUT', body: JSON.stringify(data) });
}

export function deleteCategoryYearPolicy(year: number): Promise<void> {
  return apiFetch(`/categories/policies/${year}`, { method: 'DELETE' });
}

// 카테고리가 존재하는 회계연도 목록 (선택지용)
export function getCategoryYears(): Promise<number[]> {
  return apiFetch('/categories/years');
}

// 년도 복제 (fromYear → toYear)
export function copyCategoriesFromYear(fromYear: number, toYear: number): Promise<{ copiedCount: number; toYear: number }> {
  return apiFetch('/categories/copy-from-year', {
    method: 'POST',
    body: JSON.stringify({ fromYear, toYear }),
  });
}
