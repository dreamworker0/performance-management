import { apiFetch } from './client';
import type { PerformanceRecord, Enrollment, AttendanceMatrix, RecordType } from '../../types/performance';

// ── Performance Records ──────────────────────────────────────────

export interface ListRecordsParams {
  categoryId?: string;
  recordType?: RecordType;
  from?: string;
  to?: string;
}

export function getPerformanceRecords(params: ListRecordsParams = {}): Promise<PerformanceRecord[]> {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => { if (v) q.set(k, v); });
  const qs = q.toString();
  return apiFetch(`/performance-records${qs ? `?${qs}` : ''}`);
}

export type CreatePerformanceRecordInput = {
  recordType: RecordType;
  categoryId: string;
  date: string;
  session?: number;
  note?: string | null;
} & Record<string, unknown>;

export function createPerformanceRecord(data: CreatePerformanceRecordInput): Promise<PerformanceRecord> {
  return apiFetch('/performance-records', { method: 'POST', body: JSON.stringify(data) });
}

export interface BulkAttendanceInput {
  recordType: 'ATTENDANCE' | 'STAFF';
  categoryId: string;
  date: string;
  session?: number;
  entries: Array<{ clientId?: string; participantUserId?: string; isPaid?: boolean | null }>;
}

export function createBulkRecords(data: BulkAttendanceInput): Promise<{ added: number; requested: number; skipped: number }> {
  return apiFetch('/performance-records/bulk', { method: 'POST', body: JSON.stringify(data) });
}

// ── 대량 집계(AGGREGATE) 일괄 등록 ───────────────────────────────
// 행마다 (사업, 날짜, 회차, 4칸, 메모)가 다를 수 있다. 1행이라도 검증 실패면 전체 거부.
export interface BulkAggregateRow {
  categoryId: string;
  date: string; // YYYY-MM-DD
  session?: number;
  freeMaleCount: number;
  freeFemaleCount: number;
  paidMaleCount: number;
  paidFemaleCount: number;
  note?: string | null;
}

export interface BulkAggregateResult {
  added: number;
  requested: number;
}

export function createBulkAggregate(rows: BulkAggregateRow[]): Promise<BulkAggregateResult> {
  return apiFetch('/performance-records/bulk-aggregate', {
    method: 'POST',
    body: JSON.stringify({ rows }),
  });
}

export function deletePerformanceRecord(id: string): Promise<void> {
  return apiFetch(`/performance-records/${id}`, { method: 'DELETE' });
}

// ── Enrollments ──────────────────────────────────────────────────

export function getEnrollments(categoryId: string): Promise<Enrollment[]> {
  return apiFetch(`/enrollments?categoryId=${categoryId}`);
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
