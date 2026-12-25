import { apiFetch } from './client';
import type { Gender } from '../../types/client';
import type { UnsetFigures } from '../paidUnset';

export interface CategoryStatRow extends UnsetFigures {
  categoryId: string;
  name: string;
  path: string;
  sessions: number;
  uniquePaidMale: number;
  uniquePaidFemale: number;
  uniqueFreeMale: number;
  uniqueFreeFemale: number;
  uniqueUnknown: number;
  uniqueClientTotal: number;
  totalPaidMale: number;
  totalPaidFemale: number;
  totalFreeMale: number;
  totalFreeFemale: number;
  totalUnknown: number;
  partnerCount: number;
  partnerHead: number;
  staffSessions: number;
  staffCount: number;
  uniqueTotal: number;
  totalAll: number;
  target: {
    count: number | null;
    uniquePeople: number | null;
    totalPeople: number | null;
  };
}

export interface ClientStatTimelineEntry {
  date: string;
  session: number;
  categoryId: string;
  categoryName: string;
  categoryPath: string;
  /** 실적 입력 때 적은 메모. 없으면 null. */
  note: string | null;
}

export interface ClientStatResult {
  client: {
    id: string;
    clientNumber: string;
    name: string;
    status: 'active' | 'closed';
    profile: {
      gender: Gender | null;
      birthDate: string | null;
      phone: string | null;
      address: string | null;
      adminDistrict: { id: string; name: string } | null;
      incomeBracket: { id: string; name: string } | null;
    } | null;
  };
  byCategory: Array<{ categoryId: string; name: string; path: string; sessions: number }>;
  timeline: ClientStatTimelineEntry[];
}

export interface AgeStatRow extends UnsetFigures {
  categoryId: string;
  name: string;
  path: string;
  ageBand: string;
  uniquePaidMale: number;
  uniquePaidFemale: number;
  uniqueFreeMale: number;
  uniqueFreeFemale: number;
  uniqueTotal: number;
  totalPaidMale: number;
  totalPaidFemale: number;
  totalFreeMale: number;
  totalFreeFemale: number;
  total: number;
}

export function getCategoryStats(p: { from: string; to: string; categoryIds?: string[] }): Promise<{
  rows: CategoryStatRow[];
  /**
   * 단계(depth)별로 서버가 미리 접어 둔 행. 실인원은 합이 아니라 **합집합**이라
   * 리프 행을 더해서 만들 수 없다 — 한 사람이 같은 소분류 아래 두 프로그램에 나오면
   * 두 명으로 세진다(2026-09-06 장안종합사회복지관 제보).
   */
  groupsByDepth: Record<number, CategoryStatRow[]>;
  maxDepth: number;
}> {
  const q = new URLSearchParams({ from: p.from, to: p.to });
  if (p.categoryIds && p.categoryIds.length > 0) q.set('categoryIds', p.categoryIds.join(','));
  return apiFetch(`/statistics/by-category?${q.toString()}`);
}

export function getClientStats(clientId: string, p: { from: string; to: string }): Promise<ClientStatResult> {
  const q = new URLSearchParams({ from: p.from, to: p.to });
  return apiFetch(`/statistics/by-client/${clientId}?${q.toString()}`);
}

// 서버는 단일 categoryId도 받지만(옛 번들 호환) 클라이언트는 복수형 하나로만 보낸다.
export function getAgeStats(p: { from: string; to: string; categoryIds?: string[] }): Promise<{ rows: AgeStatRow[] }> {
  const q = new URLSearchParams({ from: p.from, to: p.to });
  if (p.categoryIds && p.categoryIds.length > 0) q.set('categoryIds', p.categoryIds.join(','));
  return apiFetch(`/statistics/by-age?${q.toString()}`);
}

// ── 사업별 참여자 명단 ──────────────────────────────────────────
// 분류별 실적은 "몇 명"까지만 알려준다. 보고·평가에 쓰려면 누가 왔는지가 필요하다.
export interface CategoryRosterRow {
  clientId: string;
  clientNumber: string | null;
  name: string;
  gender: string | null;
  birthDate: string | null;
  /** 연락처. 화면에서는 기본으로 가려 두고, 엑셀에는 담긴다. */
  phone: string | null;
  /** 기간 마지막 날 기준 나이. */
  age: number | null;
  /** 참여 건수 — 이 사람이 연인원에 보탠 수. */
  visits: number;
  firstDate: string;
  lastDate: string;
  categoryNames: string[];
}

/** 참여 단체 한 곳 — 실인원 1, 연인원은 적힌 참여 인원의 합. */
export interface CategoryRosterPartnerRow {
  partnerId: string;
  name: string;
  partnerType: string | null;
  visits: number;
  headCount: number;
  firstDate: string;
  lastDate: string;
  categoryNames: string[];
}

export interface CategoryRosterResult {
  rows: CategoryRosterRow[];
  /** 참여 단체 — 예전 서버 응답에는 없어 옵셔널(배포 순서 무관). */
  partnerRows?: CategoryRosterPartnerRow[];
  uniquePartners?: number;
  partnerHeadCount?: number;
  uniqueClients: number;
  totalVisits: number;
  /** 사람이 특정되지 않아 명단에 못 들어간 실적(집계·직원) 건수. */
  unnamedRecords: number;
}

export function getCategoryRoster(p: {
  from: string;
  to: string;
  categoryIds?: string[];
}): Promise<CategoryRosterResult> {
  const q = new URLSearchParams({ from: p.from, to: p.to });
  if (p.categoryIds && p.categoryIds.length > 0) q.set('categoryIds', p.categoryIds.join(','));
  return apiFetch(`/statistics/category-roster?${q.toString()}`);
}

