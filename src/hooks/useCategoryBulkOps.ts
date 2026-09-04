/**
 * useCategoryBulkOps — 여러 사업을 한꺼번에 다루는 조작
 *
 * 엑셀 업로드·표 붙여넣기 등록·일괄 삭제·일괄 수정, 그리고 템플릿 내려받기.
 * 한 건짜리 생성·삭제는 useCategoryNodeOps에 있다.
 */
import { useCallback, useState } from 'react';
import toast from 'react-hot-toast';
import { toLocalDateStr } from '../lib/dateUtils';
// xlsx는 사용 시점에 동적 import한다(초기 번들에서 제외 — excelExport.ts 패턴).
import {
  bulkDeleteCategories,
  bulkUpdateCategories,
  type BulkDeleteCategoriesResult,
  type CategoryMetaPatch,
} from '../lib/api/categories';
import type { CategoryNode } from '../types/category';
import { useCategoryBulkUpload } from './useCategoryBulkUpload';
import { useCategoryBulkAssign } from './useCategoryBulkAssign';

interface Params {
  year: number;
  levelLabels: string[];
  maxLevel: number;
  flatNodes: CategoryNode[];
  load: () => Promise<void>;
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
  clearDeleteSelection: () => void;
  removeFromDeleteSelection: (ids: string[]) => void;
}

export interface UseCategoryBulkOpsResult {
  showBulkRegister: boolean;
  setShowBulkRegister: (open: boolean) => void;
  bulkUpload: ReturnType<typeof useCategoryBulkUpload>;
  /** 일괄 업로드 담당 지정(팀명 자동 매칭 + 전체 행 공통 담당) */
  bulkAssign: ReturnType<typeof useCategoryBulkAssign>;
  handleDownloadTemplate: (withExistingData: boolean) => void;
  bulkDeleting: boolean;
  bulkDeleteResult: BulkDeleteCategoriesResult | null;
  resetBulkDeleteResult: () => void;
  submitBulkDelete: (ids: string[]) => Promise<void>;
  bulkUpdating: boolean;
  submitBulkUpdate: (ids: string[], patch: CategoryMetaPatch) => Promise<boolean>;
}

export function useCategoryBulkOps({
  year,
  levelLabels,
  maxLevel,
  flatNodes,
  load,
  selectedId,
  setSelectedId,
  clearDeleteSelection,
  removeFromDeleteSelection,
}: Params): UseCategoryBulkOpsResult {
  const [showBulkRegister, setShowBulkRegister] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkDeleteResult, setBulkDeleteResult] = useState<BulkDeleteCategoriesResult | null>(null);
  const [bulkUpdating, setBulkUpdating] = useState(false);

  // 업로드 훅이 행마다 이 계산을 쓴다.
  const bulkAssign = useCategoryBulkAssign();

  const bulkUpload = useCategoryBulkUpload({
    year,
    levelLabels,
    onSuccess: () => { void load(); },
    resolveRowAssign: bulkAssign.resolveRow,
  });

  const handleDownloadTemplate = useCallback(async (withExistingData: boolean) => {
    const header = [
      ...levelLabels,
      '무료/유료',
      '목표 회수',
      '목표 실인원',
      '목표 연인원',
      '상태',
    ];
    // isPaid: true=유료, false=무료, null=무관(빈칸)
    const isPaidToLabel = (v: boolean | null | undefined): string =>
      v === true ? '유료' : v === false ? '무료' : '';
    const isActiveToLabel = (v: boolean | null | undefined): string =>
      v === false ? '비활성' : '활성';
    const sampleNames = ['교육사업', '평생교육', '어학교실', '한글교실', '기초반'].slice(0, maxLevel);
    const sampleRow = [...sampleNames, '무료', 50, 20, 600, '활성'];

    let aoa: (string | number | undefined)[][];
    let fileNameSuffix: string;

    if (withExistingData) {
      const leafs = flatNodes.filter((n) => n.isLeaf);
      const existing = leafs.map((n) => {
        const parts = n.path.split('/').filter(Boolean);
        const nameCells = levelLabels.map((_, i) => parts[i] ?? '');
        return [
          ...nameCells,
          isPaidToLabel(n.isPaid),
          n.targetCount ?? '',
          n.targetUniquePeople ?? '',
          n.targetTotalPeople ?? '',
          isActiveToLabel(n.isActive),
        ];
      });
      aoa = [header, ...existing, ...(existing.length === 0 ? [sampleRow] : [])];
      fileNameSuffix = '현재데이터';
    } else {
      aoa = [header, sampleRow];
      fileNameSuffix = '빈틀';
    }

    const XLSX = await import('xlsx');
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = header.map(() => ({ wch: 14 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '사업');
    const today = toLocalDateStr();
    XLSX.writeFile(wb, `사업_일괄등록_${fileNameSuffix}_${year}년_${today}.xlsx`);
  }, [levelLabels, maxLevel, flatNodes, year]);

  const resetBulkDeleteResult = useCallback(() => {
    setBulkDeleteResult(null);
  }, []);

  const submitBulkDelete = useCallback(async (ids: string[]) => {
    if (ids.length === 0) return;
    setBulkDeleting(true);
    try {
      const result = await bulkDeleteCategories(ids);
      setBulkDeleteResult(result);
      const parts: string[] = [];
      if (result.deletedCount > 0) parts.push(`${result.deletedCount}건 삭제`);
      if (result.skippedCount > 0) parts.push(`${result.skippedCount}건 건너뜀`);
      if (result.deletedCount > 0) {
        toast.success(parts.join(' · ') || '처리 완료');
      } else {
        toast.error(parts.join(' · ') || '삭제된 사업이 없습니다.');
      }
      // 삭제된 항목은 선택에서 제거하고, 상세 패널이 삭제 대상이면 닫는다.
      removeFromDeleteSelection(result.deleted);
      if (selectedId && result.deleted.includes(selectedId)) setSelectedId(null);
      await load();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '일괄 삭제에 실패했습니다.';
      toast.error(msg);
    } finally {
      setBulkDeleting(false);
    }
  }, [selectedId, setSelectedId, load, removeFromDeleteSelection]);

  const submitBulkUpdate = useCallback(async (ids: string[], patch: CategoryMetaPatch): Promise<boolean> => {
    if (ids.length === 0 || Object.keys(patch).length === 0) return false;
    setBulkUpdating(true);
    try {
      const { updatedCount } = await bulkUpdateCategories(ids, patch);
      toast.success(`${updatedCount}건 수정되었습니다.`);
      clearDeleteSelection();
      await load();
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '일괄 수정에 실패했습니다.';
      toast.error(msg);
      return false;
    } finally {
      setBulkUpdating(false);
    }
  }, [load, clearDeleteSelection]);

  return {
    showBulkRegister,
    setShowBulkRegister,
    bulkUpload,
    bulkAssign,
    handleDownloadTemplate,
    bulkDeleting,
    bulkDeleteResult,
    resetBulkDeleteResult,
    submitBulkDelete,
    bulkUpdating,
    submitBulkUpdate,
  };
}
