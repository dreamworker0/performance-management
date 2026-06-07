export interface CategoryNode {
  id: string;
  organizationId: string;
  fiscalYear: number;
  parentId: string | null;
  level: number; // 1부터 시작. 최대 단계는 해당 년도 정책에 따라 1~5
  path: string; // 예: "/교육/평생교육/한글교실"
  name: string;
  isLeaf: boolean;
  isActive: boolean;
  targetCount: number | null;
  targetUniquePeople: number | null;
  targetTotalPeople: number | null;
  isPaid: boolean | null; // null=무관, true=유료, false=무료
  assignedUserIds: string[];   // 개인 담당자 uid 목록 (권한·instructor 스코프 필터)
  assignedTeamIds: string[];   // 담당 팀 id 목록
  // 둘 다 비어 있으면 담당자 미지정 = 해당 기관 instructor 전원 입력 허용
  // 사업의 실제 강사(수업 진행자). 담당자(권한)과 별개 개념.
  instructorUserIds: string[];
  sessionLabels: string[];
  extraFieldsDef: unknown | null;
  isMealService?: boolean;      // 급식 사업 여부 (영양사 일지 연동 대상)
  createdAt: string;
  updatedAt: string;
}

// 회계연도별 분류 단계 정책. levelLabels의 길이가 곧 단계 수.
export interface CategoryYearPolicy {
  id: string;
  organizationId: string;
  fiscalYear: number;
  levelLabels: string[]; // 예: ["대분류","중분류","소분류","세목"]
  createdAt: string;
  updatedAt: string;
}

// 기본 라벨 (정책이 없을 때 폴백)
export const DEFAULT_LEVEL_LABELS: readonly string[] = ['대분류', '중분류', '소분류', '세목'];

// 단계명을 1-indexed로 조회 (level 1~5)
export function levelLabelFromPolicy(
  policy: CategoryYearPolicy | null | undefined,
  level: number,
): string {
  const labels = policy?.levelLabels ?? DEFAULT_LEVEL_LABELS;
  return labels[level - 1] ?? `${level}단계`;
}

export interface CategoryTreeItem extends CategoryNode {
  children: CategoryTreeItem[];
}

export function buildCategoryTree(rows: CategoryNode[]): CategoryTreeItem[] {
  const byId = new Map<string, CategoryTreeItem>();
  rows.forEach((row) => byId.set(row.id, { ...row, children: [] }));
  const roots: CategoryTreeItem[] = [];
  byId.forEach((node) => {
    if (node.parentId && byId.has(node.parentId)) {
      byId.get(node.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  });
  const sortRec = (items: CategoryTreeItem[]) => {
    items.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    items.forEach((i) => sortRec(i.children));
  };
  sortRec(roots);
  return roots;
}
