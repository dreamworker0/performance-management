import { apiFetch } from './client';
import type { PerformanceRecord, Enrollment, AttendanceMatrix, RecordType, StaffEduValues } from '../../types/performance';

// ── Performance Records ──────────────────────────────────────────

export interface ListRecordsParams {
  categoryId?: string;
  /** 이 이용자의 실적만. 통계의 "이용자별 서비스 현황"에서 내보낼 때 쓴다. */
  clientId?: string;
  recordType?: RecordType;
  from?: string;
  to?: string;
}

/**
 * 내보내기용 조회 — 사유를 함께 보낸다.
 *
 * 목록(GET)과 데이터는 같지만 서버가 **사유를 받고 감사 로그를 남긴다**. 실적 엑셀에는
 * 이용자 이름·이용자번호가 줄줄이 들어가므로, 무엇 때문에 내려받았는지가 남아야 한다.
 */
export function exportPerformanceRecords(
  params: ListRecordsParams & {
    from: string;
    to: string;
    reason: string;
    /** 통계에서 체크한 분류(부서·사업) — 서버가 하위 세부사업으로 펼친다. */
    categoryIds?: string[];
  },
): Promise<PerformanceRecord[]> {
  return apiFetch('/performance-records/export', {
    method: 'POST',
    body: JSON.stringify(params),
    schema: PerformanceRecordsResponseSchema,
  });
}

/**
 * 목록 조회 조건. `search`는 **서버가** 이름·사업명·메모에서 찾는다.
 *
 * 목록은 1000건에서 잘리므로, 받아 온 배열 안에서 화면이 검색하면 그 상한 밖에 있는
 * 실적은 아예 걸리지 않는다 — 9월 한 달이 1000건을 넘자 같은 사람 실적 2건 중 1건만
 * 나오는 일이 실제로 있었다.
 */
/**
 * mine: '1'이면 요청한 사람이 입력한 실적만("내 실적" 화면).
 * paid: 'unset'이면 유료/무료를 고르지 않은 개별·출석·단체 실적만.
 */
export type ListRecordsQuery = ListRecordsParams & { search?: string; mine?: '1'; paid?: 'unset'; limit?: string };

export function getPerformanceRecords(params: ListRecordsQuery = {}): Promise<PerformanceRecord[]> {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => { if (v) q.set(k, v); });
  const qs = q.toString();
  return apiFetch(`/performance-records${qs ? `?${qs}` : ''}`, { schema: PerformanceRecordsResponseSchema });
}

/** 유형별 건수. 목록과 같은 조건으로 세지만 1000건 상한이 없다 — 유형 탭 뱃지가 쓴다. */
export interface RecordCounts {
  total: number;
  byType: Record<RecordType, number>;
}

export function getPerformanceRecordCounts(
  params: Omit<ListRecordsQuery, 'recordType'> = {},
): Promise<RecordCounts> {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => { if (v) q.set(k, v); });
  const qs = q.toString();
  return apiFetch(`/performance-records/counts${qs ? `?${qs}` : ''}`);
}

import { useOfflineQueueStore, type PerformanceDraft } from '../../store/useOfflineQueueStore';
import toast from 'react-hot-toast';
import { PerformanceRecordsResponseSchema, EnrollmentsResponseSchema } from '../../schemas/api';

export type CreatePerformanceRecordInput = {
  recordType: RecordType;
  categoryId: string;
  categoryName?: string;
  clientName?: string;
  partnerName?: string;
  participantName?: string;
  date: string;
  session?: number;
  note?: string | null;
} & Record<string, unknown>;

