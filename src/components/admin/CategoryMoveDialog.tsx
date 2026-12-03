/**
 * CategoryMoveDialog — 사업(또는 하위가 딸린 분류)을 다른 상위 항목 아래로 옮긴다.
 *
 * 두 단계다. ① 옮길 곳을 고르면 ② 서버에 미리보기(dryRun)를 물어 함께 옮겨질 실적·명단 건수를
 * 보여 주고 확인을 받는다. 실적은 사업에 붙은 채 함께 옮겨져 올해 통계가 새 분류로 집계되므로,
 * 이미 출력한 보고서와 숫자가 달라질 수 있다는 것을 옮기기 전에 알려야 한다.
 */
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import Modal from '../common/Modal';
import { moveCategory, type CategoryMoveResult } from '../../lib/api/categories';
import { listMoveTargets, type MoveTarget } from '../../lib/categoryMoveTargets';
import { matchesSearch } from '../../lib/searchMatch';
import type { CategoryNode } from '../../types/category';

interface Props {
  node: CategoryNode | null;
  flatNodes: CategoryNode[];
  maxLevel: number;
  labelOf: (level: number) => string;
  onClose: () => void;
  onMoved: (movedId: string) => Promise<void> | void;
}

/** '/답십리/공간개방' → '답십리 › 공간개방' */
function prettyPath(path: string): string {
  return path.split('/').filter(Boolean).join(' › ');
}

