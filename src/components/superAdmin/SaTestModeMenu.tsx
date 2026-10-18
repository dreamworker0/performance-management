import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDownIcon } from '../icons';
import { SA_TEST_ROLE_OPTIONS, enterSaTestMode } from '../../lib/saTestMode';

/**
 * 슈퍼관리자 상단 바의 "체험 모드 ▾" 버튼 — 다섯 역할 중 하나를 골라 데모 기관을 둘러본다.
 * 체험은 조회만 된다(서버가 쓰기 요청을 403으로 막는다).
 */
export default function SaTestModeMenu() {
    const [open, setOpen] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
    const menuId = useId();

    // 바깥을 누르면 닫는다.
    useEffect(() => {
        if (!open) return;
        const handleClickOutside = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [open]);

    // 열리면 첫 항목에 포커스 — 키보드로 바로 고를 수 있게.
    useEffect(() => {
        if (open) itemRefs.current[0]?.focus();
    }, [open]);

    const close = () => {
        setOpen(false);
        triggerRef.current?.focus();
    };

    const handleMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        const items = itemRefs.current.filter((el): el is HTMLButtonElement => !!el);
        const index = items.indexOf(document.activeElement as HTMLButtonElement);
        if (e.key === 'Escape') {
            e.preventDefault();
            close();
        } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            items[(index + 1) % items.length]?.focus();
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            items[(index - 1 + items.length) % items.length]?.focus();
        } else if (e.key === 'Home') {
            e.preventDefault();
            items[0]?.focus();
        } else if (e.key === 'End') {
            e.preventDefault();
            items[items.length - 1]?.focus();
        } else if (e.key === 'Tab') {
            setOpen(false);
        }
    };

    return (
        <div className="relative" ref={containerRef}>
            <button
                ref={triggerRef}
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-controls={open ? menuId : undefined}
                className="btn-soft-primary min-h-12 px-3 text-sm"
            >
                체험 모드
                <ChevronDownIcon className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>

            {open && (
                <div
                    id={menuId}
                    role="menu"
                    aria-label="체험할 역할"
                    onKeyDown={handleMenuKeyDown}
                    className="absolute right-0 mt-2 w-64 max-w-[calc(100vw-2rem)] z-40 rounded-xl border border-surface-100 dark:border-surface-700 bg-white dark:bg-surface-900 shadow-lg py-2 animate-fade-in"
                >
                    <p className="px-4 pt-1 pb-2 text-xs text-surface-500 dark:text-surface-400 border-b border-surface-100 dark:border-surface-700">
                        데모 기관을 조회 전용으로 둘러봅니다
                    </p>
                    {SA_TEST_ROLE_OPTIONS.map((option, i) => (
                        <button
                            key={option.role}
                            ref={(el) => { itemRefs.current[i] = el; }}
                            type="button"
                            role="menuitem"
                            tabIndex={-1}
                            onClick={() => enterSaTestMode(option.role)}
                            className="w-full min-h-12 px-4 flex items-center justify-between text-left text-sm text-surface-700 dark:text-surface-200 hover:bg-surface-50 dark:hover:bg-surface-800 focus:bg-surface-50 dark:focus:bg-surface-800 focus:outline-none"
                        >
                            <span className="font-medium">{option.label}</span>
                            <span className="text-xs text-surface-400 dark:text-surface-500">
                                {option.path === '/admin' ? '관리자 화면' : '직원 화면'}
                            </span>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