/**
 * 내려받기용 — 조회와 데이터는 같지만 **사유를 보내야** 서버가 준다.
 * 이름·이용자번호가 담긴 파일이 기관 밖으로 나가는 경로라 감사 로그에 사유가 남는다.
 */
export function exportCategoryRoster(p: {
  from: string;
  to: string;
  categoryIds?: string[];
  reason: string;
}): Promise<CategoryRosterResult> {
  return apiFetch('/statistics/category-roster/export', {
    method: 'POST',
    body: JSON.stringify({
      from: p.from,
      to: p.to,
      reason: p.reason,
      ...(p.categoryIds && p.categoryIds.length > 0 ? { categoryIds: p.categoryIds.join(',') } : {}),
    }),
  });
}

// 성별×유료무료 분해 (개별 연인원)
export interface PerformanceBreakdown {
  paidMale: number;
  paidFemale: number;
  paidUnknown: number;
  freeMale: number;
  freeFemale: number;
  freeUnknown: number;
  /** 유료/무료 미지정. 예전 서버는 무료에 섞어 보내고 이 칸이 없다. */
  unsetMale?: number;
  unsetFemale?: number;
  unsetUnknown?: number;
}

// 성별 분해를 가진 집계 한 줄 (나이대/소득구분 공용)
export interface GenderBand {
  male: number;
  female: number;
  unknown: number;
  total: number;
}

// 기관 추가 필드(커스텀 필드) 분포. value=버킷 라벨(선택값/숫자구간/연·월).
export interface ExtraFieldStat {
  key: string;
  label: string;
  type: 'select' | 'number' | 'date';
  items: Array<GenderBand & { value: string }>;
}

export interface PerformanceOverview {
  uniqueClients: number;       // 실인원 (distinct)
  individualTotal: number;     // 개별 연인원 (INDIVIDUAL+ATTENDANCE)
  aggregateTotal: number;      // 대량 연인원 (AGGREGATE+PARTNER)
  breakdown: PerformanceBreakdown;
  age: Array<GenderBand & { band: string }>;
  income: Array<GenderBand & { name: string }>;
  byCategory: Array<{ name: string; path: string; total: number; unique: number }>;
  /**
   * 분류 단계(1이 맨 위)마다 이름으로 합친 행 — 같은 이름은 기관 전체에서 한 줄, 실인원은 합집합.
   * 예전 서버 응답에는 없어 옵셔널로 둔다(배포 순서 무관).
   */
  byDepth?: Record<number, Array<{ name: string; total: number; unique: number }>>;
  extra: ExtraFieldStat[];
  /**
   * 유료·무료·미지정 연인원(셋의 합 = 총 연인원).
   * unsetRecords는 미지정 실적 건수. 예전 서버 응답에는 없어 옵셔널로 둔다(배포 순서 무관).
   */
  paidSplit?: { paid: number; free: number; unset: number; unsetRecords: number };
  /**
   * 실인원 기준 분포 — 위 분포(연인원 가중)를 사람마다 한 번씩 다시 센 것.
   * 단체는 빠진다(persons ≤ uniqueClients). 유료·무료·미지정 중 여럿에 해당하는 사람은 breakdown 칸마다 1씩.
   * 예전 서버 응답에는 없어 옵셔널로 둔다(Hosting·Cloud Run 배포 순서 무관).
   */
  unique?: {
    persons: number;
    breakdown: PerformanceBreakdown;
    age: Array<GenderBand & { band: string }>;
    income: Array<GenderBand & { name: string }>;
    extra: ExtraFieldStat[];
  };
}

export interface MemberStats {
  total: number;
  gender: { male: number; female: number; unknown: number };
  age: Array<GenderBand & { band: string }>;
  income: Array<GenderBand & { name: string }>;
  district: Array<{ name: string; count: number }>;
  extra: ExtraFieldStat[];
}

export function getPerformanceOverview(p: { from: string; to: string; categoryIds?: string[] }): Promise<PerformanceOverview> {
  const q = new URLSearchParams({ from: p.from, to: p.to });
  if (p.categoryIds && p.categoryIds.length > 0) q.set('categoryIds', p.categoryIds.join(','));
  return apiFetch(`/statistics/performance-overview?${q.toString()}`);
}

export function getMemberStats(): Promise<MemberStats> {
  return apiFetch('/statistics/members');
}

// 현황판 운영 모니터링
export interface RecentRecord {
  id: string;
  date: string;          // yyyy-MM-dd
  recordType: 'INDIVIDUAL' | 'ATTENDANCE' | 'AGGREGATE' | 'PARTNER' | 'STAFF';
  categoryName: string;
  categoryPath: string;
  createdByName: string;
  createdAt: string;     // ISO
}

export interface UninputCategory {
  id: string;
  name: string;
  path: string;
  assignees: string[];   // 담당자·강사 이름
}

export interface EmployeeActivity {
  id: string;
  name: string;
  role: string;
  count: number;         // 기간(보고 있는 달) 내 입력 건수 (0 = 미입력)
  /** 담당·강사로 배정된 세부사업 수. 0건의 뜻을 가르는 값이다. */
  assignedCount: number;
  /** 그중 이 기간에 실적이 하나도 없는 사업 수. */
  uninputCount: number;
  /** 마지막으로 실적을 넣은 시각(ISO). 기간 밖까지 본다. 한 번도 없으면 null. */
  lastInputAt: string | null;
}

export interface ActivityMonitor {
  recentRecords: RecentRecord[];
  uninputCategories: UninputCategory[];
  employeeActivity: EmployeeActivity[];
}

export function getActivityMonitor(p: { from: string; to: string }): Promise<ActivityMonitor> {
  const q = new URLSearchParams({ from: p.from, to: p.to });
  return apiFetch(`/statistics/activity-monitor?${q.toString()}`);
}
