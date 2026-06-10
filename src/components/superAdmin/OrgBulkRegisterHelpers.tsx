/* eslint-disable react-refresh/only-export-components */
import React, { memo } from 'react';

export type Row = {
    id: string;
    name: string;
    uniqueNumber: string;
    address: string;
    phone: string;
    representativeName: string;
    adminEmail: string;
};

export type ColumnKey = 'name' | 'uniqueNumber' | 'address' | 'phone' | 'representativeName' | 'adminEmail';
export const COLUMN_ORDER: ColumnKey[] = ['name', 'uniqueNumber', 'address', 'phone', 'representativeName', 'adminEmail'];
export const DEFAULT_ROW_COUNT = 20;

export function makeEmptyRow(): Row {
    return {
        id: `row-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        name: '',
        uniqueNumber: '',
        address: '',
        phone: '',
        representativeName: '',
        adminEmail: '',
    };
}

export function makeRows(count: number): Row[] {
    return Array.from({ length: count }, () => makeEmptyRow());
}

/** 고유번호 정규화: 숫자만 남기고 3-2-5 또는 10자리 그대로 */
export function normalizeUniqueNumber(raw: string): string {
    const digits = raw.replace(/\D/g, '');
    if (digits.length === 10) return `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`;
    return raw.trim();
}

/** 전화번호 자동 하이픈 */
export function normalizePhone(raw: string): string {
    const digits = raw.replace(/\D/g, '');
    if (!digits) return '';
    if (digits.length === 11) return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
    if (digits.length === 10) {
        if (digits.startsWith('02')) return `${digits.slice(0, 2)}-${digits.slice(2, 6)}-${digits.slice(6)}`;
        return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
    }
    if (digits.length === 9 && digits.startsWith('02')) {
        return `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`;
    }
    return raw.trim();
}

export interface TableRowProps {
    row: Row;
    idx: number;
    updateCell: (rowId: string, key: ColumnKey, value: string) => void;
    handlePaste: (e: React.ClipboardEvent<HTMLInputElement>, rowIndex: number, colKey: ColumnKey) => void;
    deleteRow: (rowId: string) => void;
}

export const TableRow = memo(({ row, idx, updateCell, handlePaste, deleteRow }: TableRowProps) => {
    return (
        <tr className="border-b border-surface-100 dark:border-surface-800">
            <td className="px-2 py-1.5 text-xs text-surface-500 dark:text-surface-400 tabular-nums">{idx + 1}</td>
            <td className="px-1 py-1">
                <input
                    type="text"
                    value={row.name}
                    onChange={(e) => updateCell(row.id, 'name', e.target.value)}
                    onPaste={(e) => handlePaste(e, idx, 'name')}
                    placeholder="기관명"
                    className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                />
            </td>
            <td className="px-1 py-1">
                <input
                    type="text"
                    value={row.uniqueNumber}
                    onChange={(e) => updateCell(row.id, 'uniqueNumber', e.target.value)}
                    onPaste={(e) => handlePaste(e, idx, 'uniqueNumber')}
                    placeholder="110-82-12345"
                    className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                />
            </td>
            <td className="px-1 py-1">
                <input
                    type="text"
                    value={row.address}
                    onChange={(e) => updateCell(row.id, 'address', e.target.value)}
                    onPaste={(e) => handlePaste(e, idx, 'address')}
                    placeholder="주소"
                    className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                />
            </td>
            <td className="px-1 py-1">
                <input
                    type="text"
                    value={row.phone}
                    onChange={(e) => updateCell(row.id, 'phone', e.target.value)}
                    onPaste={(e) => handlePaste(e, idx, 'phone')}
                    placeholder="02-0000-0000"
                    className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                />
            </td>
            <td className="px-1 py-1">
                <input
                    type="text"
                    value={row.representativeName}
                    onChange={(e) => updateCell(row.id, 'representativeName', e.target.value)}
                    onPaste={(e) => handlePaste(e, idx, 'representativeName')}
                    placeholder="홍길동"
                    className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                />
            </td>
            <td className="px-1 py-1">
                <input
                    type="text"
                    value={row.adminEmail}
                    onChange={(e) => updateCell(row.id, 'adminEmail', e.target.value)}
                    onPaste={(e) => handlePaste(e, idx, 'adminEmail')}
                    placeholder="admin@example.com"
                    className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                />
            </td>
            <td className="px-2 py-1.5 text-center">
                <button
                    type="button"
                    onClick={() => deleteRow(row.id)}
                    className="p-1 text-surface-400 hover:text-red-500 dark:hover:text-red-400 rounded transition-colors"
                    aria-label="행 삭제"
                    title="행 삭제"
                >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6M1 7h22M9 7V4a1 1 0 011-1h4a1 1 0 011 1v3" />
                    </svg>
                </button>
            </td>
        </tr>
    );
});
