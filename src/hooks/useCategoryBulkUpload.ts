// 사업(관항목) 트리 일괄 업로드 훅.
// 단일 단계 흐름: 파일 선택 → 서버 일괄 등록 → 결과 표시.
// 회계연도(year)와 단계 라벨(levelLabels)이 정책에 따라 달라지므로 호출 시점에 받는다.

import { useRef, useState } from 'react';
import toast from 'react-hot-toast';
// xlsx는 사용 시점에 동적 import한다(초기 번들에서 제외 — excelExport.ts 패턴).
import {
  bulkCreateCategories,
  type BulkCategoryRow,
  type BulkCategoryResult,
} from '../lib/api/categories';

export interface UseCategoryBulkUploadOptions {
  /** 회계연도 — 매번 변경될 수 있어 함수 인자로 받는다. */
  year: number;
  /** 단계 라벨 (예: ["대분류","중분류","소분류"]). 엑셀 헤더 매칭에 사용. */
  levelLabels: string[];
  /** 업로드 성공 후 호출 — 일반적으로 트리 새로고침. */
  onSuccess: () => Promise<void> | void;
  /**
   * 행마다 붙일 담당 계산 (팀명 자동 매칭 + 모달에서 고른 담당).
   * 없으면 담당을 건드리지 않는다.
   */
  resolveRowAssign?: (firstLevelName: string) => {
    assignedTeamIds?: string[];
    assignedUserIds?: string[];
    autoMatched: boolean;
  };
}

export interface UseCategoryBulkUploadResult {
  showBulkUpload: boolean;
  setShowBulkUpload: (open: boolean) => void;
  bulkUploading: boolean;
  bulkResult: BulkCategoryResult | null;
  fileInputRef: React.MutableRefObject<HTMLInputElement | null>;
  resetBulkUpload: () => void;
  handleBulkUploadFile: (file: File) => Promise<void>;
  // 'upsert' 모드 — 이미 있는 사업의 목표치·무료유료·활성을 덮어쓴다(추경 일괄 수정).
  overwriteExisting: boolean;
  setOverwriteExisting: (v: boolean) => void;
}

// 정수 셀 파싱 — 빈 값은 undefined, 숫자 외 문자는 undefined, 아니면 number.
export function parseIntCell(v: unknown): number | null | undefined {
  if (v === null || v === undefined || v === '') return undefined;
  const s = String(v).trim().replace(/,/g, '');
  if (!s) return undefined;
  if (!/^\d+$/.test(s)) return undefined;
  return Number(s);
}

export function useCategoryBulkUpload(
  opts: UseCategoryBulkUploadOptions,
): UseCategoryBulkUploadResult {
  const { year, levelLabels, onSuccess, resolveRowAssign } = opts;

  const [showBulkUpload, setShowBulkUpload] = useState(false);
  const [bulkUploading, setBulkUploading] = useState(false);
  const [bulkResult, setBulkResult] = useState<BulkCategoryResult | null>(null);
  const [overwriteExisting, setOverwriteExisting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  function resetBulkUpload() {
    setBulkUploading(false);
    setBulkResult(null);
    setOverwriteExisting(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function handleBulkUploadFile(file: File) {
    setBulkUploading(true);
    setBulkResult(null);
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

      const rows: BulkCategoryRow[] = [];
      // 팀명이 팀 이름과 맞아떨어져 담당팀이 붙은 행 수 — 결과 안내에 쓴다.
      let autoMatchedCount = 0;
      for (const r of json) {
        const names: string[] = levelLabels.map((label) => String(r[label] ?? '').trim());
        if (!names[0]) continue;
        const trimmed = [...names];
        while (trimmed.length > 0 && !trimmed[trimmed.length - 1]) trimmed.pop();

        const row: BulkCategoryRow = { names: trimmed };

        // 무료/유료: "유료"→true, "무료"→false, 그 외(빈칸 등)→설정 안 함(무관)
        const paidRaw = String(r['무료/유료'] ?? '').trim();
        if (paidRaw === '유료') row.isPaid = true;
        else if (paidRaw === '무료') row.isPaid = false;

        // 상태: "활성"→true, "비활성"→false, 그 외(빈칸 등)→설정 안 함
        const statusRaw = String(r['상태'] ?? '').trim();
        if (statusRaw === '활성') row.isActive = true;
        else if (statusRaw === '비활성') row.isActive = false;

        const tc = parseIntCell(r['목표 회수']);
        if (tc !== undefined) row.targetCount = tc;
        const tu = parseIntCell(r['목표 실인원']);
        if (tu !== undefined) row.targetUniquePeople = tu;
        const tt = parseIntCell(r['목표 연인원']);
        if (tt !== undefined) row.targetTotalPeople = tt;

        // 담당 지정 — 팀명 자동 매칭 + 모달에서 고른 담당(모든 행 공통).
        if (resolveRowAssign) {
          const assign = resolveRowAssign(names[0] ?? '');
          if (assign.assignedTeamIds) row.assignedTeamIds = assign.assignedTeamIds;
          if (assign.assignedUserIds) row.assignedUserIds = assign.assignedUserIds;
          if (assign.autoMatched) autoMatchedCount++;
        }

        rows.push(row);
      }

      if (rows.length === 0) {
        toast.error(`업로드할 유효한 행이 없습니다. "${levelLabels[0]}" 열을 확인해주세요.`);
        return;
      }

      const result = await bulkCreateCategories(rows, year, overwriteExisting ? 'upsert' : 'create');
      setBulkResult(result);
      const created = result.success.filter((s) => s.action === 'create').length;
      const parts: string[] = [];
      if (created > 0) parts.push(`${created}건 신규`);
      if (result.updatedCount > 0) parts.push(`${result.updatedCount}건 수정`);
      if (result.skippedCount > 0) parts.push(`${result.skippedCount}건 건너뜀`);
      if (result.failedCount > 0) parts.push(`${result.failedCount}건 실패`);
      if (autoMatchedCount > 0) parts.push(`담당팀 자동 지정 ${autoMatchedCount}건`);
      if (created > 0 || result.updatedCount > 0 || result.skippedCount > 0) {
        toast.success(parts.join(' · ') || '처리 완료');
      } else {
        toast.error('등록되거나 수정된 사업이 없습니다.');
      }
      await onSuccess();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '엑셀 처리에 실패했습니다.';
      toast.error(message);
    } finally {
      setBulkUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  return {
    showBulkUpload,
    setShowBulkUpload,
    bulkUploading,
    bulkResult,
    fileInputRef,
    resetBulkUpload,
    handleBulkUploadFile,
    overwriteExisting,
    setOverwriteExisting,
  };
}
