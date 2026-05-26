import { apiFetch } from './client';
import type { MasterItem, IncomeBracket, MasterKind } from '../../types/master';

export function getMasterItems<T extends MasterItem = MasterItem>(kind: MasterKind): Promise<T[]> {
  return apiFetch(`/master/${kind}`);
}

export function createMasterItem<T extends MasterItem = MasterItem>(
  kind: MasterKind,
  data: { name: string; order?: number },
): Promise<T> {
  return apiFetch(`/master/${kind}`, { method: 'POST', body: JSON.stringify(data) });
}

export function updateMasterItem<T extends MasterItem = MasterItem>(
  kind: MasterKind,
  id: string,
  data: Partial<{ name: string; order: number }>,
): Promise<T> {
  return apiFetch(`/master/${kind}/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
}

export function deleteMasterItem(kind: MasterKind, id: string): Promise<void> {
  return apiFetch(`/master/${kind}/${id}`, { method: 'DELETE' });
}

// 편의 함수: 소득구분은 order 정렬 필요
export const getIncomeBrackets = () => getMasterItems<IncomeBracket>('income-brackets');
