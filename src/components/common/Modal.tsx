/**
 * Modal — 접근성 공용 모달 프리미티브
 *
 * ConfirmModal 수준의 접근성(포커스 트랩·role="dialog"·aria-modal·Escape·백드롭 클릭·
 * 포커스 복원·body 스크롤 잠금)을 한 곳에 캡슐화한다. 개별 모달은 헤더(title)만 넘기고
 * 본문/푸터는 children으로 채운다. 스크롤 가능한 본문이 필요하면 children 쪽에서
 * flex-col + overflow-y-auto 구조를 구성한다(dialog가 max-h-[90vh] flex-col 제공).
 */
import { useEffect, useId, useRef, useCallback, type ReactNode, type RefObject } from 'react';

interface ModalProps {
    open: boolean;
    onClose: () => void;
    /** 헤더 제목. 지정하면 헤더(제목+닫기 버튼)를 렌더하고 aria-labelledby로 연결한다. */
    title?: ReactNode;
    /** Tailwind의 max-w-* 이름과 1:1로 대응한다(size="3xl" → max-w-3xl). */
    size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl' | '5xl' | '6xl' | '7xl';
    /** 백드롭 클릭으로 닫기 (기본 true) */
    closeOnBackdrop?: boolean;
    /** Escape로 닫기 (기본 true) */
    closeOnEscape?: boolean;
    /** 닫기 동작 비활성 (예: 저장 중). 백드롭·Escape·닫기(X) 모두 막는다. */
    disableClose?: boolean;
    /**
     * 커스텀 aria-labelledby id. title 없이 children에서 직접 헤더를 그리는 모달
     * (예: 색이 다른 헤더)이 제목을 연결할 때 쓴다.
     */
    labelledById?: string;
    /** aria-describedby id — 본문 설명 문단을 가진 모달(확인창 등)이 쓴다. */
    describedById?: string;
    /**
     * 열릴 때 포커스할 요소. 지정하면 기본 휴리스틱(첫 입력 → 첫 버튼)을 건너뛴다.
     * DOM 순서가 원하는 포커스 순서와 다를 때만 쓴다(예: 취소가 확인보다 앞에 있는 확인창).
     */
    initialFocusRef?: RefObject<HTMLElement | null>;
    /**
     * 'bare'는 기본 패널 스타일(배경·모서리·그림자·max-h·flex)을 붙이지 않는다.
     * 자체 룩(glass-card 등)을 쓰는 모달용 — 유틸리티가 이겨서 룩이 지워지는 것을 막는다.
     */
    variant?: 'panel' | 'bare';
    /** 모바일에서 화면 아래에 붙는 시트로 띄운다(데스크톱은 그대로 가운데 정렬). */
    sheetOnMobile?: boolean;
    children: ReactNode;
    /** dialog 컨테이너 추가 클래스 */
    className?: string;
}

// Tailwind가 클래스명을 정적으로 스캔하므로 문자열을 조립하지 않고 전부 적는다.
// 키와 값의 이름이 어긋나면(예전에 xl → max-w-2xl였다) 호출부에서 매번 표를 확인해야 한다.
const SIZE: Record<NonNullable<ModalProps['size']>, string> = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl',
    '3xl': 'max-w-3xl',
    '4xl': 'max-w-4xl',
    '5xl': 'max-w-5xl',
    '6xl': 'max-w-6xl',
    '7xl': 'max-w-7xl',
};

export default function Modal({
    open,
    onClose,
    title,
    size = '2xl',
    closeOnBackdrop = true,
    closeOnEscape = true,
    disableClose = false,
    labelledById,
    describedById,
    initialFocusRef,
    variant = 'panel',
    sheetOnMobile = false,
    children,
    className,
}: ModalProps) {
    const dialogRef = useRef<HTMLDivElement>(null);
    const prevFocusRef = useRef<HTMLElement | null>(null);
    const autoId = useId();
    const titleId = labelledById ?? autoId;

    // 닫기 관련 props는 ref로 최신값만 들고 간다.
    // requestClose가 props identity에 따라 새로 만들어지면 아래 effect들의 의존성이
    // 매 렌더마다 바뀌어, 입력 도중 자동 포커스가 다시 돌아버린다.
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

    // 포커스 트랩: Tab이 모달 내부에서만 순환
    const handleTrapFocus = useCallback((e: KeyboardEvent) => {
        if (e.key !== 'Tab' || !dialogRef.current) return;
        const nodes = dialogRef.current.querySelectorAll<HTMLElement>(
            'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        // offsetParent로 보임 여부를 판정하면 두 군데서 틀린다.
        //   · position: fixed 요소는 브라우저에서도 offsetParent가 null이라 트랩에서 빠진다.
        //   · jsdom은 항상 null이라 테스트에서는 트랩이 통째로 죽는다(검증 불가).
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
            // 헤더 닫기(X) 버튼이 DOM상 먼저 오기 때문에 button까지 한꺼번에 조회하면
            // 첫 입력 대신 X 버튼이 잡혀, 한글 IME 조합 중 포커스가 X로 튄다.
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

    if (!open) return null;

    return (
        <div
            className={`fixed inset-0 z-50 flex justify-center bg-black/50 ${
                sheetOnMobile ? 'items-end sm:items-center sm:p-4' : 'items-center p-4'
            }`}
            role="presentation"
            onClick={() => { if (closeOnBackdrop) requestClose(); }}
        >
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={labelledById ?? (title ? titleId : undefined)}
                aria-describedby={describedById}
                className={`w-full ${SIZE[size]} animate-scale-in ${
                    variant === 'panel'
                        ? `bg-white dark:bg-surface-900 shadow-xl max-h-[90vh] overflow-hidden flex flex-col ${
                              sheetOnMobile ? 'rounded-t-2xl sm:rounded-lg' : 'rounded-lg'
                          }`
                        : ''
                } ${className ?? ''}`}
                onClick={(e) => e.stopPropagation()}
            >
                {title && (
                    <div className="flex items-center justify-between px-5 py-3 border-b border-surface-200 dark:border-surface-700 shrink-0">
                        <h2 id={titleId} className="text-base font-semibold text-surface-900 dark:text-surface-100">
                            {title}
                        </h2>
                        <button
                            type="button"
                            onClick={requestClose}
                            disabled={disableClose}
                            aria-label="닫기"
                            className="text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 disabled:opacity-50 text-xl leading-none"
                        >
                            ×
                        </button>
                    </div>
                )}
                {children}
            </div>
        </div>
    );
}