export function createPerformanceRecord(data: CreatePerformanceRecordInput): Promise<PerformanceRecord> {
  // 오프라인 모드일 경우 API 호출을 가로채고 Zustand 글로벌 임시 큐에 우회 저장
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const categoryName = data.categoryName || '지정 사업';
    // 아래 분기가 else까지 모두 대입하므로 초기값을 두면 읽히지 않는 값이 된다.
    let draftName: string;
    
    if (data.recordType === 'INDIVIDUAL' || data.recordType === 'ATTENDANCE') {
      draftName = data.clientName ? `${data.clientName} (이용자)` : '이용자 실적';
    } else if (data.recordType === 'PARTNER') {
      draftName = data.partnerName ? `${data.partnerName} (단체)` : '단체 실적';
    } else if (data.recordType === 'STAFF') {
      draftName = data.participantName ? `${data.participantName} (직원)` : '직원 실적';
    } else {
      draftName = '집계형 실적';
    }

    useOfflineQueueStore.getState().addToQueue({
      categoryId: data.categoryId,
      categoryName: `${categoryName} - ${draftName}`,
      date: data.date,
      session: data.session ?? 1,
      recordType: data.recordType,
      clientId: data.clientId as string | undefined,
      clientName: data.clientName as string | undefined,
      participantUserId: data.participantUserId as string | undefined,
      participantName: data.participantName as string | undefined,
      partnerId: data.partnerId as string | undefined,
      partnerName: data.partnerName as string | undefined,
      headCount: data.headCount as number | undefined,
      freeMaleCount: data.freeMaleCount as number | undefined,
      freeFemaleCount: data.freeFemaleCount as number | undefined,
      paidMaleCount: data.paidMaleCount as number | undefined,
      paidFemaleCount: data.paidFemaleCount as number | undefined,
      freeUnknownCount: data.freeUnknownCount as number | undefined,
      paidUnknownCount: data.paidUnknownCount as number | undefined,
      extraValues: data.extraValues as Record<string, string | number> | undefined,
      isPaid: data.isPaid as boolean | null | undefined,
      note: data.note as string | null | undefined,
    });

    toast.success('오프라인 상태입니다. 작성한 실적이 임시 보관함에 저장되었습니다.', {
      id: 'offline-record-saved-' + Date.now(),
      duration: 4000,
    });

    // UI 모달/양식이 성공적으로 완료되었다고 인지하고 입력 필드를 안전히 비울 수 있도록 성공 Mock 객체 반환
    return Promise.resolve({
      id: `offline_mock_${Date.now()}`,
      organizationId: 'offline',
      categoryId: data.categoryId,
      date: new Date(data.date),
      session: data.session ?? 1,
      recordType: data.recordType,
      createdById: 'offline',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as unknown as PerformanceRecord);
  }

  return apiFetch('/performance-records', { method: 'POST', body: JSON.stringify(data) });
}

export interface BulkAttendanceInput {
  recordType: 'ATTENDANCE' | 'STAFF';
  categoryId: string;
  /** 오프라인 임시 보관 표시용 — 서버 전송 시 Zod가 무시한다 */
  categoryName?: string;
  date: string;
  session?: number;
  entries: Array<{
    clientId?: string;
    participantUserId?: string;
    isPaid?: boolean | null;
    /** 활동 */
    note?: string | null;
    /** 직원교육 시간·구분(STAFF). 키는 types/performance.ts STAFF_EDU_KEYS */
    extraValues?: StaffEduValues;
    /** 오프라인 임시 보관 표시용 */
    clientName?: string;
    participantName?: string;
  }>;
}

export interface BulkRecordsResult {
  added: number;
  requested: number;
  skipped: number;
  /** 같은 회차에 이미 실적이 있어 빠진 이용자와 비어 있는 다음 회차(출석만). 없으면 오지 않는다. */
  duplicates?: Array<{ clientId: string; nextSession: number }>;
}

export function createBulkRecords(data: BulkAttendanceInput): Promise<BulkRecordsResult> {
  // 오프라인이면 일괄 건을 단건 드래프트 N개로 분해해 임시 큐에 보관한다.
  // 재동기화는 useOfflineQueue.syncAll()이 단건 API로 순차 전송하며, 이미 서버에 있는
  // 출석은 유니크 제약 위반(409)으로 자동 스킵 소거되므로 중복 걱정 없이 재전송 가능하다.
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const { addToQueue } = useOfflineQueueStore.getState();
    const categoryName = data.categoryName || '지정 사업';
    data.entries.forEach((e) => {
      const draftName =
        data.recordType === 'ATTENDANCE'
          ? e.clientName ? `${e.clientName} (이용자)` : '이용자 실적'
          : e.participantName ? `${e.participantName} (직원)` : '직원 실적';
      addToQueue({
        categoryId: data.categoryId,
        categoryName: `${categoryName} - ${draftName}`,
        date: data.date,
        session: data.session ?? 1,
        recordType: data.recordType,
        clientId: e.clientId,
        clientName: e.clientName,
        participantUserId: e.participantUserId,
        participantName: e.participantName,
        isPaid: e.isPaid,
        note: e.note,
        // 직원교육 시간·구분 — 빠뜨리면 저장된 것처럼 보이고 값만 사라진다
        extraValues: e.extraValues as PerformanceDraft['extraValues'],
      });
    });

    toast.success(`오프라인 상태입니다. ${data.entries.length}건이 임시 보관함에 저장되었습니다.`, {
      id: 'offline-bulk-saved-' + Date.now(),
      duration: 4000,
    });

    return Promise.resolve({ added: data.entries.length, requested: data.entries.length, skipped: 0 });
  }

  return apiFetch('/performance-records/bulk', { method: 'POST', body: JSON.stringify(data) });
}

