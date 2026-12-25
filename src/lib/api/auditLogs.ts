/**
 * 감사 로그 조회 (기관 관리자 전용).
 *
 * 기록은 서버가 남긴다(api/src/services/auditLogService.ts). 여기서는 읽기만 한다 —
 * append-only 라 수정·삭제 함수를 두지 않는다.
 */
import { apiFetch } from './client';

export type AuditActionKey =
  | 'PERFORMANCE_BULK_DELETE'
  | 'PERFORMANCE_EXPORT'
  | 'CLIENT_PII_EXPORT'
  | 'CLIENT_BULK_CREATE'
  | 'CLIENT_MERGE'
  | 'CLIENT_DELETE'
  | 'PARTNER_MERGE'
  | 'USER_ROLE_CHANGE'
  | 'ORGANIZATION_DECISION'
  | 'ORGANIZATION_PURGE'
  | 'CLIENT_DETAIL_VIEW'
  | 'NOTICE_DELETE';

/** 화면에 쓰는 행위 이름. 서버 enum과 1:1이다. */
export const AUDIT_ACTION_LABEL: Record<AuditActionKey, string> = {
  PERFORMANCE_EXPORT: '실적 내보내기',
  PERFORMANCE_BULK_DELETE: '실적 일괄 삭제',
  CLIENT_PII_EXPORT: '이용자 개인정보 내보내기',
  CLIENT_BULK_CREATE: '이용자 일괄 등록',
  CLIENT_MERGE: '이용자 병합',
  CLIENT_DELETE: '이용자 영구 삭제',
  PARTNER_MERGE: '단체 병합',
  USER_ROLE_CHANGE: '권한 변경',
  ORGANIZATION_DECISION: '기관 승인·거절',
  ORGANIZATION_PURGE: '기관 영구 삭제(파기)',
  CLIENT_DETAIL_VIEW: '이용자 상세 열람',
  NOTICE_DELETE: '공지 삭제',
};

export interface AuditLogRow {
  id: string;
  action: AuditActionKey;
  actorUid: string;
  actorName: string | null;
  actorEmail: string | null;
  targetType: string | null;
  targetId: string | null;
  targetCount: number | null;
  /** 행위별 부가 정보. 실적 내보내기는 여기에 reason이 들어 있다. */
  metadata: Record<string, unknown> | null;
  /** 접속 IP. 2026-10-05 이전 기록은 null. */
  ipAddress: string | null;
  createdAt: string;
}

export interface AuditLogListResult {
  total: number;
  rows: AuditLogRow[];
}

export interface AuditLogQuery {
  action?: AuditActionKey | '';
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export function getAuditLogs(query: AuditLogQuery = {}): Promise<AuditLogListResult> {
  const q = new URLSearchParams();
  Object.entries(query).forEach(([k, v]) => {
    if (v !== undefined && v !== '' && v !== null) q.set(k, String(v));
  });
  const qs = q.toString();
  return apiFetch(`/audit-logs${qs ? `?${qs}` : ''}`);
}

// ── 실적 변경 이력 ────────────────────────────────────────────────
// 실적 입력·수정·삭제 기록. 고위험 행위(위)와 테이블·목록이 따로다 —
// 화면에서는 감사 로그 페이지의 별도 탭으로 보여준다.

export type PerformanceChangeAction = 'CREATE' | 'UPDATE' | 'DELETE';

export const PERFORMANCE_CHANGE_LABEL: Record<PerformanceChangeAction, string> = {
  CREATE: '입력',
  UPDATE: '수정',
  DELETE: '삭제',
};

/** 어느 경로로 바뀌었나. 서버 source 값과 1:1이다. */
export const PERFORMANCE_CHANGE_SOURCE_LABEL: Record<string, string> = {
  single: '단건',
  'bulk-attendance': '출석부 일괄',
  'bulk-aggregate': '집계 일괄',
  'bulk-individual': '개별 일괄',
  'bulk-partner': '단체 일괄',
  'bulk-update': '일괄 수정',
  'bulk-delete': '일괄 삭제',
  'category-delete': '사업 삭제',
  'category-move': '사업 분류 이동',
};

export interface PerformanceChangeRow {
  id: string;
  action: PerformanceChangeAction;
  source: string;
  actorUid: string;
  actorName: string | null;
  actorEmail: string | null;
  recordId: string | null;
  recordCount: number;
  recordType: string | null;
  /** YYYY-MM-DD — 실적 날짜(기록 시각이 아니다) */
  recordDate: string | null;
  /** 원본이 지워졌으면 null. 사업 삭제 이력은 기록 당시 이름이다. */
  categoryName: string | null;
  /** 이용자·단체·직원 이름. 원본이 지워졌으면 null */
  targetName: string | null;
  hasTarget: boolean;
  /** 단건: { 필드: { from, to } }, 일괄 수정: { 필드: { to } }, 메모: { changed: true } */
  changes: Record<string, { from?: unknown; to?: unknown; changed?: boolean }> | null;
  /** 접속 IP. 기록이 시작되기 전 행은 null. */
  ipAddress: string | null;
  createdAt: string;
}

export interface PerformanceChangeListResult {
  total: number;
  rows: PerformanceChangeRow[];
}

export interface PerformanceChangeQuery {
  action?: PerformanceChangeAction | '';
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export function getPerformanceChanges(query: PerformanceChangeQuery = {}): Promise<PerformanceChangeListResult> {
  const q = new URLSearchParams();
  Object.entries(query).forEach(([k, v]) => {
    if (v !== undefined && v !== '' && v !== null) q.set(k, String(v));
  });
  const qs = q.toString();
  return apiFetch(`/audit-logs/performance-changes${qs ? `?${qs}` : ''}`);
}
