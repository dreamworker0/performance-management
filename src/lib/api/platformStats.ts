import { apiFetch } from './client';

/**
 * 슈퍼관리자 전용 크로스-기관 운영 집계.
 * 백엔드 GET /platform-stats/overview 응답 스키마와 1:1 대응.
 * (서버: api/src/routes/platformStats.ts)
 */
export interface PlatformOverview {
  kpi: {
    totalOrgs: number;
    totalUsers: number;
    totalClients: number;
    totalCategories: number;
    totalRecords: number;
  };
  recordTypes: Array<{ type: string; count: number }>;
  monthlyTrend: Array<{ month: string; count: number }>; // 'YYYY-MM', 최근 12개월
  clientGender: { male: number; female: number; unknown: number };
  topOrgsByRecords: Array<{ organizationId: string; name: string; code: string; count: number }>;
  topCategories: Array<{ categoryId: string; name: string; path: string; orgName: string; count: number }>;
  orgSizeBuckets: Array<{ label: string; count: number }>;
  generatedAt: string;
}

export function getPlatformOverview(): Promise<PlatformOverview> {
  return apiFetch('/platform-stats/overview');
}