export default function CategoryMoveDialog({ node, flatNodes, maxLevel, labelOf, onClose, onMoved }: Props) {
  const [search, setSearch] = useState('');
  const [target, setTarget] = useState<MoveTarget | null>(null);
  const [preview, setPreview] = useState<CategoryMoveResult | null>(null);
  const [busy, setBusy] = useState(false);

  // 다른 항목으로 다시 열면 이전 선택을 들고 있지 않는다.
  useEffect(() => {
    setSearch('');
    setTarget(null);
    setPreview(null);
  }, [node?.id]);

  const targets = useMemo(
    () => (node ? listMoveTargets(flatNodes, node, maxLevel) : []),
    [flatNodes, node, maxLevel],
  );
  const visible = useMemo(
    () => targets.filter((t) => t.id === null || matchesSearch(search, t.path)),
    [targets, search],
  );

  const targetLabel = (t: MoveTarget) => (t.id === null ? `맨 위 (${labelOf(1)} 자리)` : prettyPath(t.path));

  async function pick(t: MoveTarget) {
    if (!node) return;
    setTarget(t);
    setBusy(true);
    try {
      setPreview(await moveCategory(node.id, { parentId: t.id, dryRun: true }));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '옮길 수 있는지 확인하지 못했습니다.');
      setTarget(null);
    } finally {
      setBusy(false);
    }
  }

  async function confirmMove() {
    if (!node || !target) return;
    setBusy(true);
    try {
      const result = await moveCategory(node.id, { parentId: target.id });
      toast.success(
        result.recordCount > 0
          ? `옮겼습니다. 실적 ${result.recordCount.toLocaleString('ko-KR')}건이 새 분류로 집계됩니다.`
          : '옮겼습니다.',
      );
      await onMoved(node.id);
      onClose();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '옮기지 못했습니다.');
    } finally {
      setBusy(false);
    }
  }

  const newLevel = target ? target.level + 1 : 0;

  return (
    <Modal
      open={!!node}
      onClose={onClose}
      title={node ? `"${node.name}" 분류 옮기기` : ''}
      size="lg"
      disableClose={busy}
      sheetOnMobile
    >
      {node && (
        <div className="flex flex-col min-h-0">
          <div className="px-5 pt-4 pb-3 shrink-0 space-y-1">
            <p className="text-xs text-surface-500 dark:text-surface-400">지금 위치</p>
            <p className="text-sm font-medium text-surface-900 dark:text-surface-100 break-keep">
              {prettyPath(node.path)}
            </p>
          </div>

          {!preview ? (
            <>
              <div className="px-5 pb-2 shrink-0">
                <label className="block text-xs text-surface-500 dark:text-surface-400 mb-1" htmlFor="category-move-search">
                  어느 분류 아래로 옮길까요?
                </label>
                <input
                  id="category-move-search"
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="분류 이름으로 찾기"
                  className="w-full min-h-12 px-3 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                />
              </div>
              <ul className="px-3 pb-4 overflow-y-auto min-h-0 max-h-[50vh]" aria-label="옮길 곳">
                {visible.length === 0 && (
                  <li className="px-2 py-6 text-center text-sm text-surface-500 dark:text-surface-400">
                    {targets.length === 0
                      ? '옮길 수 있는 분류가 없습니다. 단계 구성이나 같은 이름 항목을 확인해 주세요.'
                      : '찾는 분류가 없습니다.'}
                  </li>
                )}
                {visible.map((t) => (
                  <li key={t.id ?? 'root'}>
                    <button
                      type="button"
                      onClick={() => { void pick(t); }}
                      disabled={busy}
                      className="w-full min-h-12 px-2 py-2 flex items-center gap-2 rounded text-left hover:bg-surface-100 dark:hover:bg-surface-800 disabled:opacity-50"
                    >
                      {t.id !== null && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded font-medium shrink-0 bg-surface-200 text-surface-700 dark:bg-surface-700 dark:text-surface-200">
                          {labelOf(t.level)}
                        </span>
                      )}
                      <span className="text-sm text-surface-900 dark:text-surface-100 break-keep">{targetLabel(t)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <div className="px-5 pb-4 space-y-3 overflow-y-auto min-h-0">
              <div>
                <p className="text-xs text-surface-500 dark:text-surface-400">옮긴 뒤 위치</p>
                <p className="text-sm font-semibold text-primary-700 dark:text-primary-300 break-keep">
                  {prettyPath(preview.toPath)}
                </p>
                <p className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">
                  {labelOf(newLevel)}(으)로 바뀝니다
                  {preview.movedNodeCount > 1 && ` · 하위 항목 ${preview.movedNodeCount - 1}개도 함께 옮겨집니다`}
                </p>
              </div>

              <div className="rounded border border-primary-200 dark:border-primary-800 bg-primary-50 dark:bg-primary-900/20 p-3 text-sm text-surface-800 dark:text-surface-200 space-y-1">
                {preview.recordCount > 0 || preview.enrollmentCount > 0 ? (
                  <>
                    <p className="font-medium">
                      실적 {preview.recordCount.toLocaleString('ko-KR')}건
                      {preview.enrollmentCount > 0 && ` · 출석부 명단 ${preview.enrollmentCount.toLocaleString('ko-KR')}명`}
                      이 함께 옮겨집니다.
                    </p>
                    <p className="text-xs text-surface-600 dark:text-surface-400">
                      {node.fiscalYear}년 통계·결재용 출력·엑셀에서 이 실적은 새 분류로 집계됩니다. 이미 출력한 보고서와
                      숫자가 달라질 수 있습니다. 다른 연도 실적은 바뀌지 않습니다.
                    </p>
                  </>
                ) : (
                  <p>입력된 실적이 없어 통계 숫자는 바뀌지 않습니다.</p>
                )}
              </div>

              {preview.emptiedParent && (
                <p className="text-xs text-surface-600 dark:text-surface-400">
                  옮기고 나면 「{preview.emptiedParent.name}」 아래가 비어 사업 단위로 바뀝니다. 필요 없으면 옮긴 뒤 삭제하세요.
                </p>
              )}
              {preview.targetWasLeaf && (
                <p className="text-xs text-surface-600 dark:text-surface-400">
                  옮길 곳이 사업 단위였으므로 상위 분류로 바뀝니다.
                </p>
              )}
              <p className="text-xs text-surface-500 dark:text-surface-400">이 변경은 감사 로그의 실적 변경 이력에 남습니다.</p>
            </div>
          )}

          {preview && (
            <div className="px-5 py-3 border-t border-surface-200 dark:border-surface-700 flex justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => { setPreview(null); setTarget(null); }}
                disabled={busy}
                className="min-h-12 px-4 text-sm font-medium rounded bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-surface-900 dark:text-surface-100 disabled:opacity-50"
              >
                다시 고르기
              </button>
              <button
                type="button"
                onClick={() => { void confirmMove(); }}
                disabled={busy}
                className="min-h-12 px-4 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 text-white disabled:opacity-50"
              >
                {busy ? '옮기는 중...' : '옮기기'}
              </button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
