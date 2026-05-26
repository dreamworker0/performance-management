/**
 * 단체(기관) 일괄 등록 모달 — 표 입력 + 엑셀 셀 단위 붙여넣기
 *
 * 이용자 일괄 등록 모달(ClientBulkRegisterModal)과 같은 UX로 통일.
 * 열 순서(엑셀 붙여넣기 기준): 기관명 | 고유번호 | 주소 | 전화번호 | 대표자명 | 관리자이메일
 *  - 기관명 필수. 나머지는 비워도 됨.
 *  - createOrganization()이 고유번호 10자리 + 가운데 '82' 패턴이면 자동 승인(approved + inviteCode 생성).
 *    그 외엔 pending 상태로 들어가 슈퍼관리자가 검토.
 */
import { useMemo, useState } from 'react';
import { auth } from '../../lib/firebase';
import { createOrganization } from '../../lib/firestore';
import { useToast } from '../../hooks/useToast';

type Row = {
    id: string;
    name: string;
    uniqueNumber: string;
    address: string;
    phone: string;
    representativeName: string;
    adminEmail: string;
};

type ColumnKey = 'name' | 'uniqueNumber' | 'address' | 'phone' | 'representativeName' | 'adminEmail';
const COLUMN_ORDER: ColumnKey[] = ['name', 'uniqueNumber', 'address', 'phone', 'representativeName', 'adminEmail'];
const DEFAULT_ROW_COUNT = 20;

interface Props {
    open: boolean;
    onClose: () => void;
    /** 등록 완료 후 부모 목록을 새로고침할 콜백 */
    onCreated: () => void;
}