// ── 대량 집계(AGGREGATE) 일괄 등록 ───────────────────────────────
// 행마다 (사업, 날짜, 회차, 인원, 메모)가 다를 수 있다. 1행이라도 검증 실패면 전체 거부.
export interface BulkAggregateRow {
  categoryId: string;
  date: string; // YYYY-MM-DD
  session?: number;
  freeMaleCount: number;
  freeFemaleCount: number;
  paidMaleCount: number;
  paidFemaleCount: number;
  /** 성별 미상 — 안 보내면 서버가 0으로 저장한다. */
  freeUnknownCount?: number;
  paidUnknownCount?: number;
  note?: string | null;
}

/** 중복이라 등록하지 않은 행 — 어떤 실적이 왜 빠졌는지 화면에 그대로 보여준다. */
export interface BulkSkippedRow {
  index: number;
  rowNo: number;
  /** "홍길동 · 연중노노케어 · 2026-08-01 1회차" */
  label: string;
  reason: string;
}

export interface BulkAggregateResult {
  added: number;
  requested: number;
  /** 예전 응답에는 없던 필드라 옵셔널로 둔다(배포 순서 무관하게 동작). */
  skipped?: BulkSkippedRow[];
}


// ── 일괄 등록 공통: 청크 전송 ────────────────────────────────────
// 서버는 한 요청에 500행까지만 받는다(performanceRecords.ts BULK_ROWS_MAX).
// 예전에는 1,600행을 한 번에 보내다 배열 상한에서 막혔고, 화면에는 원인을 알 수 없는
// "입력값이 올바르지 않습니다."만 떴다. 이용자 일괄 등록과 같은 방식으로 잘라 보낸다.
export const BULK_ROW_CHUNK_SIZE = 400;

// 저장 진행률 콜백 — (보낸 행 수, 전체 행 수).
// 이용자 쪽(clients.ts)이 같은 이름을 내보내고 있어 여기서는 내부 타입으로만 둔다.
type BulkProgress = (done: number, total: number) => void;

