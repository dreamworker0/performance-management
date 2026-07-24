// 이용자 일괄 업로드 상태머신.
// 4단계 흐름: upload(엑셀 파싱+미리보기) → preview(행별 결정) → confirm(서버 등록) → result.
// 모달 표시는 호출 컴포넌트가 담당하고, 본 훅은 상태와 단계 전환 핸들러만 노출한다.

import { useRef, useState, useCallback } from 'react';
import toast from 'react-hot-toast';
// xlsx는 사용 시점에 동적 import한다(초기 번들에서 제외 — excelExport.ts 패턴).
import {
  previewBulkClients,
  bulkCreateClients,
  type BulkClientRow,
  type BulkPreviewResult,
  type BulkCreateResult,
} from '../lib/api/clients';
import { formatPhoneNumber } from './useOrgApplication';
import { parseGender, parseBirthDate, mergeRowsForGroup, ID_COLUMN_HEADER } from './utils/clientBulkParse';
import type { ClientExtraFieldDef } from '../types/client';

export type BulkStep = 'upload' | 'preview' | 'result';

// 자동 분할 전송 중 진행 상황 (예: 1200/1900).
export interface BulkProgressState {
  done: number;
  total: number;
}

export interface UseClientBulkUploadOptions {
  /** 업로드 성공(등록 1건 이상) 시 호출 — 일반적으로 목록 새로고침에 쓴다. */
  onSuccess: () => Promise<void> | void;
  /** 기관 커스텀 필드 정의 — 엑셀의 라벨 열을 읽어 extraValues로 매핑한다. */
  extraFields?: ClientExtraFieldDef[];
}

export interface UseClientBulkUploadResult {
  // 모달 표시
  showBulk: boolean;
  setShowBulk: (open: boolean) => void;
  // 진행 단계 + 상태
  bulkStep: BulkStep;
  setBulkStep: (step: BulkStep) => void;
  bulkUploading: boolean;
  bulkSubmitting: boolean;
  /** 자동 분할 전송 진행 상황. 분할이 없거나 진행 중이 아니면 null. */
  bulkProgress: BulkProgressState | null;
  bulkRows: BulkClientRow[];
  bulkPreview: BulkPreviewResult | null;
  bulkResult: BulkCreateResult | null;
  // 행별 결정
  dbDecisions: Record<number, 'skip' | 'updateExisting' | 'create'>;
  setDbDecisions: React.Dispatch<
    React.SetStateAction<Record<number, 'skip' | 'updateExisting' | 'create'>>
  >;
  groupDecisions: Record<
    number,
    { action: 'pickOne' | 'merge' | 'separate'; representativeIndex: number }
  >;
  setGroupDecisions: React.Dispatch<
    React.SetStateAction<
      Record<number, { action: 'pickOne' | 'merge' | 'separate'; representativeIndex: number }>
    >
  >;
  // 파일 입력 ref + 핸들러
  fileInputRef: React.MutableRefObject<HTMLInputElement | null>;
  resetBulk: () => void;
  handleBulkUpload: (file: File) => Promise<void>;
  handleBulkConfirm: () => Promise<void>;
}

