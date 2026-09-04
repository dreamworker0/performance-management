/**
 * ConfirmModal — 범용 확인/입력 모달
 * - type="confirm": 단순 확인/취소 (삭제, 복원 등)
 * - type="input": 텍스트 입력 + 확인/취소 (폐차 사유 등)
 *
 * 껍데기(포커스 트랩·Escape·백드롭·포커스 복원·스크롤 잠금)는 Modal이 맡는다.
 * 예전에는 트랩과 Escape 핸들러를 여기에 따로 갖고 있었다 — Modal의 것과 거의
 * 같은 코드였고, 스크롤 잠금·포커스 복원은 이쪽에만 빠져 있었다.
 */
import { useState, useEffect, useRef } from 'react';
import Modal from './Modal';

const TITLE_ID = 'confirm-modal-title';
const DESC_ID = 'confirm-modal-desc';

interface Props {
    open: boolean;
    title?: string;
    message?: string;
    type?: 'confirm' | 'input';
    inputLabel?: string;
    inputPlaceholder?: string;
    inputDefault?: string;
    confirmText?: string;
    cancelText?: string;
    confirmColor?: 'primary' | 'danger' | 'warning';
    onConfirm?: (value?: string) => void;
    onCancel?: () => void;
}

export default function ConfirmModal({
    open,
    title,
    message,
    type = 'confirm',
    inputLabel,
    inputPlaceholder = '',
    inputDefault = '',
    confirmText = '확인',
    cancelText = '취소',
    confirmColor = 'primary',
    onConfirm,
    onCancel,
}: Props) {
    const [inputValue, setInputValue] = useState(inputDefault);
    const inputRef = useRef<HTMLInputElement>(null);
    const confirmBtnRef = useRef<HTMLButtonElement>(null);

    // 열릴 때 입력값을 기본값으로 되돌린다. 포커스는 Modal이 initialFocusRef로 옮긴다.
    useEffect(() => {
        if (open) setInputValue(inputDefault);
    }, [open, inputDefault]);

    if (!open) return null;

    const handleConfirm = () => {
        if (type === 'input') {
            onConfirm?.(inputValue);
        } else {
            onConfirm?.();
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') handleConfirm();
    };

    const btnColors = {
        primary: 'btn-primary',
        danger: 'bg-red-500 hover:bg-red-600 text-white dark:bg-red-600 dark:hover:bg-red-700',
        warning: 'bg-amber-500 hover:bg-amber-600 text-white dark:bg-amber-600 dark:hover:bg-amber-700',
    };

    return (
        <Modal
            open={open}
            onClose={() => onCancel?.()}
            // 자체 유리 카드 룩을 쓴다 — 기본 패널 스타일이 함께 붙으면 유틸리티가 이겨서 지워진다.
            variant="bare"
            size="sm"
            className="glass-card p-6"
            labelledById={TITLE_ID}
            describedById={DESC_ID}
            // 확인 타입은 "확인" 버튼에 포커스한다. DOM 순서로는 취소가 먼저라
            // 기본 휴리스틱으로는 Enter 한 번에 확인이 안 된다.
            initialFocusRef={type === 'input' ? inputRef : confirmBtnRef}
        >
            <>
                {title && (
                    <h3 id={TITLE_ID} className="text-lg font-semibold text-surface-900 dark:text-surface-100 mb-2">{title}</h3>
                )}
                {message && (
                    <p id={DESC_ID} className="text-sm text-surface-600 dark:text-surface-300 mb-4 whitespace-pre-line">{message}</p>
                )}
                {type === 'input' && (
                    <div className="mb-4">
                        {inputLabel && <label className="label">{inputLabel}</label>}
                        <input
                            ref={inputRef}
                            type="text"
                            value={inputValue}
                            onChange={e => setInputValue(e.target.value)}
                            onKeyDown={handleKeyDown}
                            className="input"
                            placeholder={inputPlaceholder}
                        />
                    </div>
                )}
                <div className="flex gap-3">
                    {cancelText && <button type="button" onClick={onCancel} className="btn-secondary flex-1">{cancelText}</button>}
                    <button
                        ref={confirmBtnRef}
                        type="button"
                        onClick={handleConfirm}
                        className={`flex-1 px-4 py-2.5 rounded-xl font-medium transition-all ${btnColors[confirmColor] || btnColors.primary}`}
                    >
                        {confirmText}
                    </button>
                </div>
            </>
        </Modal>
    );
}