function chunkRows<T>(rows: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

/** 서버가 거절한 행 하나. index는 보낸 전체 rows 기준 위치다. */
export interface BulkRowErrorItem {
  index: number;
  message: string;
}

/**
 * 일괄 등록 실패. 서버 400은 거절한 행을 전부 errors 배열에 담아 보내는데,
 * 예전에는 첫 메시지(error)만 토스트로 띄워 오류가 여러 건이어도 한 건씩 고치며 반복 업로드해야 했다.
 */
export class BulkRowError extends Error {
  constructor(message: string, public readonly rowErrors: BulkRowErrorItem[], cause?: unknown) {
    super(message, { cause });
    this.name = 'BulkRowError';
  }
}

// ApiError.body.errors → 전체 기준 위치. 서버의 index는 청크 안 위치라 offset을 더한다.
function rowErrorsOf(err: unknown, offset: number): BulkRowErrorItem[] {
  const list = (err as { body?: { errors?: unknown } } | null)?.body?.errors;
  if (!Array.isArray(list)) return [];
  return list.flatMap((e: { index?: unknown; message?: unknown }) =>
    typeof e?.index === 'number' && typeof e?.message === 'string'
      ? [{ index: offset + e.index, message: e.message }]
      : [],
  );
}

// 청크를 순차 전송하고 결과를 합산한다.
// rowOffset을 함께 보내 서버가 오류·중복 안내의 행 번호를 전체 기준으로 세게 한다.
async function postBulkChunks<T>(
  path: string,
  rows: T[],
  onProgress?: BulkProgress,
): Promise<BulkAggregateResult> {
  const chunks = chunkRows(rows, BULK_ROW_CHUNK_SIZE);
  const skipped: BulkSkippedRow[] = [];
  let added = 0;
  let requested = 0;
  let done = 0;

  for (const chunk of chunks) {
    try {
      const res: BulkAggregateResult = await apiFetch(path, {
        method: 'POST',
        body: JSON.stringify({ rows: chunk, rowOffset: done }),
      });
      added += res.added ?? 0;
      requested += res.requested ?? chunk.length;
      if (res.skipped?.length) skipped.push(...res.skipped);
    } catch (err) {
      // 앞 청크는 이미 저장된 상태다. 몇 건이 들어갔는지 말해주지 않으면
      // 사용자는 전부 다시 올리게 되고, 그만큼 중복으로 걸린다.
      const msg = err instanceof Error ? err.message : '일괄 등록에 실패했습니다.';
      throw new BulkRowError(
        added > 0
          ? `${msg} (앞의 ${added.toLocaleString('ko-KR')}건은 저장됐습니다. 남은 행만 다시 올려주세요.)`
          : msg,
        rowErrorsOf(err, done),
        err,
      );
    }
    done += chunk.length;
    onProgress?.(done, rows.length);
  }

  return { added, requested, skipped };
}

export function createBulkAggregate(
  rows: BulkAggregateRow[],
  onProgress?: BulkProgress,
): Promise<BulkAggregateResult> {
  return postBulkChunks('/performance-records/bulk-aggregate', rows, onProgress);
}

// ── 대량 개별(INDIVIDUAL) 일괄 등록 ──────────────────────────────
// 이용자 식별: clientNumber 우선, 없으면 clientName(+ clientBirthDate 동명이인 식별).
export interface BulkIndividualRow {
  categoryId: string;
  date: string;
  session?: number;
  clientNumber?: string;
  clientName?: string;
  clientBirthDate?: string;
  isPaid?: boolean | null;
  note?: string | null;
}

export function createBulkIndividual(
  rows: BulkIndividualRow[],
  onProgress?: BulkProgress,
): Promise<BulkAggregateResult> {
  return postBulkChunks('/performance-records/bulk-individual', rows, onProgress);
}

/** 동명이인 후보 한 명 — 연락처는 끝 4자리만 온다. */
export interface BulkNameCandidate {
  clientNumber: string;
  name: string;
  birthDate: string | null;
  phoneLast4: string | null;
  district: string | null;
  status: string;
}

export interface BulkNameCandidateResult {
  name: string;
  candidates: BulkNameCandidate[];
}

/** 엑셀 이름마다 이름이 같거나 끝글자(A·B·숫자)만 다른 이용자 후보를 받는다. */
export async function fetchBulkNameCandidates(names: string[]): Promise<BulkNameCandidateResult[]> {
  const res = await apiFetch<{ results: BulkNameCandidateResult[] }>(
    '/performance-records/bulk-individual/name-candidates',
    { method: 'POST', body: JSON.stringify({ names }) },
  );
  return res.results;
}

// ── 대량 단체(PARTNER) 일괄 등록 ─────────────────────────────────
export interface BulkPartnerRow {
  categoryId: string;
  date: string;
  session?: number;
  /** 화면에서 고른 단체. 이름과 달리 유형이 같은 동명 단체와도 헷갈리지 않는다. */
  partnerId?: string;
  /** 엑셀 경로 — 이름으로 찾는다. 같은 이름이 둘 이상이면 서버가 거절한다. */
  partnerName?: string;
  headCount: number;
  isPaid?: boolean | null;
  note?: string | null;
}

export function createBulkPartner(
  rows: BulkPartnerRow[],
  onProgress?: BulkProgress,
): Promise<BulkAggregateResult> {
  return postBulkChunks('/performance-records/bulk-partner', rows, onProgress);
}

export interface BulkDeleteRecordsResult {
  /** 실제로 삭제된 건수 */
  deleted: number;
  /** 요청 건수(중복 id 제거 후) */
  requested: number;
  /** 삭제하지 못한 건과 사유 */
  skipped: Array<{ id: string; reason: string }>;
}

/** 체크한 실적을 한 번에 삭제한다. 권한 밖 건은 서버가 skipped로 돌려준다. */
export function bulkDeletePerformanceRecords(ids: string[]): Promise<BulkDeleteRecordsResult> {
  return apiFetch('/performance-records/bulk-delete', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
}

/** 일괄 수정으로 덮어쓸 값. 담은 항목만 바뀐다(null은 "비움"). */
export interface BulkUpdatePatch {
  /** YYYY-MM-DD */
  date?: string;
  session?: number;
  isPaid?: boolean | null;
  note?: string | null;
}

export interface BulkUpdateRecordsResult {
  /** 실제로 값이 바뀐 건수 */
  updated: number;
  /** 요청 건수(중복 id 제거 후) */
  requested: number;
  /** 바꾸지 못한 건과 사유 */
  skipped: Array<{ id: string; reason: string }>;
}

/**
 * 체크한 실적의 날짜·회차·유료무료·메모를 한 번에 고친다.
 * 권한 밖·중복이 되는 건은 서버가 skipped로 돌려준다(전체를 되돌리지 않는다).
 */
export function bulkUpdatePerformanceRecords(
  ids: string[],
  patch: BulkUpdatePatch,
): Promise<BulkUpdateRecordsResult> {
  return apiFetch('/performance-records/bulk-update', {
    method: 'POST',
    body: JSON.stringify({ ids, patch }),
  });
}

/** 실적 수정으로 고칠 수 있는 값. 대상(이용자·단체·직원)과 유형은 바꿀 수 없다. */
export interface UpdatePerformanceRecordInput {
  /** 통째로 바꾼다 — 기존 값과 합쳐서 보낼 것 */
  extraValues?: Record<string, string | number>;
  categoryId?: string;
  date?: string;
  session?: number;
  isPaid?: boolean | null;
  note?: string | null;
  headCount?: number;
  freeMaleCount?: number;
  freeFemaleCount?: number;
  paidMaleCount?: number;
  paidFemaleCount?: number;
  freeUnknownCount?: number;
  paidUnknownCount?: number;
}

export function updatePerformanceRecord(
  id: string,
  data: UpdatePerformanceRecordInput,
): Promise<PerformanceRecord> {
  return apiFetch(`/performance-records/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

export function deletePerformanceRecord(id: string): Promise<void> {
  return apiFetch(`/performance-records/${id}`, { method: 'DELETE' });
}

// ── Enrollments ──────────────────────────────────────────────────

export function getEnrollments(categoryId: string): Promise<Enrollment[]> {
  return apiFetch(`/enrollments?categoryId=${categoryId}`, { schema: EnrollmentsResponseSchema });
}

export function addEnrollments(data: {
  categoryId: string;
  clientIds: string[];
  defaultIsPaid?: boolean | null;
  note?: string | null;
}): Promise<{ added: number; requested: number }> {
  return apiFetch('/enrollments', { method: 'POST', body: JSON.stringify(data) });
}

export function deleteEnrollment(id: string): Promise<void> {
  return apiFetch(`/enrollments/${id}`, { method: 'DELETE' });
}

// ── Attendance Matrix ────────────────────────────────────────────

export function getAttendanceMatrix(categoryId: string, year: number, month: number): Promise<AttendanceMatrix> {
  return apiFetch(`/categories/${categoryId}/attendance-matrix?year=${year}&month=${month}`);
}

// ── Progress (M3) ────────────────────────────────────────────────

export interface ProgressBreakdown {
  uniquePeople: number;
  totalPeople: number;
  sessions: number;
}

export interface ProgressResult {
  categoryId: string;
  year: number;
  total: ProgressBreakdown;
  byType: Record<RecordType, ProgressBreakdown>;
  target: {
    count: number | null;
    uniquePeople: number | null;
    totalPeople: number | null;
  };
}

export function getCategoryProgress(categoryId: string, year: number): Promise<ProgressResult> {
  return apiFetch(`/categories/${categoryId}/progress?year=${year}`);
}