export function useClientBulkUpload(
  opts: UseClientBulkUploadOptions,
): UseClientBulkUploadResult {
  const { onSuccess, extraFields = [] } = opts;

  const [showBulk, setShowBulk] = useState(false);
  const [bulkStep, setBulkStep] = useState<BulkStep>('upload');
  const [bulkUploading, setBulkUploading] = useState(false);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<BulkProgressState | null>(null);
  const [bulkRows, setBulkRows] = useState<BulkClientRow[]>([]);
  const [bulkPreview, setBulkPreview] = useState<BulkPreviewResult | null>(null);
  const [bulkResult, setBulkResult] = useState<BulkCreateResult | null>(null);
  const [dbDecisions, setDbDecisions] = useState<
    Record<number, 'skip' | 'updateExisting' | 'create'>
  >({});
  const [groupDecisions, setGroupDecisions] = useState<
    Record<number, { action: 'pickOne' | 'merge' | 'separate'; representativeIndex: number }>
  >({});
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const resetBulk = useCallback(() => {
    setBulkStep('upload');
    setBulkUploading(false);
    setBulkSubmitting(false);
    setBulkProgress(null);
    setBulkRows([]);
    setBulkPreview(null);
    setBulkResult(null);
    setDbDecisions({});
    setGroupDecisions({});
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, []);

  const handleBulkUpload = useCallback(async (file: File) => {
    console.log('[bulk upload] start', { name: file.name, size: file.size, type: file.type });
    setBulkUploading(true);
    setBulkResult(null);
    setBulkPreview(null);
    setDbDecisions({});
    setGroupDecisions({});
    try {
      const buf = await file.arrayBuffer();
      const XLSX = await import('xlsx');
      const wb = XLSX.read(buf, { type: 'array', cellDates: true });
      const ws = wb.Sheets[wb.SheetNames[0] ?? ''];
      if (!ws) throw new Error('시트를 찾을 수 없습니다.');
      const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
        defval: '',
        raw: false,
      });
      // 생년월일은 표시 형식에 영향을 받지 않게 raw로도 한 번 더 받는다.
      // cellDates: true와 함께 쓰면 Date 객체 또는 Excel serial이 들어오고, parseBirthDate가 처리.
      const jsonRaw = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
        defval: '',
        raw: true,
      });
      console.log('[bulk upload] sheet parsed', {
        sheetName: wb.SheetNames[0],
        rowsRaw: json.length,
        headers: json[0] ? Object.keys(json[0]) : [],
      });

      const rows: BulkClientRow[] = [];
      for (let i = 0; i < json.length; i++) {
        const r = json[i]!;
        const rRaw = jsonRaw[i];
        const name = String(r['이름'] ?? '').trim();
        if (!name) continue;
        // 다운로드 시 심은 고유 식별자. 있으면 서버가 이 이용자로 정확히 매칭한다.
        const clientId = String(r[ID_COLUMN_HEADER] ?? '').trim();
        const clientNumber = String(r['이용자번호'] ?? '').trim();
        const phone = formatPhoneNumber(String(r['연락처'] ?? '').trim());
        const address = String(r['주소'] ?? '').trim();
        const adminDistrictName = String(r['행정동'] ?? '').trim();
        const incomeBracketName = String(r['소득구분'] ?? '').trim();
        const note = String(r['메모'] ?? '').trim();

        const birthRaw = rRaw?.['생년월일'];
        const birthDate = parseBirthDate(birthRaw) ?? parseBirthDate(r['생년월일']);

        // 기관 커스텀 필드: 엑셀의 라벨 열을 읽어 key로 매핑. 빈 값은 제외.
        // 타입 검증·옵션 일치는 서버 normalizeExtraValues가 최종 처리.
        let extraValues: Record<string, string | number> | null = null;
        for (const def of extraFields) {
          const raw = r[def.label];
          if (raw === undefined || raw === null || String(raw).trim() === '') continue;
          const s = String(raw).trim();
          const value = def.type === 'number' ? Number(s) : s;
          if (def.type === 'number' && !Number.isFinite(value as number)) continue;
          (extraValues ??= {})[def.key] = value;
        }

        rows.push({
          name,
          clientId: clientId || undefined,
          clientNumber: clientNumber || undefined,
          gender: parseGender(String(r['성별'] ?? '')),
          birthDate,
          phone: phone || null,
          address: address || null,
          adminDistrictName: adminDistrictName || null,
          incomeBracketName: incomeBracketName || null,
          note: note || null,
          extraValues,
        });
      }

      if (rows.length === 0) {
        console.warn('[bulk upload] no valid rows', { rawCount: json.length, sample: json[0] });
        toast.error('업로드할 유효한 행이 없습니다. "이름" 열 헤더와 값을 확인해주세요.');
        return;
      }

      console.log('[bulk upload] preview request', { rows: rows.length });
      // 400명 초과 파일은 자동 분할되므로, 분할이 실제로 일어날 때만 진행률을 표시한다.
      const preview = await previewBulkClients(
        rows,
        rows.length > 400 ? (d, t) => setBulkProgress({ done: d, total: t }) : undefined,
      );
      console.log('[bulk upload] preview response', preview);

      // 고유번호(kind='id')로 식별된 행은 다운로드해서 고친 게 명확하므로 기본 'updateExisting'.
      // 이름·생년월일·연락처로만 추정된 매칭(exact/similar)은 안전하게 'skip'.
      const initDb: Record<number, 'skip' | 'updateExisting' | 'create'> = {};
      preview.rows.forEach((p) => {
        if (p.dbMatch) initDb[p.index] = p.dbMatch.kind === 'id' ? 'updateExisting' : 'skip';
      });
      const initGroups: Record<
        number,
        { action: 'pickOne' | 'merge' | 'separate'; representativeIndex: number }
      > = {};
      preview.intraGroups.forEach((g) => {
        initGroups[g.groupId] = {
          action: 'pickOne',
          representativeIndex: g.rowIndexes[0] ?? 0,
        };
      });

      setBulkRows(rows);
      setBulkPreview(preview);
      setDbDecisions(initDb);
      setGroupDecisions(initGroups);
      setBulkStep('preview');
    } catch (err) {
      console.error('[bulk upload] failed', err);
      toast.error(err instanceof Error ? err.message : '엑셀 처리에 실패했습니다.');
    } finally {
      setBulkUploading(false);
      setBulkProgress(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }, [extraFields]);

  const handleBulkConfirm = useCallback(async () => {
    if (!bulkPreview) return;
    setBulkSubmitting(true);
    try {
      const rowGroupId = new Map<number, number>();
      bulkPreview.rows.forEach((p) => {
        if (p.intraDuplicateGroupId !== undefined) rowGroupId.set(p.index, p.intraDuplicateGroupId);
      });

      const finalRows: BulkClientRow[] = [];
      const handledByGroup = new Set<number>();

      for (let i = 0; i < bulkRows.length; i++) {
        const row = bulkRows[i];
        if (!row) continue;

        const gid = rowGroupId.get(i);
        if (gid !== undefined) {
          if (handledByGroup.has(gid)) continue;
          handledByGroup.add(gid);

          const decision = groupDecisions[gid];
          const memberIdxs =
            bulkPreview.intraGroups.find((g) => g.groupId === gid)?.rowIndexes ?? [i];
          if (!decision || decision.action === 'pickOne') {
            const repIdx = decision?.representativeIndex ?? memberIdxs[0]!;
            const repRow = bulkRows[repIdx];
            if (!repRow) continue;
            finalRows.push(buildFinalRow(repIdx, repRow));
          } else if (decision.action === 'merge') {
            const repIdx = decision.representativeIndex;
            const merged = mergeRowsForGroup(repIdx, memberIdxs, bulkRows);
            finalRows.push(buildFinalRow(repIdx, merged));
          } else {
            // 'separate' — 모두 별개로 (각각 dbDecisions 적용)
            for (const idx of memberIdxs) {
              const r = bulkRows[idx];
              if (!r) continue;
              finalRows.push(buildFinalRow(idx, r));
            }
          }
        } else {
          finalRows.push(buildFinalRow(i, row));
        }
      }

      function buildFinalRow(idx: number, base: BulkClientRow): BulkClientRow {
        const preview = bulkPreview!.rows.find((p) => p.index === idx);
        const decision = dbDecisions[idx];
        if (preview?.dbMatch && decision === 'updateExisting') {
          return {
            ...base,
            action: 'updateExisting',
            existingClientId: preview.dbMatch.clientId,
          };
        }
        if (preview?.dbMatch && decision === 'skip') {
          return { ...base, action: 'skip' };
        }
        return { ...base, action: 'create' };
      }

      if (finalRows.length === 0) {
        toast.error('등록할 행이 없습니다.');
        return;
      }

      const result = await bulkCreateClients(
        finalRows,
        finalRows.length > 400 ? (d, t) => setBulkProgress({ done: d, total: t }) : undefined,
      );
      setBulkResult(result);
      setBulkStep('result');
      if (result.successCount > 0) {
        const updated = result.success.filter((s) => s.action === 'updateExisting').length;
        const created = result.success.filter((s) => s.action === 'create').length;
        const parts: string[] = [];
        if (created > 0) parts.push(`${created}명 신규`);
        if (updated > 0) parts.push(`${updated}명 정보 업데이트`);
        if (result.skippedCount > 0) parts.push(`${result.skippedCount}건 건너뜀`);
        if (result.failedCount > 0) parts.push(`${result.failedCount}건 실패`);
        toast.success(parts.join(' · '));
        await onSuccess();
      } else if (result.skippedCount > 0 && result.failedCount === 0) {
        toast(`${result.skippedCount}건 건너뜀 — 등록된 이용자가 없습니다.`);
      } else {
        toast.error('등록된 이용자가 없습니다.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '등록 처리에 실패했습니다.');
    } finally {
      setBulkSubmitting(false);
      setBulkProgress(null);
    }
  }, [bulkPreview, bulkRows, groupDecisions, dbDecisions, onSuccess]);

  return {
    showBulk,
    setShowBulk,
    bulkStep,
    setBulkStep,
    bulkUploading,
    bulkSubmitting,
    bulkProgress,
    bulkRows,
    bulkPreview,
    bulkResult,
    dbDecisions,
    setDbDecisions,
    groupDecisions,
    setGroupDecisions,
    fileInputRef,
    resetBulk,
    handleBulkUpload,
    handleBulkConfirm,
  };
}
