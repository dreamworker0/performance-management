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
  | 'USER_ROLE_CHANGE'
  | 'ORGANIZATION_DECISION';

/** 화면에 쓰는 행위 이름. 서버 enum과 1:1이다. */
export const AUDIT_ACTION_LABEL: Record<AuditActionKey, string> = {
  PERFORMANCE_EXPORT: '실적 내보내기',
  PERFORMANCE_BULK_DELETE: '실적 일괄 삭제',
  CLIENT_PII_EXPORT: '이용자 개인정보 내보내기',
  CLIENT_BULK_CREATE: '이용자 일괄 등록',
  CLIENT_MERGE: '이용자 병합',
  CLIENT_DELETE: '이용자 영구 삭제',
  USER_ROLE_CHANGE: '권한 변경',
  ORGANIZATION_DECISION: '기관 승인·거절',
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
