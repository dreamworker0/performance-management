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
import {
  parseGender,
  parseBirthDate,
  mergeRowsForGroup,
  findBulkRowIssue,
  ID_COLUMN_HEADER,
} from './utils/clientBulkParse';
import type { ClientExtraFieldDef } from '../types/client';

export type BulkStep = 'upload' | 'preview' | 'result';

// 업로드 전 걸러낸 행. 'excluded'는 서버가 거부하는 값이라 행 자체를 뺐고,
// 'cleared'는 그 칸만 비우고 등록은 진행한다.
export interface BulkRowIssue {
  /** 엑셀 실제 행 번호 (헤더 1행 기준) */
  excelRow: number;
  name: string;
  reason: string;
  kind: 'excluded' | 'cleared';
}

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
  /** 엑셀 파싱 단계에서 제외·정리한 행 목록 (사용자에게 사유를 보여준다) */
  bulkIssues: BulkRowIssue[];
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

// 제외 사유를 토스트 한 줄로 — 앞 3건만 보여주고 나머지는 개수로 줄인다.
function describeIssues(issues: BulkRowIssue[]): string {
  const head = issues.slice(0, 3).map((x) => `${x.excelRow}행 ${x.name || '(이름없음)'}: ${x.reason}`);
  const rest = issues.length - head.length;
  return head.join(' / ') + (rest > 0 ? ` 외 ${rest}건` : '');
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
  const [bulkIssues, setBulkIssues] = useState<BulkRowIssue[]>([]);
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
    setBulkIssues([]);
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
    setBulkIssues([]);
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
      // 값 문제로 제외·정리한 행 — 엑셀 행 번호와 사유를 남겨 그대로 안내한다.
      const issues: BulkRowIssue[] = [];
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
        // 값은 있는데 날짜로 못 읽는 경우(예: '미상', '2025-02-30').
        // 고유번호가 있는 행(기존 이용자 수정)은 생년월일만 비우고 행은 살린다 — 그 이용자의
        // 주소·메모를 고치려는 업로드까지 막을 이유가 없다.
        // 신규 등록 행이면 제외한다(생년월일 필수). 사유는 "없습니다"로 뭉개지 않는다 —
        // 사용자는 뭔가 적었고, 고쳐야 할 곳은 그 칸이다.
        const birthCellFilled = String(r['생년월일'] ?? '').trim() !== '';
        if (birthCellFilled && !birthDate) {
          if (clientId) {
            issues.push({
              excelRow: i + 2,
              name,
              reason: '생년월일을 날짜로 읽을 수 없어 비워둡니다 (예: 1950-03-15)',
              kind: 'cleared',
            });
          } else {
            issues.push({
              excelRow: i + 2,
              name,
              reason: '생년월일을 날짜로 읽을 수 없습니다 (예: 1950-03-15)',
              kind: 'excluded',
            });
            continue;
          }
        }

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

        const row: BulkClientRow = {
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
        };

        // 서버 스키마 상한을 넘는 행이 하나라도 섞이면 요청 전체가 400으로 되돌아온다.
        // 그 행만 빼고 나머지는 그대로 올린 뒤, 어느 행·어느 칸이 문제인지 알려준다.
        const issue = findBulkRowIssue(row);
        if (issue) {
          issues.push({ excelRow: i + 2, name, reason: issue, kind: 'excluded' });
          continue;
        }
        rows.push(row);
      }

      setBulkIssues(issues);
      const excluded = issues.filter((x) => x.kind === 'excluded');

      if (rows.length === 0) {
        console.warn('[bulk upload] no valid rows', {
          rawCount: json.length,
          sample: json[0],
          excluded: excluded.length,
        });
        if (excluded.length > 0) {
          toast.error(`모든 행에 고칠 값이 있습니다. ${describeIssues(excluded)}`);
        } else {
          toast.error('업로드할 유효한 행이 없습니다. "이름" 열 헤더와 값을 확인해주세요.');
        }
        return;
      }

      if (excluded.length > 0) {
        toast.error(`${excluded.length}개 행을 제외했습니다. ${describeIssues(excluded)}`, {
          duration: 8000,
        });
      }

      console.log('[bulk upload] preview request', { rows: rows.length });
      // 진행률은 항상 넘긴다 — 분할이 없으면 한 번만 호출되고 화면에는 표시되지 않는다.
      const preview = await previewBulkClients(rows, (d, t) =>
        setBulkProgress({ done: d, total: t }),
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

      // 등록은 행 수에 비례해 시간이 드는 작업이라 진행 상황을 항상 보여준다.
      // (예전에는 400행 초과일 때만 표시해, 200행 등록이 아무 반응 없이 멈춘 듯 보였다.)
      const result = await bulkCreateClients(finalRows, (d, t) =>
        setBulkProgress({ done: d, total: t }),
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
    bulkIssues,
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
