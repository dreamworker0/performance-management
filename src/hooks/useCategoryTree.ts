/**
 * useCategoryTree — 사업 관리 화면이 쓰는 조립부
 *
 * 예전에는 520줄·useState 18개·반환 키 49개짜리 단일 훅이었다. 조회·화면 상태·
 * 쓰기가 한 덩어리라 한 군데를 고칠 때 나머지를 전부 읽어야 했다. 넷으로 나눴다.
 *
 *   useCategoryData       조회와 파생 데이터 (API 결과에서만 계산되는 것)
 *   useCategorySelection  선택·검색 (API를 부르지 않는다)
 *   useCategoryNodeOps    한 건 생성·삭제 + 생성 폼 상태
 *   useCategoryBulkOps    엑셀 업로드·일괄 등록·일괄 삭제·일괄 수정
 *
 * 감사 계획은 셋으로 나누라고 했지만 셋으로는 "훅당 반환 키 15개 이하"를 지킬 수
 * 없었다. 키 수를 맞추려고 객체로 감싸는 것은 세는 방식만 바꾸는 일이라, 생성 계열을
 * 따로 떼어 넷으로 나눴다.
 *
 * 이 파일은 넷을 조립해 예전과 같은 평평한 모양으로 돌려준다 — 화면(CategoryTreeManager)과
 * 기존 훅 테스트가 그대로 통과하는 것이 이 분리의 안전망이다.
 */
import { useMemo } from 'react';
import type { CategoryNode, CategoryTreeItem } from '../types/category';
import type { BulkDeleteCategoriesResult, CategoryMetaPatch } from '../lib/api/categories';
import type { FullCreatePayload } from '../components/admin/CategoryTreeHelpers';
import { useCategoryData } from './useCategoryData';
import { useCategorySelection } from './useCategorySelection';
import { useCategoryNodeOps } from './useCategoryNodeOps';
import { useCategoryBulkOps } from './useCategoryBulkOps';
import type { useCategoryBulkUpload } from './useCategoryBulkUpload';
import type { useCategoryBulkAssign } from './useCategoryBulkAssign';

export interface UseCategoryTreeResult {
  year: number;
  setYear: (y: number) => void;
  /** 트리 페칭 실패 사유. 있으면 빈 트리 대신 이 문구를 보여준다. */
  error: string | null;
  retry: () => void;
  availableYears: number[];
  levelLabels: string[];
  maxLevel: number;
  labelOf: (level: number) => string;
  flatNodes: CategoryNode[];
  tree: CategoryTreeItem[];
  loading: boolean;
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
  search: string;
  setSearch: (s: string) => void;
  showCreateRoot: boolean;
  setShowCreateRoot: (open: boolean) => void;
  addChildTarget: CategoryTreeItem | null;
  setAddChildTarget: (target: CategoryTreeItem | null) => void;
  newName: string;
  setNewName: (name: string) => void;
  creating: boolean;
  showBulkRegister: boolean;
  setShowBulkRegister: (open: boolean) => void;
  bulkUpload: ReturnType<typeof useCategoryBulkUpload>;
  /** 일괄 업로드 담당 지정(팀명 자동 매칭 + 전체 행 공통 담당) */
  bulkAssign: ReturnType<typeof useCategoryBulkAssign>;
  filteredLeafs: CategoryNode[];
  nodeIdByPath: Map<string, string>;
  leafCount: number;
  /** 사업의 담당(개인·팀·강사)을 사람이 읽는 이름으로 — 목록에 그대로 뿌린다 */
  assigneeOf: (node: CategoryNode) => { labels: string[]; unassigned: boolean };
  selectedNode: CategoryTreeItem | null;
  selectedAncestors: CategoryNode[];
  pathDescription: string;
  handleDownloadTemplate: (withExistingData: boolean) => void;
  submitFullCreate: (payload: FullCreatePayload) => Promise<void>;
  submitCreate: (parentId: string | null) => Promise<void>;
  handleDelete: (node: CategoryNode) => Promise<void>;
  load: () => Promise<void>;
  // 일괄 삭제 (다중 선택)
  selectedForDelete: Set<string>;
  toggleDeleteSelect: (id: string) => void;
  setDeleteSelection: (ids: string[]) => void;
  clearDeleteSelection: () => void;
  bulkDeleting: boolean;
  bulkDeleteResult: BulkDeleteCategoriesResult | null;
  resetBulkDeleteResult: () => void;
  submitBulkDelete: (ids: string[]) => Promise<void>;
  bulkUpdating: boolean;
  submitBulkUpdate: (ids: string[], patch: CategoryMetaPatch) => Promise<boolean>;
}

export function useCategoryTree(): UseCategoryTreeResult {
  const data = useCategoryData();

  const selection = useCategorySelection({
    year: data.year,
    flatNodes: data.flatNodes,
    tree: data.tree,
    nodeIdByPath: data.nodeIdByPath,
  });

  const nodeOps = useCategoryNodeOps({
    year: data.year,
    maxLevel: data.maxLevel,
    labelOf: data.labelOf,
    flatNodes: data.flatNodes,
    nodeIdByPath: data.nodeIdByPath,
    load: data.load,
    selectedId: selection.selectedId,
    setSelectedId: selection.setSelectedId,
  });

  const bulkOps = useCategoryBulkOps({
    year: data.year,
    levelLabels: data.levelLabels,
    maxLevel: data.maxLevel,
    flatNodes: data.flatNodes,
    load: data.load,
    selectedId: selection.selectedId,
    setSelectedId: selection.setSelectedId,
    clearDeleteSelection: selection.clearDeleteSelection,
    removeFromDeleteSelection: selection.removeFromDeleteSelection,
  });

  const pathDescription = useMemo(
    () =>
      data.levelLabels.join(' → ') +
      ` ${data.maxLevel}단계 트리. 가장 아래 단계(leaf)가 실제 사업 단위입니다. 각 단계 셀을 클릭하면 해당 단계 항목을 수정할 수 있습니다.`,
    [data.levelLabels, data.maxLevel],
  );

  return { ...data, ...selection, ...nodeOps, ...bulkOps, pathDescription };
}
