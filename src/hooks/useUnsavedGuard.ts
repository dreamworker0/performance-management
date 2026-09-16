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
import { useEffect, useId, useRef } from 'react';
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

/** 입력 보호용으로 히스토리에 얹는 자리임을 알아보는 표시. */
const BACK_SENTINEL = '__unsavedGuard';

function isSentinel(state: unknown): boolean {
    return Boolean(state && typeof state === 'object' && BACK_SENTINEL in (state as object));
}

/**
 * 뒤로가기(브라우저·안드로이드)로 입력 중인 화면을 떠나려 할 때 묻는다.
 *
 * 메뉴 클릭과 달리 뒤로가기는 **막을 수 없는 이벤트**다. popstate를 들을 때는 이미
 * 주소가 바뀌어 폼이 사라진 뒤라, 그때 경고를 띄워도 되돌릴 것이 없다. 주소를 다시
 * 앞으로 밀어 봐야 컴포넌트는 새로 붙어 적던 내용은 이미 없다.
 *
 * 그래서 **입력이 시작되면 히스토리에 자리 하나를 얹는다**(주소는 그대로). 첫 뒤로가기는
 * 그 자리를 소비하므로 화면이 바뀌지 않고, 그 틈에 묻는다.
 *   · "계속 입력" → 자리를 다시 얹는다(다음 뒤로가기도 잡는다)
 *   · "옮기기"    → 그때 진짜로 뒤로 간다
 * 저장이 끝나 입력 중이 아니게 되면 얹어 둔 자리를 걷는다 — 남겨 두면 뒤로가기 한 번이
 * 아무 일도 하지 않는 것처럼 보인다.
 *
 * 레이아웃에서 한 번만 부른다. 화면마다 부르면 자리가 여러 겹 쌓인다.
 */
export function useUnsavedBackGuard(): void {
    const hasUnsaved = useUnsavedStore((s) => s.sources.size > 0);
    /** 우리가 얹은 자리가 아직 살아 있는지. */
    const pushedRef = useRef(false);
    /** 우리가 스스로 부른 back() 한 번은 못 본 척한다. */
    const skipRef = useRef(false);

    useEffect(() => {
        if (hasUnsaved && !pushedRef.current) {
            window.history.pushState({ [BACK_SENTINEL]: true }, '');
            pushedRef.current = true;
            return;
        }
        if (!hasUnsaved && pushedRef.current) {
            pushedRef.current = false;
            // 우리 자리가 아직 맨 위일 때만 걷는다. 그 사이 메뉴로 다른 화면에 갔다면
            // 라우터가 그 위에 새 자리를 얹었으므로, 여기서 back()을 부르면 엉뚱한 곳으로
            // 돌아간다. 그때는 우리 자리가 스택 중간에 남는다 — 같은 주소라 뒤로가기가
            // 한 번 더 필요해질 뿐이고, 히스토리 중간을 지우는 방법은 없다.
            if (isSentinel(window.history.state)) {
                skipRef.current = true;
                window.history.back();
            }
        }
    }, [hasUnsaved]);

    useEffect(() => {
        const onPopState = () => {
            if (skipRef.current) {
                skipRef.current = false;
                return;
            }
            if (!pushedRef.current) return; // 우리가 얹은 자리가 없다 — 평범한 뒤로가기
            // 우리 자리 위에 다른 자리(예: useBackButton의 종료 방지)가 얹혀 있었던 경우다.
            // 소비된 것은 그쪽이고 우리 자리는 아직 맨 위에 있다 — 우리 차례가 아니다.
            if (isSentinel(window.history.state)) return;

            pushedRef.current = false;
            void confirmLeaveUnsaved().then((ok) => {
                if (!ok) {
                    window.history.pushState({ [BACK_SENTINEL]: true }, '');
                    pushedRef.current = true;
                    return;
                }
                skipRef.current = true;
                window.history.back();
            });
        };
        window.addEventListener('popstate', onPopState);
        return () => window.removeEventListener('popstate', onPopState);
    }, []);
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
