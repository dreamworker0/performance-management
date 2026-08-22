import { useCallback, useEffect, useRef, useState } from 'react';
import { getMyOrganization, type ApiOrganization } from '../lib/api/organizations';
import { invalidateApiPath } from '../lib/api/client';

const ORG_PATH = '/organizations/me';

/**
 * 내 기관 정보 조회 훅.
 *
 * 여러 화면(ClientManager·ClientDetailPage·설정 등)이 각자 기관을 재요청하던 것을
 * lib/api/client.ts의 공용 캐시로 공유해 중복 요청을 제거한다.
 * 같은 경로의 동시 요청은 apiFetch의 in-flight 합치기가 하나로 묶는다.
 *
 * (과거 TanStack Query 파일럿이었으나, 앱 전체가 수제 캐시를 쓰는 상태에서 두 캐시가
 *  서로의 무효화를 전달하지 않아 같은 데이터가 화면에 따라 다르게 보일 여지가 있었다.
 *  캐시 계층을 하나로 되돌린다.)
 */
export function useMyOrganization() {
  const [organization, setOrganization] = useState<ApiOrganization | null>(null);
  const [loading, setLoading] = useState(true);
  // 언마운트 후 setState 경고 방지
  const aliveRef = useRef(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const org = await getMyOrganization();
      if (aliveRef.current) setOrganization(org);
    } catch {
      // 무소속·권한 없음 등은 정상 흐름이므로 화면을 깨지 않고 null로 둔다.
      if (aliveRef.current) setOrganization(null);
    } finally {
      if (aliveRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    void load();
    return () => {
      aliveRef.current = false;
    };
  }, [load]);

  // 백그라운드 재검증(stale-while-revalidate)이 새 값을 받으면 화면에 반영한다.
  // 이벤트의 detail.data는 캐시에 담긴 원본 응답이라 getMyOrganization의 가공(withInviteCode)을
  // 거치지 않았다. 그래서 값을 직접 쓰지 않고 load()를 다시 호출한다 — 캐시가 채워진 직후라
  // 네트워크 요청 없이 같은 값을 가공해서 받는다.
  useEffect(() => {
    const onUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ path: string }>).detail;
      if (detail?.path !== ORG_PATH) return;
      void load();
    };
    window.addEventListener('api-cache-updated', onUpdated);
    return () => window.removeEventListener('api-cache-updated', onUpdated);
  }, [load]);

  const refresh = useCallback(async () => {
    invalidateApiPath(ORG_PATH);
    await load();
  }, [load]);

  return { organization, loading, refresh };
}
