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
import { ClientsListResponseSchema } from '../../schemas/api';
import type { ClientAgeFilter } from '../../../shared/ageBand';

export interface ListClientsParams {
  status?: 'active' | 'closed';
  search?: string;
  page?: number;
  limit?: number;
  /** 행정동 마스터 ID */
  adminDistrictId?: string;
  /**
   * 연령대. 구간 정본은 shared/ageBand.ts — 서버가 생년월일 범위로 바꿔 건다.
   * 'none'은 "생년월일 없음"이다. 나이 칸이 하나라 같은 파라미터로 보낸다.
   */
  ageBand?: ClientAgeFilter;
  /** 소득구분 마스터 ID */
  incomeBracketId?: string;
  gender?: Gender;
}

export interface PaginatedClientsResult {
  clients: ClientListItem[];
  total: number;
  page: number;
  limit: number;
}

// opts.signal을 주면 이전 요청을 취소할 수 있다 — 자동완성 검색이 쓴다(useClientSearch).
export function getClients(params: ListClientsParams & { page: number; limit: number }, opts?: { signal?: AbortSignal }): Promise<PaginatedClientsResult>;
export function getClients(params?: ListClientsParams, opts?: { signal?: AbortSignal }): Promise<ClientListItem[]>;
export function getClients(params: ListClientsParams = {}, opts: { signal?: AbortSignal } = {}): Promise<ClientListItem[] | PaginatedClientsResult> {
  const q = new URLSearchParams();
  if (params.status) q.set('status', params.status);
  if (params.search) q.set('search', params.search);
  if (params.page !== undefined) q.set('page', String(params.page));
  if (params.limit !== undefined) q.set('limit', String(params.limit));
  if (params.adminDistrictId) q.set('adminDistrictId', params.adminDistrictId);
  if (params.ageBand) q.set('ageBand', params.ageBand);
  if (params.incomeBracketId) q.set('incomeBracketId', params.incomeBracketId);
  if (params.gender) q.set('gender', params.gender);
  const qs = q.toString();
  return apiFetch(`/clients${qs ? `?${qs}` : ''}`, { schema: ClientsListResponseSchema, signal: opts.signal });
}

/** 명단 맞춤용 가벼운 이용자 — 연락처·주소가 없다(서버가 select 하지 않아 복호화도 없다). */
export interface ClientRosterLiteItem {
  id: string;
  name: string;
  clientNumber: string;
  /** 성별·행정동은 기관의 "검색 결과 표시 항목"을 보여주는 데 쓴다. */
  profile: {
    birthDate: string | null;
    gender?: Gender | null;
    adminDistrict?: { name: string } | null;
  } | null;
}

export interface ClientRosterLiteResult {
  clients: ClientRosterLiteItem[];
  total: number;
  /** 서버 상한(5,000명)에서 잘렸는가 — true 면 "찾을 수 없음"을 믿을 수 없다. */
  truncated: boolean;
}

/** 명단 일괄 등록: 붙여넣은 이름·번호를 로컬에서 맞추려고 활성 이용자 전체를 한 번 받는다. */
export function getClientsRosterLite(params: { status?: 'active' | 'closed' } = {}): Promise<ClientRosterLiteResult> {
  const q = new URLSearchParams();
  if (params.status) q.set('status', params.status);
  const qs = q.toString();
  return apiFetch(`/clients/roster-lite${qs ? `?${qs}` : ''}`);
}

export function getClient(id: string): Promise<ClientDetail> {
  return apiFetch(`/clients/${id}`);
}

// 일괄 등록 "현재 데이터 포함" 다운로드용 — 목록 API에 없는 전체 프로필(주소·메모·커스텀 필드)까지 포함.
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
  /** 연락처까지 같은가 — 같은 사람일 가능성이 훨씬 높다는 신호. */
  phoneMatches: boolean;
}

