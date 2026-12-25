import { apiFetch } from './client';
import type { ClientExtraFieldDef } from '../../types/client';
import type { ClientSearchField } from '../clientSearchFields';
import { MyOrganizationSchema } from '../../schemas/api';

export type ClientNumberPolicy = 'AUTO' | 'MANUAL' | 'HYBRID' | 'HIDDEN';

export const CLIENT_NUMBER_POLICY_LABEL: Record<ClientNumberPolicy, string> = {
  AUTO: '자동 생성',
  MANUAL: '수동 입력',
  HYBRID: '수동 우선 (빈 값은 자동)',
  HIDDEN: '사용 안 함',
};

export type OrgStatus = 'pending' | 'approved' | 'rejected' | 'deleted';

// 기관 정본은 PG (2026-07-06 신청·승인 워크플로 이관). 워크플로 필드 포함.
export interface ApiOrganization {
  id: string;
  name: string;
  code: string;
  inviteCode?: string | null;
  address?: string | null;
  phone?: string | null;
  createdAt: string;
  status?: OrgStatus;
  applicantUid?: string | null;
  applicantEmail?: string | null;
  applicantName?: string | null;
  applicantPhone?: string | null;
  message?: string | null;
  adminEmail?: string | null;
  approvalLine?: { title: string }[] | null;
  hideApprovalLine?: boolean | null;
  uniqueNumber?: string | null;
  uniqueNumberImageUrl?: string | null;
  aiVerified?: boolean | null;
  aiVerifyDetail?: Record<string, unknown> | null;
  rejectReason?: string | null;
  approvedAt?: string | null;
  rejectedAt?: string | null;
  deletedAt?: string | null;
  lat?: number | null;
  lng?: number | null;
  clientNumberPolicy?: ClientNumberPolicy;
  clientExtraFieldsDef?: ClientExtraFieldDef[] | null;
  /** 이용자 검색 결과에 함께 보여줄 항목. null/미설정이면 기본 조합. */
  clientSearchFields?: ClientSearchField[] | null;
  /** 관리자가 선언한 활성 회계연도. null/undefined이면 현재 시스템 연도를 사용. */
  activeFiscalYear?: number | null;
  _count?: { users: number };
}

// inviteCode가 아직 없는 과거 행은 code(초기 동기화 시 초대코드 스냅샷)로 폴백.
function withInviteCode(org: ApiOrganization): ApiOrganization {
  return { ...org, inviteCode: org.inviteCode ?? org.code };
}

export async function getOrganizations(): Promise<ApiOrganization[]> {
  const orgs = await apiFetch<ApiOrganization[]>('/organizations');
  return orgs.map(withInviteCode);
}

// 기관별 실제 가입 멤버 수 (슈퍼관리자 전용, PG User가 정본).
export async function getOrgMemberCountMap(): Promise<Record<string, number>> {
  const orgs = await apiFetch<ApiOrganization[]>('/organizations');
  const map: Record<string, number> = {};
  for (const org of orgs) {
    map[org.id] = org._count?.users ?? 0;
  }
  return map;
}

export async function getMyOrganization(): Promise<ApiOrganization> {
  const org = await apiFetch<ApiOrganization>('/organizations/me', { schema: MyOrganizationSchema });
  return withInviteCode(org);
}

// 수동/일괄 기관 등록 (슈퍼관리자) — 승인 상태로 생성되고 초대 코드가 즉시 발급된다.
// code 미지정 시 서버가 자동 생성.
export async function createOrganization(
  data: {
    name: string; code?: string; address?: string; phone?: string;
    uniqueNumber?: string; adminEmail?: string; representativeName?: string;
    applicantUid?: string; applicantEmail?: string;
  },
): Promise<ApiOrganization> {
  const org = await apiFetch<ApiOrganization>('/organizations', { method: 'POST', body: JSON.stringify(data) });
  return withInviteCode(org);
}

// PATCH /organizations/me 입력. 서버가 PG 갱신 + Firestore 미러로 나눠 반영한다
// — 기관 정보 쓰기의 단일 창구.
export interface OrgUpdateInput {
  name?: string;
  address?: string;
  phone?: string;
  clientNumberPolicy?: ClientNumberPolicy;
  clientExtraFieldsDef?: ClientExtraFieldDef[] | null;
  clientSearchFields?: ClientSearchField[] | null;
  activeFiscalYear?: number | null;
  adminEmail?: string;
  approvalLine?: { title: string }[];
  hideApprovalLine?: boolean;
}

export async function updateMyOrganization(data: OrgUpdateInput): Promise<ApiOrganization> {
  const org = await apiFetch<ApiOrganization>('/organizations/me', { method: 'PATCH', body: JSON.stringify(data) });
  return withInviteCode(org);
}

// 임의 기관 정보 수정 (슈퍼관리자 기관관리) — 서버가 PG 갱신 + Firestore 미러 처리.
export function updateOrganizationById(orgId: string, data: OrgUpdateInput): Promise<ApiOrganization> {
  return apiFetch(`/organizations/${orgId}`, { method: 'PATCH', body: JSON.stringify(data) });
}

// ══════════════════════════════════════════════════════════════════
// 신청·승인 워크플로 (정본: PG — 2026-07-06 Firestore에서 이관)
// ══════════════════════════════════════════════════════════════════

