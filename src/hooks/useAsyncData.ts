import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';

/**
 * 조회 훅의 공통 뼈대 — loading·error·refresh 상태 기계.
 *
 * 2026-09-12 실측: 조회 훅 14개가 같은 뼈대를 각자 구현하고 있었다. 그 결과가 고르지
 * 않았다 — 언마운트 가드는 6개만, **경쟁 응답 처리와 AbortController 는 0개**,
 * 새로고침 함수 이름은 reload·refresh·load 로 제각각이었다.
 *
 * ## 캐시가 아니다
 * 이 훅은 `apiFetch`(src/lib/api/client.ts) **위에 얹는 얇은 상태 뼈대**다. 자체 캐시를
 * 두지 않는다. 앱의 캐시는 apiFetch 한 곳뿐이고, 무효화도 그쪽의 `invalidateApiPath()`가
 * 정본이다. TanStack Query 를 도입했다가(`9f36785`) 되돌린(`f405474`) 이유가 이것이다 —
 * 두 캐시가 서로의 무효화를 전달하지 않아 같은 데이터가 화면마다 다르게 보일 여지가 생겼다.
 *
 * ## 보장하는 것 세 가지
 * 1. **언마운트 뒤 setState 없음** — 언마운트된 뒤 도착한 응답은 버린다.
 * 2. **경쟁 응답은 마지막 요청만 반영** — deps 가 빠르게 바뀌어 요청이 겹치면, 먼저
 *    보낸 요청이 늦게 도착해도 화면을 덮어쓰지 않는다. 직전까지 어느 훅도 이걸 하지
 *    않았다(isMounted 가드는 순서를 보장하지 못한다).
 * 3. **`refresh()`가 옛 값을 받지 않음** — 호출자가 쓰기 뒤 `invalidateApiPath()`로
 *    캐시를 지우고 `refresh()`를 부르면 네트워크에서 새 값을 받는다. 이 훅이 결과를
 *    따로 들고 있지 않으므로 stale 을 되살릴 경로가 없다.
 *
 * ## 에러를 여기서 토스트하지 않는 이유
 * 조사해 보니 14개 훅의 에러 표면이 셋으로 갈렸다 — toast 10곳, console 9곳,
 * error 상태 6곳이고 조합도 제각각이었다. 훅이 토스트를 강제하면 옮기는 순간
 * 화면 동작이 바뀐다. 그래서 `error` 상태만 주고, 부수효과는 `onError` 로 호출자가 정한다.
 */
export interface AsyncDataOptions<T> {
  /** 가져올 값이 아직 없을 때(예: 로그인 전) true. 요청을 보내지 않고 loading 을 내린다. */
  skip?: boolean;
  /** 첫 로드 전 초기값. */
  initialData?: T;
  /**
   * 실패 시 호출된다. 토스트·로깅 등 부수효과는 여기서 한다.
   * 언마운트된 뒤 도착한 실패에는 호출되지 않는다.
   */
  onError?: (err: unknown) => void;
  /**
   * 성공 시 결과를 받아 호출된다 — **조회 결과에서 다른 상태를 만들어야 할 때만** 쓴다.
   *
   * 왜 있는가: 조회 한 번의 결과로 화면 상태를 함께 세우는 훅이 있다. 예를 들어
   * useAttendanceCheck 는 명단·기존 기록을 받아 체크맵을 만들고 "수정됨" 표시를 내린다.
   * 이것을 data 에서 useEffect 로 파생시키면 렌더가 한 번 더 돌고, 그 사이 옛 체크맵이
   * 새 명단과 함께 잠깐 보인다.
   *
   * 언마운트된 뒤, 그리고 **뒤처진 요청의 응답에는 호출되지 않는다.** 후자가 중요하다 —
   * 여기서 만든 파생 상태만 옛 응답이 되면 data 와 어긋난 화면이 된다.
   *
   * 단순히 값을 보여주기만 한다면 필요 없다. `data` 를 그대로 쓴다.
   */
  onSuccess?: (data: T) => void;
}

