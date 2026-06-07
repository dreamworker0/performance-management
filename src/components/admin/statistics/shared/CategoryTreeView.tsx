import type { CategoryNode, CategoryTreeItem } from '../../../../types/category';
import { collectLeaves } from './categoryTreeUtils';

interface Props {
  nodes: CategoryTreeItem[];
  expanded: Set<string>;
  onToggle: (id: string) => void;
  /** 단일 선택 모드 (기존 호환) */
  selectedId?: string | null;
  onSelect?: (node: CategoryNode) => void;
  /** true면 중간 노드도 선택 가능 (나이대별 탭) */
  allowNonLeafSelect?: boolean;
  /** 복수 선택(체크박스) 모드 */
  multiSelect?: boolean;
  checkedIds?: Set<string>;
  onCheck?: (id: string, checked: boolean) => void;
  /** 중간 노드 체크 시 하위 leaf 일괄 체크/해제 콜백 */
  onCheckSubtree?: (node: CategoryTreeItem, checked: boolean) => void;
  depth?: number;
}

export function CategoryTreeView({
  nodes, expanded, onToggle,
  selectedId, onSelect,
  allowNonLeafSelect = false,
  multiSelect = false,
  checkedIds, onCheck, onCheckSubtree,
  depth = 0,
}: Props) {
  return (
    <ul className="space-y-0.5">
      {nodes.map((node) => {
        const isOpen = expanded.has(node.id);
        const hasChildren = node.children.length > 0;

        // 체크박스 모드
        if (multiSelect && checkedIds && onCheck) {
          const isLeafChecked = node.isLeaf && checkedIds.has(node.id);
          // 중간 노드의 체크 상태: 하위 leaf 전체 체크여부 계산
          const leafDescendants = node.isLeaf ? [] : collectLeaves(node);
          const allChecked = !node.isLeaf && leafDescendants.length > 0 && leafDescendants.every((l) => checkedIds.has(l.id));
          const someChecked = !node.isLeaf && leafDescendants.some((l) => checkedIds.has(l.id));
          const nodeChecked = node.isLeaf ? isLeafChecked : allChecked;
          const indeterminate = !node.isLeaf && someChecked && !allChecked;

          const handleCheck = () => {
            if (node.isLeaf) {
              onCheck(node.id, !isLeafChecked);
            } else if (onCheckSubtree) {
              onCheckSubtree(node, !allChecked);
            }
          };

          return (
            <li key={node.id}>
              <div
                className="flex items-center gap-1.5 px-2 py-1 rounded text-sm hover:bg-gray-200 dark:hover:bg-gray-800"
                style={{ paddingLeft: depth * 16 + 8 }}
              >
                {/* 토글 화살표 */}
                <button
                  type="button"
                  className="w-4 text-gray-400 shrink-0"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (hasChildren) onToggle(node.id);
                  }}
                  aria-label={isOpen ? '접기' : '펼치기'}
                >
                  {hasChildren ? (isOpen ? '▾' : '▸') : ''}
                </button>
                {/* 체크박스 */}
                <input
                  type="checkbox"
                  checked={nodeChecked}
                  ref={(el) => { if (el) el.indeterminate = indeterminate; }}
                  onChange={handleCheck}
                  className="w-3.5 h-3.5 rounded border-gray-400 dark:border-gray-500 text-primary-600 focus:ring-primary-500 shrink-0 cursor-pointer accent-primary-600"
                />
                <span
                  className={`flex-1 cursor-pointer select-none ${node.isLeaf ? 'font-medium' : ''}`}
                  onClick={handleCheck}
                >
                  {node.name}
                </span>
                {node.isLeaf && (
                  <span className="text-[10px] text-gray-400 px-1.5 py-0.5 border border-gray-300 dark:border-gray-600 rounded">사업</span>
                )}
              </div>
              {hasChildren && isOpen && (
                <CategoryTreeView
                  nodes={node.children}
                  expanded={expanded}
                  onToggle={onToggle}
                  multiSelect
                  checkedIds={checkedIds}
                  onCheck={onCheck}
                  onCheckSubtree={onCheckSubtree}
                  depth={depth + 1}
                />
              )}
            </li>
          );
        }

        // 기존 단일 선택 모드
        const canSelect = node.isLeaf || allowNonLeafSelect;
        const handleClick = () => {
          if (canSelect && onSelect) onSelect(node);
          else if (hasChildren) onToggle(node.id);
        };
        return (
          <li key={node.id}>
            <div
              className={`flex items-center gap-1 px-2 py-1 rounded cursor-pointer text-sm
                ${selectedId === node.id ? 'bg-blue-100 dark:bg-blue-900 text-blue-900 dark:text-blue-100' : 'hover:bg-gray-200 dark:hover:bg-gray-800'}
              `}
              style={{ paddingLeft: depth * 16 + 8 }}
              onClick={handleClick}
            >
              <button
                type="button"
                className="w-4 text-gray-400 shrink-0"
                onClick={(e) => {
                  e.stopPropagation();
                  if (hasChildren) onToggle(node.id);
                }}
                aria-label={isOpen ? '접기' : '펼치기'}
              >
                {hasChildren ? (isOpen ? '▾' : '▸') : node.isLeaf ? '•' : ''}
              </button>
              <span className={`flex-1 ${node.isLeaf ? 'font-medium' : ''}`}>{node.name}</span>
              {node.isLeaf && (
                <span className="text-[10px] text-gray-400 px-1.5 py-0.5 border border-gray-300 dark:border-gray-600 rounded">사업</span>
              )}
            </div>
            {hasChildren && isOpen && (
              <CategoryTreeView
                nodes={node.children}
                expanded={expanded}
                onToggle={onToggle}
                selectedId={selectedId}
                onSelect={onSelect}
                allowNonLeafSelect={allowNonLeafSelect}
                depth={depth + 1}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}


