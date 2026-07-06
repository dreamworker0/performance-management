import { useState, useCallback, useMemo } from 'react';
import { auth } from '../../../lib/firebase';
import { createOrganization } from '../../../lib/api/organizations';
import { useToast } from '../../../hooks/useToast';
import {
    Row,
    ColumnKey,
    COLUMN_ORDER,
    DEFAULT_ROW_COUNT,
    makeEmptyRow,
    makeRows,
    normalizePhone,
    normalizeUniqueNumber,
} from '../OrgBulkRegisterHelpers';

interface UseOrgBulkRegisterProps {
    onClose: () => void;
    onCreated: () => void;
}

export function useOrgBulkRegister({ onClose, onCreated }: UseOrgBulkRegisterProps) {
    const [rows, setRows] = useState<Row[]>(() => makeRows(DEFAULT_ROW_COUNT));
    const [saving, setSaving] = useState(false);
    const { showToast } = useToast();

    const savableCount = useMemo(() => rows.filter((r) => r.name.trim()).length, [rows]);

    const updateCell = useCallback((rowId: string, key: ColumnKey, value: string) => {
        setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, [key]: value } : r)));
    }, []);

    const deleteRow = useCallback((rowId: string) => {
        setRows((prev) => (prev.length <= 1 ? [makeEmptyRow()] : prev.filter((r) => r.id !== rowId)));
    }, []);

    const addRows = useCallback((count = 5) => {
        setRows((prev) => [...prev, ...makeRows(count)]);
    }, []);

    const handlePaste = useCallback((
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
    }, []);

    const handleClose = useCallback(() => {
        if (saving) return;
        setRows(makeRows(DEFAULT_ROW_COUNT));
        onClose();
    }, [saving, onClose]);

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
                // 서버(POST /organizations)가 승인 상태 생성 + 초대코드 발급 + FS 미러를 처리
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

    return {
        rows,
        saving,
        savableCount,
        updateCell,
        deleteRow,
        addRows,
        handlePaste,
        handleClose,
        handleSubmit,
    };
}
