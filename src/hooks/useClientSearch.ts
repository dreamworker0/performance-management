import { useEffect, useRef, useState } from 'react';
import { getClients } from '../lib/api/clients';
import type { ClientListItem } from '../types/client';

interface Options {
    /** 디바운스 간격(ms). 네 곳이 200·250·300으로 제각각이었다 — 기본을 250으로 모은다. */
    debounceMs?: number;
    /** 돌려줄 최대 건수. 자동완성 목록은 화면에 다 못 보여준다. */
    limit?: number;
    /** 검색 실패를 알리고 싶을 때. 취소(abort)는 실패가 아니므로 부르지 않는다. */
    onError?: (err: unknown) => void;
}

/**
 * 이용자 이름·번호 자동완성 검색.
 *
 * 같은 디바운스 검색이 IndividualForm·RecordCreatePanel·EnrollmentPanels·
 * ClientStatsTab에 네 벌 있었고 간격도 200/250/300으로 달랐다. 게다가 저장소 전체에
 * AbortController 사용이 0건이라, 타이핑마다 날아간 요청이 전부 살아 있다가 순서가
 * 뒤바뀌면 옛 결과가 최신 결과를 덮어썼다(2026-09-03 전수 감사).
 *
 * 여기서는 이전 요청을 실제로 취소한다. apiFetch는 signal이 붙은 요청을 in-flight
 * 합치기에서 빼므로(lib/api/client.ts), 이 취소가 다른 화면의 조회를 죽이지 않는다.
 */
export function useClientSearch(term: string, { debounceMs = 250, limit = 20, onError }: Options = {}) {
    const [results, setResults] = useState<ClientListItem[]>([]);
    const [searching, setSearching] = useState(false);

    // onError를 의존성에 넣으면 렌더마다 새 함수라 매번 재검색한다.
    // 렌더 중 ref를 쓰면 안 되므로 이펙트에서 갱신한다.
    const onErrorRef = useRef(onError);
    useEffect(() => { onErrorRef.current = onError; });

    useEffect(() => {
        const query = term.trim();
        if (!query) {
            setResults([]);
            setSearching(false);
            return;
        }

        const controller = new AbortController();
        setSearching(true);

        const timer = setTimeout(() => {
            // 페이지로 부른다 — 서버가 limit 건만 가져와 복호화한다.
            // (예전엔 페이지 없이 불러 최대 1만 건을 받은 뒤 잘랐다)
            getClients({ search: query, status: 'active', page: 1, limit }, { signal: controller.signal })
                .then((res) => {
                    setResults(res.clients.slice(0, limit));
                })
                .catch((err) => {
                    // 다음 타이핑이 앞 요청을 취소한 것 — 실패가 아니다.
                    if (controller.signal.aborted) return;
                    setResults([]);
                    onErrorRef.current?.(err);
                })
                .finally(() => {
                    if (!controller.signal.aborted) setSearching(false);
                });
        }, debounceMs);

        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [term, debounceMs, limit]);

    return { results, searching };
}
