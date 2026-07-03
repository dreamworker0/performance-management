import { QueryClient } from '@tanstack/react-query';

/**
 * 앱 전역 QueryClient.
 *
 * 서버 상태(도메인 GET)를 TanStack Query로 표준화하기 위한 기반. 매니저 훅을 점진적으로
 * useQuery/useMutation으로 이관하며, 기존 수제 SWR 캐시(lib/api/client.ts)를 대체한다.
 *
 * 기본값은 기존 앱 동작에 맞춰 보수적으로 설정:
 *  - staleTime 60s: 화면 전환 시 과도한 재요청 억제(수제 캐시의 5분 TTL보다 짧게 시작)
 *  - refetchOnWindowFocus false: 기존 앱은 포커스 시 자동 재요청하지 않았음(놀람 방지)
 *  - retry 1: 일시적 네트워크 오류 1회 재시도
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});
