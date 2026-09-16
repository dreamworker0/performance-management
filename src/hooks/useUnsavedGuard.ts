/**
 * 입력 중인 내용이 있을 때 화면을 떠나려 하면 먼저 묻는다.
 *
 * 실적을 수십·수백 줄 쳐 놓고 사이드바 메뉴를 누르면 그때까지 적은 것이 아무 말 없이
 * 사라졌다. 되돌릴 방법이 없다 — 처음부터 다시 치는 것밖에.
 *
 * 입력 화면은 "지금 입력 중인가"만 알려주면 된다:
 *     useUnsavedGuard(rows.some(hasContent), '실적 일괄 등록');
 *
 * 메뉴를 가로채는 쪽(AdminLayout·EmployeeLayout)은 이동 전에 confirmLeaveUnsaved()를
 * 부르고 false면 이동을 접는다. 구독이 아니라 getState()로 읽는다 — 글자 하나 칠 때마다
 * 레이아웃이 다시 그려지면 안 된다.
 *
 * 헛경고를 내지 않는 것이 이 기능의 절반이다. 아무 말 없이 사라지는 것만큼 나쁜 것이
 * "사라진다"고 해 놓고 사라질 것이 없는 경우다 — 그런 창은 두어 번 만나면 읽지 않고
 * 누르게 되고, 그때부터는 진짜 경고도 함께 지나친다. 그래서 화면을 열어 둔 것만으로는
 * 표시하지 않고, 사람이 고르거나 적은 것이 실제로 있을 때만 표시한다.
 */
import { useEffect, useId } from 'react';
import { create } from 'zustand';
import { useConfirmStore } from '../store/useConfirmStore';

interface UnsavedState {
    /** 입력 중인 화면 id → 사람이 읽는 화면 이름. 한 번에 여러 곳이 열릴 수 있어 Map이다. */
    sources: ReadonlyMap<string, string>;
    mark: (id: string, label: string) => void;
    clear: (id: string) => void;
}

export const useUnsavedStore = create<UnsavedState>((set) => ({
    sources: new Map(),
    mark: (id, label) =>
        set((s) => {
            if (s.sources.get(id) === label) return s;
            const next = new Map(s.sources);
            next.set(id, label);
            return { sources: next };
        }),
    clear: (id) =>
        set((s) => {
            if (!s.sources.has(id)) return s;
            const next = new Map(s.sources);
            next.delete(id);
            return { sources: next };
        }),
}));

/** 지금 입력 중인 화면 이름들. 없으면 빈 배열. */
export function unsavedLabels(): string[] {
    return Array.from(useUnsavedStore.getState().sources.values());
}

/**
 * 떠나도 되는지 묻는다. 입력 중인 것이 없으면 묻지 않고 곧장 true.
 * 사용자가 "계속 입력"을 고르면 false — 부르는 쪽이 이동을 접어야 한다.
 */
export async function confirmLeaveUnsaved(): Promise<boolean> {
    const labels = unsavedLabels();
    if (labels.length === 0) return true;
    const answer = await useConfirmStore.getState().confirm({
        title: '입력하던 내용이 사라집니다',
        message: `${labels.join(' · ')}에 아직 저장하지 않은 내용이 있습니다.\n지금 다른 화면으로 옮기면 적은 내용은 남지 않습니다.`,
        confirmText: '옮기기',
        cancelText: '계속 입력',
        confirmColor: 'warning',
    });
    return answer === true;
}

/**
 * 입력 중인 창을 닫기 전에 묻는다. 닫아도 되면 true.
 *
 * 격자에 붙여넣은 수백 행이 바깥을 한 번 클릭한 것으로 사라졌다 — 메뉴 이동과 같은
 * 손실이라 같은 방식으로 한 번 묻는다. 등록소를 보지 않고 부르는 쪽이 판단한다,
 * 그 창이 자기 내용을 가장 정확히 안다.
 */
export async function confirmDiscardInput(label: string): Promise<boolean> {
    const answer = await useConfirmStore.getState().confirm({
        title: '입력하던 내용이 사라집니다',
        message: `${label}에 아직 저장하지 않은 내용이 있습니다.
지금 창을 닫으면 적은 내용은 남지 않습니다.`,
        confirmText: '닫기',
        cancelText: '계속 입력',
        confirmColor: 'warning',
    });
    return answer === true;
}

/**
 * 입력 중인 동안 이 화면을 등록해 둔다.
 *
 * @param dirty 저장하지 않은 내용이 있는지. false로 바뀌면 곧바로 등록이 풀린다.
 * @param label 경고창에 그대로 나갈 화면 이름 (예: '실적 일괄 등록').
 */
export function useUnsavedGuard(dirty: boolean, label: string): void {
    const id = useId();

    useEffect(() => {
        const { mark, clear } = useUnsavedStore.getState();
        if (dirty) mark(id, label);
        else clear(id);
        // 언마운트 때도 지운다. 저장하고 화면을 닫았는데 표시가 남으면 다음 이동에서 헛경고가 뜬다.
        return () => useUnsavedStore.getState().clear(id);
    }, [dirty, label, id]);

    // 새로고침·탭 닫기도 같은 손실이다. 브라우저 기본 확인창을 띄운다(문구는 브라우저가 정한다).
    useEffect(() => {
        if (!dirty) return;
        const onBeforeUnload = (e: BeforeUnloadEvent) => {
            e.preventDefault();
        };
        window.addEventListener('beforeunload', onBeforeUnload);
        return () => window.removeEventListener('beforeunload', onBeforeUnload);
    }, [dirty]);
}
