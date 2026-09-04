/**
 * useCategoryNodeOps — 사업 한 건의 생성·삭제
 *
 * 생성 폼 상태(이름·열림 여부·저장 중)를 여기 둔다. 폼과 제출은 붙어 있어야
 * "저장 중에는 닫지 않는다" 같은 규칙이 한 곳에 남는다.
 *
 * 여러 건을 한꺼번에 다루는 것은 useCategoryBulkOps다.
 */
import { useCallback, useState } from 'react';
import toast from 'react-hot-toast';
import { createCategory, updateCategory, deleteCategory } from '../lib/api/categories';
import type { CategoryNode, CategoryTreeItem } from '../types/category';
import type { FullCreatePayload } from '../components/admin/CategoryTreeHelpers';
import { useConfirm } from './useConfirm';

interface Params {
  year: number;
  maxLevel: number;
  labelOf: (level: number) => string;
  flatNodes: CategoryNode[];
  nodeIdByPath: Map<string, string>;
  load: () => Promise<void>;
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
}

export interface UseCategoryNodeOpsResult {
  showCreateRoot: boolean;
  setShowCreateRoot: (open: boolean) => void;
  addChildTarget: CategoryTreeItem | null;
  setAddChildTarget: (target: CategoryTreeItem | null) => void;
  newName: string;
  setNewName: (name: string) => void;
  creating: boolean;
  submitCreate: (parentId: string | null) => Promise<void>;
  submitFullCreate: (payload: FullCreatePayload) => Promise<void>;
  handleDelete: (node: CategoryNode) => Promise<void>;
}

export function useCategoryNodeOps({
  year,
  maxLevel,
  labelOf,
  flatNodes,
  nodeIdByPath,
  load,
  selectedId,
  setSelectedId,
}: Params): UseCategoryNodeOpsResult {
  const { confirm } = useConfirm();
  const [showCreateRoot, setShowCreateRoot] = useState(false);
  const [addChildTarget, setAddChildTarget] = useState<CategoryTreeItem | null>(null);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);

  const submitFullCreate = useCallback(async (payload: FullCreatePayload) => {
    const names = payload.names.map((s) => s.trim()).slice(0, maxLevel);

    if (!names[0]) {
      toast.error(`${labelOf(1)} 이름을 입력해주세요.`);
      return;
    }

    let blankSeen = false;
    for (let i = 0; i < names.length; i++) {
      if (!names[i]) {
        blankSeen = true;
      } else if (blankSeen) {
        toast.error('중간 단계를 비워둘 수 없습니다. 위에서부터 순서대로 입력해주세요.');
        return;
      }
    }

    setCreating(true);
    try {
      let parentId: string | null = null;
      let lastCreated: CategoryNode | null = null;
      // useMemo 결과(nodeIdByPath)를 직접 변형하지 않고, 이번 생성분은 로컬 맵에 누적
      const createdByPath = new Map<string, string>();

      for (let i = 0; i < names.length; i++) {
        const n = names[i];
        if (!n) break;

        const currentPath = '/' + names.slice(0, i + 1).join('/');
        const existingId = nodeIdByPath.get(currentPath) ?? createdByPath.get(currentPath);

        if (existingId) {
          parentId = existingId;
          const found = flatNodes.find((f) => f.id === existingId);
          if (found) lastCreated = found;
        } else {
          lastCreated = await createCategory({ parentId, name: n, year });
          parentId = lastCreated.id;
          createdByPath.set(currentPath, lastCreated.id);
        }
      }

      if (lastCreated) {
        const { isActive, isPaid, targetCount, targetUniquePeople, targetTotalPeople } = payload.meta;
        const hasMetaChange =
          !isActive ||
          isPaid !== 'null' ||
          targetCount.trim() !== '' ||
          targetUniquePeople.trim() !== '' ||
          targetTotalPeople.trim() !== '';
        if (hasMetaChange) {
          await updateCategory(lastCreated.id, {
            isActive,
            isPaid: isPaid === 'null' ? null : isPaid === 'true',
            targetCount: targetCount.trim() ? Number(targetCount) : null,
            targetUniquePeople: targetUniquePeople.trim() ? Number(targetUniquePeople) : null,
            targetTotalPeople: targetTotalPeople.trim() ? Number(targetTotalPeople) : null,
          });
        }
      }

      toast.success('등록되었습니다.');
      setShowCreateRoot(false);
      await load();
      if (lastCreated) setSelectedId(lastCreated.id);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '등록에 실패했습니다.';
      toast.error(msg);
    } finally {
      setCreating(false);
    }
  }, [maxLevel, labelOf, flatNodes, nodeIdByPath, year, load, setSelectedId]);

  const submitCreate = useCallback(async (parentId: string | null) => {
    const trimmed = newName.trim();
    if (!trimmed) {
      toast.error('이름을 입력해주세요.');
      return;
    }
    setCreating(true);
    try {
      const created = await createCategory({ parentId, name: trimmed, year });
      toast.success('등록되었습니다.');
      setNewName('');
      setShowCreateRoot(false);
      setAddChildTarget(null);
      await load();
      setSelectedId(created.id);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '등록에 실패했습니다.';
      toast.error(msg);
    } finally {
      setCreating(false);
    }
  }, [newName, year, load, setSelectedId]);

  const handleDelete = useCallback(async (node: CategoryNode) => {
    const ok = await confirm({
      message: `"${node.name}" 항목을 삭제하시겠습니까?\n하위 항목·실적·출석부 명단이 있으면 삭제할 수 없습니다.`,
      confirmColor: 'danger',
    });
    if (!ok) return;
    try {
      await deleteCategory(node.id);
      toast.success('삭제되었습니다.');
      if (selectedId === node.id) setSelectedId(null);
      await load();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '삭제에 실패했습니다.';
      toast.error(msg);
    }
  }, [confirm, selectedId, load, setSelectedId]);

  return {
    showCreateRoot,
    setShowCreateRoot,
    addChildTarget,
    setAddChildTarget,
    newName,
    setNewName,
    creating,
    submitCreate,
    submitFullCreate,
    handleDelete,
  };
}
