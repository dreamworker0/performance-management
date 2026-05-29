import type { CategoryNode, CategoryTreeItem } from '../../../../types/category';

interface Props {
  nodes: CategoryTreeItem[];
  expanded: Set<string>;
  onToggle: (id: string) => void;
  selectedId: string | null;
  onSelect: (node: CategoryNode) => void;
  /** true면 중간 노드도 선택 가능 (나이대별 탭) */
  allowNonLeafSelect?: boolean;
  depth?: number;
}

export function CategoryTreeView({ nodes, expanded, onToggle, selectedId, onSelect, allowNonLeafSelect = false, depth = 0 }: Props) {
  return (
    <ul className="space-y-0.5">
      {nodes.map((node) => {
        const isOpen = expanded.has(node.id);
        const hasChildren = node.children.length > 0;
        const canSelect = node.isLeaf || allowNonLeafSelect;
        const handleClick = () => {
          if (canSelect) onSelect(node);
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