// 같은 기관 안에 **이름 + 생년월일**이 같은 이용자가 있는지 확인한다.
// 생년월일이 없으면 판정하지 않는다(빈 배열) — 이름만으로는 동명이인 위험이 너무 크다.
// 연락처는 필수가 아니다. 있으면 phoneMatches 로 "더 확실한 중복"임을 알려 줄 뿐이다.
// (2026-09-06 이전에는 연락처까지 있어야만 걸려서, 연락처 없는 이용자가 그대로 중복 등록됐다.)
export function checkDuplicateClient(input: {
  name: string;
  birthDate?: string | null;
  phone?: string | null;
}): Promise<{ duplicates: DuplicateClientMatch[]; duplicate: DuplicateClientMatch | null }> {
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

// 일괄 종결·삭제 — 서버가 건별로 처리하고 성공·실패를 나눠 돌려준다.
// (이미 종결·실적 보유·팀 스코프 밖 등 막히는 사유가 이용자마다 다르다)
export interface BulkActionResult {
  ok: string[];
  failed: { id: string; error: string }[];
}

export function bulkCloseClients(ids: string[], closureReason: string): Promise<BulkActionResult> {
  return apiFetch('/clients/bulk-close', {
    method: 'POST',
    body: JSON.stringify({ ids, closureReason }),
  });
}

export function bulkDeleteClients(ids: string[]): Promise<BulkActionResult> {
  return apiFetch('/clients/bulk-delete', { method: 'POST', body: JSON.stringify({ ids }) });
}

export function updateClientProfile(id: string, data: ProfileUpdateInput): Promise<ClientProfile> {
  return apiFetch(`/clients/${id}/profile`, { method: 'PATCH', body: JSON.stringify(data) });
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

// 미리보기 한 번에 보내는 최대 행 수. 서버 스키마 상한(500)·요청 크기(1MB)를
// 넘지 않도록 400으로 잡고, 큰 파일은 화면에서 자동으로 이 크기씩 잘라 순차 전송한다.
// 미리보기는 조회 한 번 + 메모리 대조라 행 수가 늘어도 시간이 거의 늘지 않는다.
export const BULK_CHUNK_SIZE = 400;

// 실제 등록은 행마다 INSERT(+주소가 있으면 행정동 조회)를 하므로 시간이 행 수에 비례한다.
// 미리보기와 같은 400행으로 보내면 200행 안팎에서 Hosting→Cloud Run 게이트웨이
// 타임아웃(60초)을 넘겨, 서버는 등록을 마쳤는데 화면은 결과를 못 받는 상태가 됐다.
// (그 상태에서 사용자가 다시 올리면 같은 사람이 두 번 등록된다.)
// 한 요청이 넉넉히 끝나는 크기로 잘라 보내고, 진행 상황을 화면에 보여준다.
export const BULK_CREATE_CHUNK_SIZE = 50;

// 큰 파일을 화면에서 자동 분할하므로, 사용자가 파일 크기를 신경 쓸 필요가 없다.
export type BulkProgress = (done: number, total: number) => void;

function chunkArray<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

// ── 엑셀 내부 중복 판정 (서버 api/src/lib/clientMatch.ts와 동일 규칙) ──
// 분할 전송 시 청크 경계를 넘는 중복은 서버 청크 단위로는 못 잡으므로,
// 엑셀 내부 중복 그룹은 전체 행을 기준으로 프론트에서 다시 계산한다.
// DB 중복(dbMatch)은 각 청크가 기관 전체 이용자와 대조되므로 청크 단위로도 정확하다.
function normalizePhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  return digits || null;
}

/**
 * 이름 비교용 키 — 화면에 같게 보이는 이름은 같은 키가 되게 한다.
 * 서버 `api/src/lib/clientMatch.ts`의 `nameKey`와 **같은 규칙이어야 한다**.
 *
 * 한글은 조합형(NFD)과 완성형(NFC)이 눈으로 구분되지 않고, 엑셀에서 들어온 이름에는
 * 사이 공백이나 제로폭 문자가 섞인다. 그대로 비교하면 같은 사람이 두 행으로 남아
 * 새 이용자로 들어간다.
 */
function nameKey(name: string): string {
  return name.normalize('NFC').replace(/[\s\u200B-\u200D\uFEFF]/g, '');
}

function exactMatchKey(name: string, birthDate: string | null, phone: string | null | undefined): string {
  return `${nameKey(name)}|${birthDate ?? ''}|${normalizePhone(phone) ?? ''}`;
}

// 이름 외 매칭 근거(생년월일 또는 전화)가 하나라도 있어야 중복 후보로 본다(동명이인 오판 방지).
function hasMatchableContent(birthDate: string | null, phone: string | null | undefined): boolean {
  return birthDate !== null || normalizePhone(phone) !== null;
}

function computeIntraDuplicateGroups(rows: BulkClientRow[]): {
  groupIdByIndex: Map<number, number>;
  intraGroups: Array<{ groupId: number; rowIndexes: number[] }>;
} {
  // Pass 1: 매칭 가능한 키의 등장 횟수 카운트
  const keyCount = new Map<string, number>();
  for (const row of rows) {
    const bd = row.birthDate ?? null;
    const ph = row.phone ?? null;
    if (!hasMatchableContent(bd, ph)) continue;
    const key = exactMatchKey(row.name, bd, ph);
    keyCount.set(key, (keyCount.get(key) ?? 0) + 1);
  }
  // Pass 2: 2회 이상 등장한 키에 그룹 ID 부여
  const keyToGroup = new Map<string, number>();
  let nextGroup = 1;
  for (const [key, cnt] of keyCount) {
    if (cnt >= 2) keyToGroup.set(key, nextGroup++);
  }
  // Pass 3: 행 → 그룹 매핑
  const groupIdByIndex = new Map<number, number>();
  const groupRowIndexes = new Map<number, number[]>();
  rows.forEach((row, idx) => {
    const bd = row.birthDate ?? null;
    const ph = row.phone ?? null;
    if (!hasMatchableContent(bd, ph)) return;
    const gid = keyToGroup.get(exactMatchKey(row.name, bd, ph));
    if (gid === undefined) return;
    groupIdByIndex.set(idx, gid);
    (groupRowIndexes.get(gid) ?? groupRowIndexes.set(gid, []).get(gid)!).push(idx);
  });
  const intraGroups = Array.from(groupRowIndexes.entries()).map(([groupId, rowIndexes]) => ({
    groupId,
    rowIndexes,
  }));
  return { groupIdByIndex, intraGroups };
}

// 서버 400(Zod)은 어느 필드가 왜 틀렸는지 details에 담아 보낸다. 그대로 버리면 화면에는
// "입력값이 올바르지 않습니다."만 남아 무엇을 고쳐야 하는지 알 수 없으므로 메시지에 붙인다.
function withValidationDetail(err: unknown): unknown {
  const e = err as {
    status?: number;
    message?: string;
    body?: { details?: Record<string, string[] | undefined> };
  } | null;
  const details = e?.status === 400 ? e.body?.details : undefined;
  if (!details) return err;
  const parts = Object.entries(details).flatMap(([field, msgs]) =>
    (msgs ?? []).map((m) => `${field}: ${m}`),
  );
  if (parts.length === 0) return err;
  return new Error(`${e?.message ?? '요청에 실패했습니다.'} (${parts.slice(0, 3).join(', ')})`);
}

// 서버 엔드포인트 원자 호출 (한 청크). 스키마 상한 이하 크기로만 부른다.
async function previewBulkClientsChunk(rows: BulkClientRow[]): Promise<BulkPreviewResult> {
  try {
    return await apiFetch('/clients/bulk/preview', { method: 'POST', body: JSON.stringify({ rows }) });
  } catch (err) {
    throw withValidationDetail(err);
  }
}

async function bulkCreateClientsChunk(rows: BulkClientRow[]): Promise<BulkCreateResult> {
  try {
    return await apiFetch('/clients/bulk', { method: 'POST', body: JSON.stringify({ rows }) });
  } catch (err) {
    throw withValidationDetail(err);
  }
}

// 일괄 등록 미리보기 — 엑셀 내부 중복 + 기존 DB 중복 후보 탐지.
// 큰 파일은 BULK_CHUNK_SIZE씩 잘라 순차 미리보기한 뒤 전역 인덱스로 병합한다.
// action/existingClientId는 보내지 않아도 됨 (서버에서 무시).
export async function previewBulkClients(
  rows: BulkClientRow[],
  onProgress?: BulkProgress,
): Promise<BulkPreviewResult> {
  const chunks = chunkArray(rows, BULK_CHUNK_SIZE);
  const mergedRows: BulkPreviewRow[] = [];
  let done = 0;

  for (let c = 0; c < chunks.length; c++) {
    const start = c * BULK_CHUNK_SIZE;
    const chunk = chunks[c]!;
    const res = await previewBulkClientsChunk(chunk);
    // 서버가 준 dbMatch는 유지하되 청크 로컬 인덱스를 전역 인덱스로 재매핑한다.
    // intraDuplicateGroupId(청크 내부 한정)는 버리고 아래에서 전체 기준으로 다시 계산.
    for (const r of res.rows) {
      const globalIndex = start + r.index;
      mergedRows.push({
        index: globalIndex,
        rowNo: globalIndex + 1,
        name: r.name,
        birthDate: r.birthDate,
        phone: r.phone,
        ...(r.dbMatch ? { dbMatch: r.dbMatch } : {}),
      });
    }
    done += chunk.length;
    onProgress?.(done, rows.length);
  }

  // 엑셀 내부 중복은 청크 경계를 넘어도 정확하도록 전체 행 기준으로 계산.
  const { groupIdByIndex, intraGroups } = computeIntraDuplicateGroups(rows);
  const rowsWithGroups: BulkPreviewRow[] = mergedRows.map((r) => {
    const gid = groupIdByIndex.get(r.index);
    return gid === undefined ? r : { ...r, intraDuplicateGroupId: gid };
  });

  return {
    totalRows: rows.length,
    newCount: rowsWithGroups.filter((p) => !p.dbMatch && p.intraDuplicateGroupId === undefined).length,
    intraGroupCount: intraGroups.length,
    dbMatchCount: rowsWithGroups.filter((p) => p.dbMatch).length,
    rows: rowsWithGroups,
    intraGroups,
  };
}

// 일괄 등록 확정 — BULK_CREATE_CHUNK_SIZE씩 순차 전송하고 결과를 합산한다.
// 행 번호는 청크 오프셋을 더해 전역(1-based)으로 맞춘다.
export async function bulkCreateClients(
  rows: BulkClientRow[],
  onProgress?: BulkProgress,
): Promise<BulkCreateResult> {
  const chunks = chunkArray(rows, BULK_CREATE_CHUNK_SIZE);
  const acc: BulkCreateResult = {
    successCount: 0,
    failedCount: 0,
    skippedCount: 0,
    success: [],
    failed: [],
  };
  let done = 0;

  for (let c = 0; c < chunks.length; c++) {
    const start = c * BULK_CREATE_CHUNK_SIZE;
    const chunk = chunks[c]!;
    const res = await bulkCreateClientsChunk(chunk);
    acc.successCount += res.successCount;
    acc.failedCount += res.failedCount;
    acc.skippedCount += res.skippedCount;
    for (const s of res.success) acc.success.push({ ...s, row: start + s.row });
    for (const f of res.failed) acc.failed.push({ ...f, row: start + f.row });
    done += chunk.length;
    onProgress?.(done, rows.length);
  }

  return acc;
}

// ── 중복 이용자 정리 ─────────────────────────────────────────────
// 이름+생년월일이 같은 묶음을 찾아 합친다. 되돌리기 어려운 작업이라
// 미리보기(previewClientMerge)를 먼저 보여주고 확인을 받은 뒤에 실행한다.

export interface DuplicateGroupClient {
  id: string;
  clientNumber: string;
  name: string;
  status: string;
  phone: string | null;
  createdAt: string;
  performanceRecordCount: number;
  counselingRecordCount: number;
}

export interface DuplicateGroup {
  name: string;
  birthDate: string;
  clients: DuplicateGroupClient[];
}

export interface MergePlan {
  keepId: string;
  mergeIds: string[];
  performanceRecordsMoved: number;
  /** 남길 쪽에 같은 사업·날짜·회차가 이미 있어 지우는 실적 수. */
  performanceRecordsDropped: number;
  collisions: { categoryId: string; date: string; session: number }[];
  counselingRecordsMoved: number;
  enrollmentsMoved: number;
  enrollmentsDropped: number;
  statusChangesMoved: number;
  profileFieldsFilled: string[];
}

export function getDuplicateClientGroups(): Promise<{ groups: DuplicateGroup[] }> {
  return apiFetch('/clients/duplicates');
}

/** 병합하면 무엇이 어떻게 되는지 미리 본다. 아무것도 바꾸지 않는다. */
export function previewClientMerge(input: { keepId: string; mergeIds: string[] }): Promise<MergePlan> {
  return apiFetch('/clients/merge/preview', { method: 'POST', body: JSON.stringify(input) });
}

/** 실제 병합. 되돌릴 수 없다. */
export function mergeClients(input: { keepId: string; mergeIds: string[] }): Promise<MergePlan> {
  return apiFetch('/clients/merge', { method: 'POST', body: JSON.stringify(input) });
}
