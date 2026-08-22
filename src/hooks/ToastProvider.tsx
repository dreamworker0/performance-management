import { ReactNode } from 'react';
import { useToastStore, type ToastItem } from '../store/useToastStore';

export function ToastProviderWrapper({ children }: { children: ReactNode }) {
    const toasts = useToastStore(state => state.toasts);
    const removeToast = useToastStore(state => state.removeToast);

    const handleAction = (toast: ToastItem) => {
        removeToast(toast.id);
        if (toast.onAction) toast.onAction();
    };

    return (
        <>
            {children}
            {/* 토스트 렌더링.
                컨테이너는 토스트가 없어도 항상 렌더한다 — 스크린 리더는 live region이
                "미리 존재하는" 상태에서 내용이 삽입될 때만 읽어 준다. 조건부로 컨테이너째
                나타나면 알림이 아무에게도 전달되지 않는다.
                role="status" + aria-live="polite": 진행 중인 낭독을 끊지 않고 이어서 읽는다. */}
            <div
                role="status"
                aria-live="polite"
                aria-atomic="false"
                className="fixed right-4 z-[9999] flex flex-col gap-2 max-w-sm pointer-events-none empty:hidden"
                style={{ top: 'calc(1rem + env(safe-area-inset-top, 0px))' }}
            >
                {toasts.map(toast => (
                    <div
                        key={toast.id}
                        className={`
                            px-4 py-3 rounded-lg shadow-lg text-white text-sm font-medium
                            animate-slide-in flex items-center gap-2 pointer-events-auto
                            ${toast.type === 'error' ? 'bg-red-500' :
                                toast.type === 'success' ? 'bg-green-500' :
                                    toast.type === 'warning' ? 'bg-yellow-500 text-gray-900' :
                                        'bg-blue-500'}
                        `}
                    >
                        <span className="shrink-0">
                            {toast.type === 'error' ? '❌' :
                                toast.type === 'success' ? '✅' :
                                    toast.type === 'warning' ? '⚠️' : 'ℹ️'}
                        </span>
                        <span className="flex-1 cursor-pointer" onClick={() => removeToast(toast.id)}>
                            {toast.message}
                        </span>
                        {toast.actionLabel && (
                            <button
                                onClick={() => handleAction(toast)}
                                className={`
                                    shrink-0 px-2 py-1 rounded text-xs font-bold
                                    transition-colors duration-150
                                    ${toast.type === 'warning'
                                        ? 'bg-gray-800 text-white hover:bg-gray-700'
                                        : 'bg-white/20 hover:bg-white/30'}
                                `}
                            >
                                {toast.actionLabel}
                            </button>
                        )}
                    </div>
                ))}
            </div>
        </>
    );
}
