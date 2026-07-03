import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getMyOrganization, type ApiOrganization } from '../lib/api/organizations';

/**
 * 내 기관 정보 조회 훅 (TanStack Query 파일럿).
 *
 * 여러 화면(ClientManager·ClientDetailPage·설정 등)이 각자 기관을 재요청하던 것을
 * 단일 queryKey(['myOrganization'])로 공유해 중복 요청을 제거한다. 반환 형태는 기존
 * 소비자 호환을 위해 { organization, loading, refresh } 유지.
 */
export function useMyOrganization() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery<ApiOrganization | null>({
    queryKey: ['myOrganization'],
    queryFn: () => getMyOrganization(),
  });

  return {
    organization: data ?? null,
    loading: isLoading,
    refresh: () => qc.invalidateQueries({ queryKey: ['myOrganization'] }),
  };
}
