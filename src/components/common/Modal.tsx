/**
 * Modal — 접근성 공용 모달 프리미티브
 *
 * ConfirmModal 수준의 접근성(포커스 트랩·role="dialog"·aria-modal·Escape·백드롭 클릭·
 * 포커스 복원·body 스크롤 잠금)을 한 곳에 캡슐화한다. 개별 모달은 헤더(title)만 넘기고
 * 본문/푸터는 children으로 채운다. 스크롤 가능한 본문이 필요하면 children 쪽에서
 * flex-col + overflow-y-auto 구조를 구성한다(dialog가 max-h-[90vh] flex-col 제공).
 */
import { type ReactNode, type RefObject } from 'react';
import { useDialog } from '../../hooks/useDialog';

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
    // 접근성 동작(포커스 트랩·Escape·포커스 복원·스크롤 잠금)은 useDialog 가 갖는다.
    // 프리미티브를 쓰지 않는 레거시 모달 13개도 같은 훅을 붙여서 같은 동작을 얻는다 —
    // 구현이 두 벌이면 한쪽만 고쳐지는 날이 온다.
    const { dialogProps, titleId, requestClose } = useDialog({
        open,
        onClose,
        closeOnEscape,
        disableClose,
        initialFocusRef,
        labelledById,
        describedById,
    });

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
                {...dialogProps}
                // 제목이 없고 labelledById 도 없으면 가리킬 요소가 없다 —
                // 훅의 기본값(자동 id)을 그대로 두면 존재하지 않는 id 를 가리키게 된다.
                aria-labelledby={labelledById ?? (title ? titleId : undefined)}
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
