import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, waitFor } from '@testing-library/react';
import { useUnsavedBackGuard, useUnsavedStore } from '../../hooks/useUnsavedGuard';
import { useConfirmStore } from '../../store/useConfirmStore';

function Layout() {
    useUnsavedBackGuard();
    return <div>레이아웃</div>;
}

/** 우리가 얹은 자리인지 판정하는 표시 — 훅과 같은 키를 본다. */
const SENTINEL = '__unsavedGuard';

let pushState: ReturnType<typeof vi.spyOn>;
let back: ReturnType<typeof vi.spyOn>;
/** jsdom의 history를 실제로 움직이지 않고, 얹힌 자리를 우리가 흉내 낸다. */
let state: unknown = { idx: 0 };

/**
 * 뒤로가기를 흉내 낸다.
 *
 * 실제 뒤로가기는 자리 하나를 **소비한** 뒤 popstate를 쏘므로, 그때 history.state는
 * 착지한 자리의 것이다. 기본값은 라우터가 얹어 둔 평범한 자리(= 우리 자리가 소비됨)다.
 */
function fireBack(landing: unknown = { idx: 0 }) {
    state = landing;
    act(() => {
        window.dispatchEvent(new PopStateEvent('popstate', { state: landing }));
    });
}

beforeEach(() => {
    useUnsavedStore.setState({ sources: new Map() });
    useConfirmStore.setState({ open: false, options: { message: '' }, resolveCallback: null });
    state = { idx: 0 };
    pushState = vi.spyOn(window.history, 'pushState').mockImplementation((s) => { state = s; });
    back = vi.spyOn(window.history, 'back').mockImplementation(() => { state = { idx: 0 }; });
    vi.spyOn(window.history, 'state', 'get').mockImplementation(() => state);
});

afterEach(() => {
    vi.restoreAllMocks();
});

function markDirty() {
    act(() => { useUnsavedStore.setState({ sources: new Map([['x', '실적 일괄 등록']]) }); });
}

function markClean() {
    act(() => { useUnsavedStore.setState({ sources: new Map() }); });
}

// 뒤로가기는 막을 수 없는 이벤트다. popstate를 들을 때는 이미 폼이 사라진 뒤라,
// 그때 묻는 것으로는 아무것도 지킬 수 없다 — 미리 자리를 하나 얹어 첫 뒤로가기를 받아낸다.
describe('useUnsavedBackGuard', () => {
    it('입력 중이 아니면 히스토리를 건드리지 않는다', () => {
        render(<Layout />);

        expect(pushState).not.toHaveBeenCalled();
    });

    it('입력이 시작되면 자리를 하나 얹는다 — 주소는 그대로', () => {
        render(<Layout />);

        markDirty();

        expect(pushState).toHaveBeenCalledTimes(1);
        expect(pushState.mock.calls[0]![0]).toHaveProperty(SENTINEL, true);
        // 주소를 바꾸지 않는다(세 번째 인자를 주지 않는다).
        expect(pushState.mock.calls[0]![2]).toBeUndefined();
    });

    it('첫 뒤로가기는 화면을 바꾸지 않고 묻는다', async () => {
        render(<Layout />);
        markDirty();

        fireBack();

        await waitFor(() => expect(useConfirmStore.getState().open).toBe(true));
        expect(useConfirmStore.getState().options.message).toContain('실적 일괄 등록');
        // 아직 진짜로 뒤로 가지 않았다 — 적던 화면이 그대로 붙어 있다.
        expect(back).not.toHaveBeenCalled();
    });

    it('"계속 입력"을 고르면 자리를 다시 얹어 다음 뒤로가기도 잡는다', async () => {
        render(<Layout />);
        markDirty();
        fireBack();
        await waitFor(() => expect(useConfirmStore.getState().open).toBe(true));

        await act(async () => { useConfirmStore.getState().handleCancel(); });

        expect(back).not.toHaveBeenCalled();
        expect(pushState).toHaveBeenCalledTimes(2);
        expect(pushState.mock.calls[1]![0]).toHaveProperty(SENTINEL, true);
    });

    it('"옮기기"를 고르면 그때 진짜로 뒤로 간다', async () => {
        render(<Layout />);
        markDirty();
        fireBack();
        await waitFor(() => expect(useConfirmStore.getState().open).toBe(true));

        await act(async () => { useConfirmStore.getState().handleConfirm(); });

        expect(back).toHaveBeenCalledTimes(1);
    });

    it('저장이 끝나면 얹어 둔 자리를 걷는다 — 뒤로가기 한 번이 헛돌면 안 된다', () => {
        render(<Layout />);
        markDirty();
        expect(pushState).toHaveBeenCalledTimes(1);

        markClean();

        expect(back).toHaveBeenCalledTimes(1);
    });

    it('걷어낸 뒤의 popstate는 묻지 않는다 — 우리가 부른 back이다', async () => {
        render(<Layout />);
        markDirty();
        markClean();

        fireBack();

        await new Promise((r) => setTimeout(r, 0));
        expect(useConfirmStore.getState().open).toBe(false);
    });

    it('우리 자리가 아직 맨 위면 우리 차례가 아니다', async () => {
        render(<Layout />);
        markDirty();

        // 앱 종료 방지(useBackButton)가 우리 위에 자리를 하나 더 얹은 상황.
        // 그 자리가 소비되면 착지 지점은 우리 자리다 — 여기서 물으면 헛경고가 된다.
        fireBack({ [SENTINEL]: true });

        await new Promise((r) => setTimeout(r, 0));
        expect(useConfirmStore.getState().open).toBe(false);
    });

    it('입력 중이 아닐 때의 뒤로가기는 그냥 보낸다', async () => {
        render(<Layout />);

        fireBack();

        await new Promise((r) => setTimeout(r, 0));
        expect(useConfirmStore.getState().open).toBe(false);
        expect(back).not.toHaveBeenCalled();
    });
});
