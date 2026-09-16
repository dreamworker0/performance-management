/**
 * "불러왔다"고 한 번만 알린다.
 *
 * 통계가 가끔 "실적 통계를 불러오지 못했습니다"로 끝나는데, 성공했을 때는 아무 표시가
 * 없어서 화면이 비어 보일 때 못 불러온 것인지 진짜 없는 것인지 알 수 없었다.
 *
 * 다만 **조회마다 띄우면 안 된다.** 통계 화면은 기간·사업을 만질 때마다 다시 불러오므로
 * 그때마다 토스트가 올라오면 읽지 않게 되고, 그 다음부터는 실패 알림도 같이 지나친다.
 * 그래서 "화면에 처음 들어왔을 때 한 번"으로 묶는다.
 *
 * 화면 단위로 묶는 이유: 같은 화면 안에서 탭을 옮기면 컴포넌트는 새로 붙지만 사용자
 * 입장에서는 같은 화면이다. 그래서 알린 기록을 모듈에 두고, 그 화면을 떠날 때
 * resetLoadNotice로 지운다 — 다시 들어오면 한 번은 알려야 한다.
 */
import { useEffect } from 'react';
import toast from 'react-hot-toast';

/** 이미 알린 화면 키. 화면을 떠날 때 지워진다. */
const notified = new Set<string>();

/** 화면을 떠날 때 부른다(보통 화면 컴포넌트의 언마운트 정리에서). */
export function resetLoadNotice(key: string): void {
    notified.delete(key);
}

/** 테스트용 — 화면 사이에 기록이 새지 않게 한다. */
export function clearAllLoadNotices(): void {
    notified.clear();
}

/**
 * @param key   화면 단위 키. 같은 키는 한 번만 알린다.
 * @param ready 첫 조회가 성공했는지. false에서 true로 바뀌는 순간에 알린다.
 */
export function useLoadNotice(key: string, ready: boolean, message: string): void {
    useEffect(() => {
        if (!ready || notified.has(key)) return;
        notified.add(key);
        // 같은 id를 쓰면 화면을 빠르게 옮겨도 토스트가 쌓이지 않고 갈아치워진다.
        toast.success(message, { id: `load-notice-${key}` });
    }, [key, ready, message]);
}
