import { apiFetch } from './client';
import type {
  ClientListItem,
  ClientDetail,
  ClientProfile,
  ClientStatus,
  Gender,
  CreateClientInput,
  ProfileUpdateInput,
} from '../../types/client';

export interface ListClientsParams {
  status?: 'active' | 'closed';
  search?: string;
  page?: number;
  limit?: number;
}

export interface PaginatedClientsResult {
  clients: ClientListItem[];
  total: number;
  page: number;
  limit: number;
}

export function getClients(params: ListClientsParams & { page: number; limit: number }): Promise<PaginatedClientsResult>;
export function getClients(params?: ListClientsParams): Promise<ClientListItem[]>;
export function getClients(params: ListClientsParams = {}): Promise<ClientListItem[] | PaginatedClientsResult> {
  const q = new URLSearchParams();
  if (params.status) q.set('status', params.status);
  if (params.search) q.set('search', params.search);
  if (params.page !== undefined) q.set('page', String(params.page));
  if (params.limit !== undefined) q.set('limit', String(params.limit));
  const qs = q.toString();
  return apiFetch(`/clients${qs ? `?${qs}` : ''}`);
}

export function getClient(id: string): Promise<ClientDetail> {
  return apiFetch(`/clients/${id}`);
}

// 일괄 등록 "현재 데이터 포함" 다운로드용 — 목록 API에 없는 전체 프로필(주소·장애·메모·커스텀 필드)까지 포함.
export interface ClientExportItem {
  id: string;
  clientNumber: string;
  name: string;
  status: ClientStatus;
  profile: {
    gender: Gender | null;
    birthDate: string | null;
    phone: string | null;
    address: string | null;
    note: string | null;
    extraValues: Record<string, string | number> | null;
    adminDistrict: { id: string; name: string } | null;
    incomeBracket: { id: string; name: string } | null;
  } | null;
  disabilities: { disabilityType: { id: string; name: string } }[];
}

export function getClientsForExport(params: { status?: 'active' | 'closed' } = {}): Promise<ClientExportItem[]> {
  const q = new URLSearchParams();
  if (params.status) q.set('status', params.status);
  const qs = q.toString();
  return apiFetch(`/clients/export${qs ? `?${qs}` : ''}`);
}

export function createClient(data: CreateClientInput): Promise<ClientDetail> {
  return apiFetch('/clients', { method: 'POST', body: JSON.stringify(data) });
}

export interface DuplicateClientMatch {
  id: string;
  clientNumber: string;
  name: string;
  status: string;
  birthDate: string | null;
  phone: string | null;
}

// 같은 기관 내에 (이름+생년월일+전화) 완전 일치하는 이용자가 있는지 확인.
// birthDate와 phone이 모두 채워져 있어야 검증되고, 그 외엔 null 반환.
export function checkDuplicateClient(input: {
  name: string;
  birthDate?: string | null;
  phone?: string | null;
}): Promise<{ duplicate: DuplicateClientMatch | null }> {
  return apiFetch('/clients/check-duplicate', { method: 'POST', body: JSON.stringify(input) });
}

export function updateClient(id: string, data: { name?: string }): Promise<ClientDetail> {
  return apiFetch(`/clients/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
}

// 이용자 삭제 — 실적·상담 기록이 1건이라도 있으면 서버에서 409로 거부한다.
// 거부 시 응답 본문에 performanceCount/counselingCount가 포함되어 안내에 활용 가능.
export function deleteClient(id: string): Promise<{ ok: true }> {
  return apiFetch(`/clients/${id}`, { method: 'DELETE' });
}

export function closeClient(id: string, closureReason: string): Promise<ClientDetail> {
  return apiFetch(`/clients/${id}/close`, { method: 'POST', body: JSON.stringify({ closureReason }) });
}

export function reactivateClient(id: string): Promise<ClientDetail> {
  return apiFetch(`/clients/${id}/reactivate`, { method: 'POST' });
}

export function updateClientProfile(id: string, data: ProfileUpdateInput): Promise<ClientProfile> {
  return apiFetch(`/clients/${id}/profile`, { method: 'PATCH', body: JSON.stringify(data) });
}

export function addClientDisability(id: string, disabilityTypeId: string): Promise<{ ok: true }> {
  return apiFetch(`/clients/${id}/disabilities`, {
    method: 'POST',
    body: JSON.stringify({ disabilityTypeId }),
  });
}

export function removeClientDisability(id: string, disabilityTypeId: string): Promise<void> {
  return apiFetch(`/clients/${id}/disabilities/${disabilityTypeId}`, { method: 'DELETE' });
}

// 일괄 등록 — 엑셀 파싱 결과를 행 단위로 전송
export type BulkRowAction = 'create' | 'skip' | 'updateExisting';

export interface BulkClientRow {
  name: string;
  // "현재 데이터 포함" 다운로드의 고유번호 열에서 온 식별자. 있으면 서버가 이 이용자로 우선 매칭.
  clientId?: string;
  clientNumber?: string;
  gender?: 'male' | 'female' | 'other' | null;
  birthDate?: string | null; // YYYY-MM-DD
  phone?: string | null;
  address?: string | null;
  adminDistrictName?: string | null;
  incomeBracketName?: string | null;
  disabilityTypeNames?: string[];
  note?: string | null;
  // 기관 커스텀 필드 값(key→값). 서버에서 정의와 대조해 정규화·저장.
  extraValues?: Record<string, string | number | null> | null;
  // 미리보기 결과로 결정된 행 단위 액션. 미지정 시 서버에서 'create'로 처리.
  action?: BulkRowAction;
  existingClientId?: string;
}

export interface BulkPreviewDbMatch {
  // 'id': 고유번호 열로 정확히 식별 / 'exact': 이름·생년월일·연락처 일치 / 'similar': 일부만 일치
  kind: 'id' | 'exact' | 'similar';
  reason: string;
  clientId: string;
  clientNumber: string;
  name: string;
  status: string;
  birthDate: string | null;
  phone: string | null;
}

export interface BulkPreviewRow {
  index: number;
  rowNo: number;
  name: string;
  birthDate: string | null;
  phone: string | null;
  intraDuplicateGroupId?: number;
  dbMatch?: BulkPreviewDbMatch;
}

export interface BulkPreviewResult {
  totalRows: number;
  newCount: number;
  intraGroupCount: number;
  dbMatchCount: number;
  rows: BulkPreviewRow[];
  intraGroups: Array<{ groupId: number; rowIndexes: number[] }>;
}

export interface BulkCreateResult {
  successCount: number;
  failedCount: number;
  skippedCount: number;
  success: Array<{ row: number; id: string; clientNumber: string; name: string; action: 'create' | 'updateExisting' }>;
  failed: Array<{ row: number; name: string; reason: string }>;
}

// 일괄 등록 미리보기 — 엑셀 내부 중복 + 기존 DB 중복 후보 탐지.
// action/existingClientId는 보내지 않아도 됨 (서버에서 무시).
export function previewBulkClients(rows: BulkClientRow[]): Promise<BulkPreviewResult> {
  return apiFetch('/clients/bulk/preview', { method: 'POST', body: JSON.stringify({ rows }) });
}

export function bulkCreateClients(rows: BulkClientRow[]): Promise<BulkCreateResult> {
  return apiFetch('/clients/bulk', { method: 'POST', body: JSON.stringify({ rows }) });
}
