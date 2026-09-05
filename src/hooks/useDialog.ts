/**
 * useDialog — 모달 접근성 동작(포커스 트랩·Escape·포커스 복원·배경 스크롤 잠금)
 *
 * 원래 이 로직은 common/Modal.tsx 안에만 있었다. 그런데 저장소에는 그 프리미티브를
 * 쓰지 않고 `fixed inset-0` 로 직접 그린 모달이 13개 파일에 남아 있었고, 그것들은
 * **role="dialog" 도 Escape 도 없었다**(2026-09-05 2차 감사 W9 실측). 스크린 리더는
 * 그 안을 그냥 페이지의 일부로 읽고, 키보드 사용자는 Esc 로 빠져나오지 못하며,
 * Tab 이 뒤 배경으로 새어 나간다.
 *
 * 마크업을 Modal 로 갈아끼우지 않고 **동작만 옮겨 붙일 수 있게** 훅으로 분리한다.
 * 13개는 배경 색·z-index·애니메이션이 제각각이라 프리미티브로 바꾸면 눈에 보이는
 * 디자인이 바뀐다 — 이번 작업의 목표는 접근성이지 디자인 통일이 아니다.
 *
 * Modal.tsx 도 이 훅을 쓴다. 구현이 두 벌이 되면 한쪽만 고쳐지는 날이 온다.
 */
import { useEffect, useId, useRef, useCallback, type RefObject } from 'react';

export interface UseDialogOptions {
    /** 열림 여부. false 면 아무것도 하지 않는다(리스너도 붙이지 않는다). */
    open: boolean;
    onClose: () => void;
    /** Escape 로 닫기 (기본 true) */
    closeOnEscape?: boolean;
    /** 닫기 동작 비활성 (예: 저장 중). Escape·백드롭·닫기 버튼을 모두 막는다. */
    disableClose?: boolean;
    /** 열릴 때 포커스할 요소. 없으면 첫 입력 → 첫 버튼 순으로 잡는다. */
    initialFocusRef?: RefObject<HTMLElement | null>;
    /** 제목 요소의 id. 넘기지 않으면 훅이 만들어 주고 titleId 로 돌려준다. */
    labelledById?: string;
    /** 본문 설명 문단의 id (확인창 등). */
    describedById?: string;
}

export interface UseDialogResult {
    /** dialog 컨테이너에 펼친다 — ref·role·aria-modal·aria-labelledby 를 담는다. */
    dialogProps: {
        ref: RefObject<HTMLDivElement | null>;
        role: 'dialog';
        'aria-modal': true;
        'aria-labelledby': string | undefined;
        'aria-describedby': string | undefined;
    };
    /** 제목 요소에 붙일 id. labelledById 를 넘겼으면 그 값이 그대로 나온다. */
    titleId: string;
    /** disableClose 를 존중하는 닫기. 백드롭 onClick·닫기 버튼에 그대로 쓴다. */
    requestClose: () => void;
    /** 필요할 때 직접 쓰는 컨테이너 ref (dialogProps.ref 와 같은 것). */
    dialogRef: RefObject<HTMLDivElement | null>;
}

export function useDialog({
    open,
    onClose,
    closeOnEscape = true,
    disableClose = false,
    initialFocusRef,
    labelledById,
    describedById,
}: UseDialogOptions): UseDialogResult {
    const dialogRef = useRef<HTMLDivElement>(null);
    const prevFocusRef = useRef<HTMLElement | null>(null);
    const autoId = useId();
    const titleId = labelledById ?? autoId;

    // 닫기 관련 값은 ref 로 최신값만 들고 간다.
    // requestClose 가 props identity 를 따라 새로 만들어지면 아래 effect 의존성이 매
    // 렌더마다 바뀌어, 입력 도중 자동 포커스가 다시 돈다(실제로 있었던 회귀다).
    const onCloseRef = useRef(onClose);
    const disableCloseRef = useRef(disableClose);
    const closeOnEscapeRef = useRef(closeOnEscape);
    const initialFocusRefRef = useRef(initialFocusRef);
    useEffect(() => {
        onCloseRef.current = onClose;
        disableCloseRef.current = disableClose;
        closeOnEscapeRef.current = closeOnEscape;
        initialFocusRefRef.current = initialFocusRef;
    });

    const requestClose = useCallback(() => {
        if (!disableCloseRef.current) onCloseRef.current();
    }, []);

    // 포커스 트랩: Tab 이 모달 내부에서만 순환
    const handleTrapFocus = useCallback((e: KeyboardEvent) => {
        if (e.key !== 'Tab' || !dialogRef.current) return;
        const nodes = dialogRef.current.querySelectorAll<HTMLElement>(
            'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        // offsetParent 로 보임 여부를 판정하면 두 군데서 틀린다.
        //   · position: fixed 요소는 브라우저에서도 offsetParent 가 null 이라 트랩에서 빠진다.
        //   · jsdom 은 항상 null 이라 테스트에서는 트랩이 통째로 죽는다(검증 불가).
        // 계산된 스타일로 실제로 감춰진 것만 걸러낸다.
        const focusable = Array.from(nodes).filter((el) => {
            if (el.hasAttribute('disabled')) return false;
            const style = window.getComputedStyle(el);
            return style.display !== 'none' && style.visibility !== 'hidden';
        });
        if (focusable.length === 0) return;
        const first = focusable[0]!;
        const last = focusable[focusable.length - 1]!;
        if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
        }
    }, []);

    // 자동 포커스 · 배경 스크롤 잠금 · 포커스 복원.
    // 의존성은 open 하나뿐이어야 한다. props(onClose 등)를 넣으면 부모가 리렌더될 때마다
    // 정리→재실행되면서 입력 도중 포커스가 첫 필드로 튄다(회귀 주의).
    useEffect(() => {
        if (!open) return;
        // 열기 직전 포커스를 저장했다가 닫을 때 복원
        prevFocusRef.current = document.activeElement as HTMLElement | null;

        const focusTimer = setTimeout(() => {
            const root = dialogRef.current;
            if (!root) return;
            // 폼 필드(입력/선택/텍스트영역)를 우선 포커스한다.
            // 헤더 닫기(X) 버튼이 DOM상 먼저 오기 때문에 button 까지 한꺼번에 조회하면
            // 첫 입력 대신 X 버튼이 잡혀, 한글 IME 조합 중 포커스가 X 로 튄다.
            // 필드가 하나도 없을 때만 버튼류로 폴백한다.
            const el =
                initialFocusRefRef.current?.current ??
                root.querySelector<HTMLElement>(
                    'input:not([disabled]), select:not([disabled]), textarea:not([disabled])',
                ) ??
                root.querySelector<HTMLElement>('button:not([disabled])');
            el?.focus();
        }, 50);

        // 배경 스크롤 잠금
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';

        return () => {
            clearTimeout(focusTimer);
            document.body.style.overflow = prevOverflow;
            prevFocusRef.current?.focus?.();
        };
    }, [open]);

    // 키보드 처리(Escape 닫기 · Tab 포커스 트랩)는 포커스 이동과 분리한다.
    useEffect(() => {
        if (!open) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && closeOnEscapeRef.current) {
                requestClose();
                return;
            }
            handleTrapFocus(e);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [open, requestClose, handleTrapFocus]);

    return {
        dialogProps: {
            ref: dialogRef,
            role: 'dialog',
            'aria-modal': true,
            'aria-labelledby': labelledById ?? titleId,
            'aria-describedby': describedById,
        },
        titleId,
        requestClose,
        dialogRef,
    };
}

export default useDialog;