export interface OrgApplicationInput {
  orgName: string;
  applicantName: string;
  applicantEmail: string;
  applicantPhone: string;
  message?: string;
  imageBase64: string;
  imageMimeType: 'image/jpeg' | 'image/png' | 'application/pdf';
}

// 기관 신청 접수 — 서버가 서류 Storage 업로드·중복 검사·관리자 알림까지 처리.
export function submitOrgApplication(
  data: OrgApplicationInput,
): Promise<{ success: boolean; orgId: string; uniqueNumberImageUrl: string }> {
  return apiFetch('/organizations/applications', { method: 'POST', body: JSON.stringify(data) });
}

// 내 신청 상태 (신청자 본인, PG 미등록 상태에서도 호출 가능)
export function getMyApplication(): Promise<Pick<ApiOrganization,
  'id' | 'name' | 'status' | 'rejectReason' | 'createdAt' | 'approvedAt' | 'rejectedAt'>> {
  return apiFetch('/organizations/applications/mine');
}

// 신청 목록 (슈퍼관리자)
export function getOrgApplications(status: 'pending' | 'rejected'): Promise<ApiOrganization[]> {
  return apiFetch(`/organizations/applications?status=${status}`);
}

// 승인 — 서버가 초대코드 유일 발급 + 미러 갱신. 발급된 코드가 담긴 기관을 반환.
export async function approveOrganization(orgId: string): Promise<ApiOrganization> {
  const org = await apiFetch<ApiOrganization>(`/organizations/${orgId}/approve`, { method: 'PATCH' });
  return withInviteCode(org);
}

export function rejectOrganization(orgId: string, reason: string): Promise<ApiOrganization> {
  return apiFetch(`/organizations/${orgId}/reject`, { method: 'PATCH', body: JSON.stringify({ reason }) });
}

// 거절 취소 → 심사 대기 복귀
export function restoreApplication(orgId: string): Promise<ApiOrganization> {
  return apiFetch(`/organizations/${orgId}/restore-application`, { method: 'PATCH' });
}

// AI 재분석 결과 저장 (OCR 자체는 ocrDocument onCall이 수행)
export function saveAiVerifyResult(
  orgId: string,
  data: { aiVerified: boolean; aiVerifyDetail?: Record<string, unknown>; uniqueNumber?: string; address?: string },
): Promise<ApiOrganization> {
  return apiFetch(`/organizations/${orgId}/ai-verify`, { method: 'PATCH', body: JSON.stringify(data) });
}

// 기관 삭제 (soft, 30일 내 복구) — 소속 직원 API 접근은 서버가 차단
export function deleteOrganization(orgId: string): Promise<ApiOrganization> {
  return apiFetch(`/organizations/${orgId}`, { method: 'DELETE' });
}

// 삭제 기관 복구
export function restoreOrganization(orgId: string): Promise<ApiOrganization> {
  return apiFetch(`/organizations/${orgId}/restore`, { method: 'POST' });
}

/** 영구 삭제(파기) 시 지워지는 표별 건수. 서버 organizationPurgeService.PurgeCounts 와 1:1. */
export interface OrganizationPurgeCounts {
  performanceRecords: number;
  counselingRecords: number;
  programEnrollments: number;
  clientStatusChanges: number;
  clients: number;
  categories: number;
  categoryYearPolicies: number;
  partnerOrganizations: number;
  partnerTypes: number;
  adminDistricts: number;
  incomeBrackets: number;
  teams: number;
  performanceChangeLogs: number;
  preRegisteredEmployees: number;
  mealServiceLogs: number;
  customHolidays: number;
  inAppNotifications: number;
  notices: number;
  noticeRecipients: number;
}

export interface OrganizationPurgePreview {
  id: string;
  name: string;
  status: string;
  alreadyPurged: boolean;
  members: number;
  counts: OrganizationPurgeCounts;
}

export interface OrganizationPurgeResult {
  /** Firestore·Storage 정리까지 전부 끝났으면 true. false면 다시 실행하면 남은 것만 지운다. */
  ok: boolean;
  removedMembers: number;
  deleted?: OrganizationPurgeCounts;
  externalFailures?: string[];
}

// 영구 삭제 미리보기 — 무엇이 몇 건 사라지는지. 지우지 않는다(삭제·반려 상태 기관만).
export function getOrganizationPurgePreview(orgId: string): Promise<OrganizationPurgePreview> {
  return apiFetch(`/organizations/${orgId}/purge-preview`);
}

// 영구 삭제 = 데이터 파기. 이용자·실적·상담·사업 등 기관 데이터를 지우고, 기관은 이름만 남긴다.
// 직원 계정은 지우지 않고 소속만 푼다. 결제 기록·감사 로그는 법정 보관 기간 동안 남는다.
export function permanentDeleteOrganization(orgId: string): Promise<OrganizationPurgeResult> {
  return apiFetch(`/organizations/${orgId}/permanent`, { method: 'DELETE' });
}

// 초대 코드 재발급 (자기 기관 admin 또는 슈퍼관리자)
export async function regenerateInviteCode(orgId: string): Promise<string> {
  const res = await apiFetch<{ inviteCode: string }>(`/organizations/${orgId}/invite-code`, { method: 'POST' });
  return res.inviteCode;
}

// 지도 좌표 수정 (슈퍼관리자)
export function updateOrgCoordinates(orgId: string, lat: number, lng: number): Promise<ApiOrganization> {
  return apiFetch(`/organizations/${orgId}/coordinates`, { method: 'PATCH', body: JSON.stringify({ lat, lng }) });
}