export interface AsyncDataResult<T> {
  data: T | undefined;
  loading: boolean;
  error: boolean;
  /**
   * 다시 가져온다. 반환 프라미스는 이번 요청이 끝나면 resolve 된다.
   *
   * `{ silent: true }` 는 **loading 을 올리지 않는다** — 쓰기가 성공한 뒤 목록을 다시
   * 받는 배경 갱신용이다. 이때 loading 을 올리면 방금 고친 화면이 스켈레톤으로 한 번
   * 깜빡여, 사용자에게는 저장이 실패한 것처럼 보인다. 경쟁 응답·언마운트 처리는 그대로다.
   */
  refresh: (options?: { silent?: boolean }) => Promise<void>;
  /**
   * 가져온 값을 직접 바꾼다 — **쓰기가 성공한 뒤의 낙관적 갱신 전용**이다.
   *
   * 왜 있는가: 목록을 받아 쓰는 화면 상당수가 삭제·수정 성공 뒤 목록을 다시
   * 받지 않고 그 자리에서 한 줄만 지우거나 고친다(예: useMyRecords 의 handleDelete).
   * 이것을 refresh() 로 바꾸면 요청이 한 번 더 나가고 로딩이 깜빡인다 — 동작이 달라진다.
   *
   * 주의: 여기서 바꾼 값은 **서버가 준 값이 아니다.** 쓰기가 실제로 성공한 뒤에만
   * 부르고, 서버 상태를 짐작해 미리 바꾸는 용도로는 쓰지 않는다. 다음 refresh() 나
   * deps 변경이 서버 값으로 덮어쓴다.
   */
  setData: Dispatch<SetStateAction<T | undefined>>;
}

/**
 * @param fetcher 값을 가져오는 함수. **`useCallback` 으로 감싸 넘긴다** — 이 함수의
 *   동일성이 곧 의존성이다. 매 렌더 새 함수를 넘기면 무한 요청이 된다.
 */
export function useAsyncData<T>(
  fetcher: () => Promise<T>,
  options: AsyncDataOptions<T> = {},
): AsyncDataResult<T> {
  const { skip = false, initialData, onError, onSuccess } = options;

  const [data, setData] = useState<T | undefined>(initialData);
  const [loading, setLoading] = useState(!skip);
  const [error, setError] = useState(false);

  // 언마운트 뒤 setState 를 막는다.
  const mountedRef = useRef(true);
  // 경쟁 응답 차단 — 요청마다 번호를 매기고 마지막 번호의 결과만 반영한다.
  const requestIdRef = useRef(0);
  // 콜백을 의존성에 넣으면 호출자가 useCallback 을 빠뜨렸을 때 무한 요청이 된다.
  // 최신 참조만 들고 있는다. 렌더 중에 쓰면 React 규칙 위반이라 effect 에서 갱신한다.
  const onErrorRef = useRef(onError);
  const onSuccessRef = useRef(onSuccess);
  useEffect(() => {
    onErrorRef.current = onError;
    onSuccessRef.current = onSuccess;
  }, [onError, onSuccess]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const run = useCallback(async (runOptions?: { silent?: boolean }) => {
    if (skip) {
      setLoading(false);
      return;
    }
    const silent = runOptions?.silent === true;

    const requestId = ++requestIdRef.current;
    if (!silent) setLoading(true);
    setError(false);

    try {
      const result = await fetcher();
      // 언마운트됐거나 더 나중 요청이 이미 나갔으면 버린다.
      if (!mountedRef.current || requestId !== requestIdRef.current) return;
      setData(result);
      onSuccessRef.current?.(result);
    } catch (err) {
      if (!mountedRef.current || requestId !== requestIdRef.current) return;
      setError(true);
      onErrorRef.current?.(err);
    } finally {
      if (!silent && mountedRef.current && requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [fetcher, skip]);

  useEffect(() => {
    void run();
  }, [run]);

  return { data, loading, error, refresh: run, setData };
}