function makeEmptyRow(): Row {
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

function makeRows(count: number): Row[] {
    return Array.from({ length: count }, () => makeEmptyRow());
}

/** 고유번호 정규화: 숫자만 남기고 3-2-5 또는 10자리 그대로 */
function normalizeUniqueNumber(raw: string): string {
    const digits = raw.replace(/\D/g, '');
    if (digits.length === 10) return `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`;
    return raw.trim();
}

/** 전화번호 자동 하이픈 */
function normalizePhone(raw: string): string {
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

export default function OrgBulkRegisterModal({ open, onClose, onCreated }: Props) {
    const [rows, setRows] = useState<Row[]>(() => makeRows(DEFAULT_ROW_COUNT));
    const [saving, setSaving] = useState(false);
    const { showToast } = useToast();

    const savableCount = useMemo(() => rows.filter((r) => r.name.trim()).length, [rows]);

    if (!open) return null;

    const updateCell = (rowId: string, key: ColumnKey, value: string) => {
        setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, [key]: value } : r)));
    };

    const deleteRow = (rowId: string) => {
        setRows((prev) => (prev.length <= 1 ? [makeEmptyRow()] : prev.filter((r) => r.id !== rowId)));
    };

    const addRows = (count = 5) => {
        setRows((prev) => [...prev, ...makeRows(count)]);
    };

    /** 엑셀 셀에서 Ctrl+V 시 다중 셀 자동 분배. 단일 셀 paste는 기본 동작에 맡김. */
    const handlePaste = (
        e: React.ClipboardEvent<HTMLInputElement>,
        rowIndex: number,
        colKey: ColumnKey,
    ) => {
        const text = e.clipboardData.getData('text');
        if (!text || (!text.includes('\t') && !text.includes('\n'))) return;

        e.preventDefault();
        const rawLines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
        const lines = rawLines[rawLines.length - 1] === '' ? rawLines.slice(0, -1) : rawLines;
        const delimiter = text.includes('\t') ? '\t' : ',';
        const grid = lines.map((line) => line.split(delimiter));
        const startColIdx = COLUMN_ORDER.indexOf(colKey);

        setRows((prev) => {
            const needed = rowIndex + grid.length;
            const extended = prev.length < needed ? [...prev, ...makeRows(needed - prev.length)] : [...prev];

            grid.forEach((cells, rOffset) => {
                const targetRowIdx = rowIndex + rOffset;
                cells.forEach((rawCell, cOffset) => {
                    const targetColIdx = startColIdx + cOffset;
                    if (targetColIdx >= COLUMN_ORDER.length) return;
                    const targetCol = COLUMN_ORDER[targetColIdx];
                    const cell = rawCell.trim();

                    let value: string = cell;
                    if (targetCol === 'phone') value = normalizePhone(cell);
                    else if (targetCol === 'uniqueNumber') value = normalizeUniqueNumber(cell);

                    extended[targetRowIdx] = { ...extended[targetRowIdx], [targetCol]: value };
                });
            });

            return extended;
        });
    };

    const handleClose = () => {
        if (saving) return;
        setRows(makeRows(DEFAULT_ROW_COUNT));
        onClose();
    };

    const handleSubmit = async () => {
        const targets = rows.filter((r) => r.name.trim());
        if (targets.length === 0) {
            showToast('등록할 행이 없습니다. 기관명은 필수입니다.', 'error');
            return;
        }

        const uid = auth.currentUser?.uid;
        const email = auth.currentUser?.email ?? undefined;
        if (!uid) {
            showToast('로그인 정보가 없어 등록할 수 없습니다.', 'error');
            return;
        }

        setSaving(true);
        let successCount = 0;
        const failed: { row: number; name: string; reason: string }[] = [];

        for (let i = 0; i < targets.length; i++) {
            const r = targets[i];
            try {
                await createOrganization({
                    name: r.name.trim(),
                    uniqueNumber: r.uniqueNumber.trim() || undefined,
                    address: r.address.trim() || undefined,
                    phone: r.phone.trim() || undefined,
                    representativeName: r.representativeName.trim() || undefined,
                    adminEmail: r.adminEmail.trim() || undefined,
                    applicantUid: uid,
                    applicantEmail: email,
                });
                successCount += 1;
            } catch (err) {
                failed.push({
                    row: i + 1,
                    name: r.name.trim(),
                    reason: err instanceof Error ? err.message : '등록 실패',
                });
            }
        }

        setSaving(false);

        if (failed.length === 0) {
            showToast(`${successCount}개 기관 일괄 등록 완료`, 'success');
        } else if (successCount > 0) {
            showToast(`등록 ${successCount}건 · 실패 ${failed.length}건 — 첫 실패: 행 ${failed[0].row} "${failed[0].name}"`, 'error');
        } else {
            showToast(`전부 실패했습니다. 첫 행 "${failed[0].name}": ${failed[0].reason}`, 'error');
        }

        onCreated();
        if (failed.length === 0) {
            setRows(makeRows(DEFAULT_ROW_COUNT));
            onClose();
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" onClick={handleClose}>
            <div
                className="bg-white dark:bg-surface-900 rounded-lg w-full max-w-6xl max-h-[90vh] flex flex-col border border-surface-200 dark:border-surface-700"
                onClick={(e) => e.stopPropagation()}
            >
                {/* 헤더 */}
                <div className="flex items-center justify-between px-5 py-3.5 border-b border-surface-200 dark:border-surface-700">
                    <h2 className="text-base font-semibold text-surface-900 dark:text-surface-100 flex items-center gap-1.5">
                        <svg className="w-5 h-5 text-primary-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                        </svg>
                        단체 일괄 등록
                        <span className="text-xs font-normal text-surface-500">· 엑셀 붙여넣기 지원</span>
                    </h2>
                    <button
                        type="button"
                        onClick={handleClose}
                        className="p-1.5 rounded text-surface-400 hover:text-surface-600 hover:bg-surface-100 dark:hover:text-surface-300 dark:hover:bg-surface-800"
                        aria-label="닫기"
                    >
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>

                {/* 가이드 */}
                <div className="px-5 pt-4">
                    <div className="border border-primary-200 dark:border-primary-900/50 bg-primary-50/60 dark:bg-primary-950/20 rounded-md px-4 py-3 text-xs text-surface-700 dark:text-surface-300 space-y-1.5">
                        <p className="flex items-center gap-1.5 font-semibold text-surface-900 dark:text-surface-100">
                            <svg className="w-4 h-4 text-primary-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            엑셀(스프레드시트) 복사/붙여넣기 가이드
                        </p>
                        <p>
                            1. 엑셀에서 <strong>기관명 · 고유번호 · 주소 · 전화번호 · 대표자명 · 관리자이메일</strong> 순서로 작성한 뒤 복사하세요.
                        </p>
                        <p>
                            2. 아래 표의 입력칸(기관명 부분 등)을 클릭한 뒤 <strong>Ctrl + V</strong>를 누르면 일괄 입력됩니다.
                        </p>
                        <p>
                            3. 기관명이 입력된 행만 저장됩니다. 고유번호 10자리(예: 110-82-12345)면 비영리법인으로 자동 승인되고, 그 외에는 대기 상태로 들어갑니다.
                        </p>
                    </div>
                </div>

                {/* 표 */}
                <div className="flex-1 overflow-auto px-5 mt-4">
                    <table className="w-full text-sm border-collapse">
                        <thead className="sticky top-0 bg-surface-50 dark:bg-surface-800/80 backdrop-blur">
                            <tr className="border-b border-surface-200 dark:border-surface-700">
                                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2 w-12">No</th>
                                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2">
                                    기관명 <span className="text-red-500">*</span>
                                </th>
                                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2 w-40">고유번호</th>
                                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2">주소</th>
                                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2 w-40">전화번호</th>
                                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2 w-32">대표자명</th>
                                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2 w-48">관리자이메일</th>
                                <th className="text-center text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2 w-12">삭제</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row, idx) => (
                                <tr key={row.id} className="border-b border-surface-100 dark:border-surface-800">
                                    <td className="px-2 py-1.5 text-xs text-surface-500 dark:text-surface-400 tabular-nums">{idx + 1}</td>
                                    <td className="px-1 py-1">
                                        <input
                                            type="text"
                                            value={row.name}
                                            onChange={(e) => updateCell(row.id, 'name', e.target.value)}
                                            onPaste={(e) => handlePaste(e, idx, 'name')}
                                            placeholder="기관명"
                                            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-none focus:border-primary-500"
                                        />
                                    </td>
                                    <td className="px-1 py-1">
                                        <input
                                            type="text"
                                            value={row.uniqueNumber}
                                            onChange={(e) => updateCell(row.id, 'uniqueNumber', e.target.value)}
                                            onPaste={(e) => handlePaste(e, idx, 'uniqueNumber')}
                                            placeholder="110-82-12345"
                                            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-none focus:border-primary-500"
                                        />
                                    </td>
                                    <td className="px-1 py-1">
                                        <input
                                            type="text"
                                            value={row.address}
                                            onChange={(e) => updateCell(row.id, 'address', e.target.value)}
                                            onPaste={(e) => handlePaste(e, idx, 'address')}
                                            placeholder="주소"
                                            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-none focus:border-primary-500"
                                        />
                                    </td>
                                    <td className="px-1 py-1">
                                        <input
                                            type="text"
                                            value={row.phone}
                                            onChange={(e) => updateCell(row.id, 'phone', e.target.value)}
                                            onPaste={(e) => handlePaste(e, idx, 'phone')}
                                            placeholder="02-0000-0000"
                                            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-none focus:border-primary-500"
                                        />
                                    </td>
                                    <td className="px-1 py-1">
                                        <input
                                            type="text"
                                            value={row.representativeName}
                                            onChange={(e) => updateCell(row.id, 'representativeName', e.target.value)}
                                            onPaste={(e) => handlePaste(e, idx, 'representativeName')}
                                            placeholder="홍길동"
                                            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-none focus:border-primary-500"
                                        />
                                    </td>
                                    <td className="px-1 py-1">
                                        <input
                                            type="text"
                                            value={row.adminEmail}
                                            onChange={(e) => updateCell(row.id, 'adminEmail', e.target.value)}
                                            onPaste={(e) => handlePaste(e, idx, 'adminEmail')}
                                            placeholder="admin@example.com"
                                            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-none focus:border-primary-500"
                                        />
                                    </td>
                                    <td className="px-2 py-1.5 text-center">
                                        <button
                                            type="button"
                                            onClick={() => deleteRow(row.id)}
                                            className="p-1 text-surface-400 hover:text-red-500 dark:hover:text-red-400 rounded"
                                            aria-label="행 삭제"
                                            title="행 삭제"
                                        >
                                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6M1 7h22M9 7V4a1 1 0 011-1h4a1 1 0 011 1v3" />
                                            </svg>
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>

                    {/* 행 추가 */}
                    <div className="py-3">
                        <button
                            type="button"
                            onClick={() => addRows(5)}
                            className="inline-flex items-center gap-1 text-xs text-surface-600 dark:text-surface-400 hover:text-primary-600 dark:hover:text-primary-400"
                        >
                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.5v15m7.5-7.5h-15" />
                            </svg>
                            입력 칸 5개 추가
                        </button>
                    </div>
                </div>

                {/* 푸터 */}
                <div className="flex items-center justify-between px-5 py-3.5 border-t border-surface-200 dark:border-surface-700 bg-surface-50/50 dark:bg-surface-800/30">
                    <p className="text-xs text-surface-600 dark:text-surface-400">
                        저장 가능 <span className="font-semibold text-surface-900 dark:text-surface-100">{savableCount}건</span>
                        <span className="text-surface-400 dark:text-surface-500"> · 기관명 필수</span>
                    </p>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={handleClose}
                            disabled={saving}
                            className="px-4 py-2 text-sm font-medium rounded border border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-800 disabled:opacity-50"
                        >
                            취소
                        </button>
                        <button
                            type="button"
                            onClick={handleSubmit}
                            disabled={saving || savableCount === 0}
                            className="inline-flex items-center gap-1.5 px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:bg-surface-300 dark:disabled:bg-surface-700 disabled:text-surface-500 text-white text-sm font-medium rounded"
                        >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                            </svg>
                            {saving ? '저장 중…' : `일괄 저장${savableCount > 0 ? ` (${savableCount}건)` : ''}`}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
