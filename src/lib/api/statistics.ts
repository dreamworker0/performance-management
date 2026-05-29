import { apiFetch } from './client';
import type { Gender } from '../../types/client';

export interface CategoryStatRow {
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

export interface AgeStatRow {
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

export function getCategoryStats(p: { from: string; to: string; categoryId?: string }): Promise<{ rows: CategoryStatRow[] }> {
  const q = new URLSearchParams({ from: p.from, to: p.to });
  if (p.categoryId) q.set('categoryId', p.categoryId);
  return apiFetch(`/statistics/by-category?${q.toString()}`);
}

export function getClientStats(clientId: string, p: { from: string; to: string }): Promise<ClientStatResult> {
  const q = new URLSearchParams({ from: p.from, to: p.to });
  return apiFetch(`/statistics/by-client/${clientId}?${q.toString()}`);
}

export function getAgeStats(p: { from: string; to: string; categoryId?: string }): Promise<{ rows: AgeStatRow[] }> {
  const q = new URLSearchParams({ from: p.from, to: p.to });
  if (p.categoryId) q.set('categoryId', p.categoryId);
  return apiFetch(`/statistics/by-age?${q.toString()}`);
}
