import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

// fiscalYear 모킹
vi.mock('../../hooks/useFiscalYear', () => ({
  useFiscalYear: () => ({
    year: 2026,
    setYear: vi.fn(),
    currentYear: 2026,
    availableYears: [2027, 2026, 2025],
  }),
}));

// API 모킹
const mockGetCategories = vi.fn();
const mockCreateCategory = vi.fn();
const mockDeleteCategory = vi.fn();
const mockGetCategoryYearPolicies = vi.fn();
vi.mock('../../lib/api/categories', () => ({
  getCategories: (...args: unknown[]) => mockGetCategories(...args),
  createCategory: (...args: unknown[]) => mockCreateCategory(...args),
  updateCategory: vi.fn().mockResolvedValue({}),
  deleteCategory: (...args: unknown[]) => mockDeleteCategory(...args),
  getCategoryYearPolicies: (...args: unknown[]) => mockGetCategoryYearPolicies(...args),
  getCategoryYears: vi.fn().mockResolvedValue([2026]),
}));

vi.mock('react-hot-toast', () => ({
  default: {
    error: vi.fn(),
    success: vi.fn(),
  },
}));

const mockConfirm = vi.fn();
vi.mock('../../hooks/useConfirm', () => ({
  useConfirm: () => ({ confirm: mockConfirm }),
}));

vi.mock('../../hooks/useCategoryBulkUpload', () => ({
  useCategoryBulkUpload: () => ({
    uploading: false,
    handleFileSelect: vi.fn(),
    preview: null,
    uploadResult: null,
    reset: vi.fn(),
  }),
}));

// xlsx 모킹 (테스트에서 실제 Excel 파일 생성은 불필요)
vi.mock('xlsx', () => ({
  utils: {
    aoa_to_sheet: vi.fn().mockReturnValue({}),
    book_new: vi.fn().mockReturnValue({}),
    book_append_sheet: vi.fn(),
  },
  writeFile: vi.fn(),
}));

import { useCategoryTree } from '../../hooks/useCategoryTree';
import type { CategoryNode } from '../../types/category';

// buildCategoryTree를 직접 모킹하지 않고, 테스트 데이터로 실제 동작 검증
const MOCK_CATEGORIES: CategoryNode[] = [
  {
    id: 'cat-1',
    organizationId: 'org-1',
    name: '교육사업',
    path: '/교육사업',
    level: 1,
    isLeaf: false,
    isActive: true,
    isPaid: null,
    parentId: null,
    fiscalYear: 2026,
    assignedUserIds: [],
    assignedTeamIds: [],
    instructorUserIds: [],
    sessionLabels: [],
    extraFieldsDef: null,
    targetCount: null,
    targetUniquePeople: null,
    targetTotalPeople: null,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  },
  {
    id: 'cat-2',
    organizationId: 'org-1',
    name: '한글교실',
    path: '/교육사업/한글교실',
    level: 2,
    isLeaf: true,
    isActive: true,
    isPaid: false,
    parentId: 'cat-1',
    fiscalYear: 2026,
    assignedUserIds: [],
    assignedTeamIds: [],
    instructorUserIds: [],
    sessionLabels: [],
    extraFieldsDef: null,
    targetCount: 50,
    targetUniquePeople: 20,
    targetTotalPeople: 600,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  },
  {
    id: 'cat-3',
    organizationId: 'org-1',
    name: '영어교실',
    path: '/교육사업/영어교실',
    level: 2,
    isLeaf: true,
    isActive: true,
    isPaid: true,
    parentId: 'cat-1',
    fiscalYear: 2026,
    assignedUserIds: [],
    assignedTeamIds: [],
    instructorUserIds: [],
    sessionLabels: [],
    extraFieldsDef: null,
    targetCount: 30,
    targetUniquePeople: 15,
    targetTotalPeople: 400,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  },
];

describe('useCategoryTree', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetCategories.mockResolvedValue(MOCK_CATEGORIES);
    mockGetCategoryYearPolicies.mockResolvedValue([]);
    mockCreateCategory.mockResolvedValue({ id: 'cat-new', name: '새사업', path: '/새사업', level: 1 });
    mockDeleteCategory.mockResolvedValue(undefined);
    mockConfirm.mockResolvedValue(true);
  });

  it('초기 로딩 후 카테고리 데이터를 로드한다', async () => {
    const { result } = renderHook(() => useCategoryTree());

    expect(result.current.loading).toBe(true);

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.flatNodes).toEqual(MOCK_CATEGORIES);
    expect(result.current.flatNodes.length).toBe(3);
  });

  it('year가 2026으로 설정된다 (useFiscalYear 모킹)', () => {
    const { result } = renderHook(() => useCategoryTree());
    expect(result.current.year).toBe(2026);
    expect(result.current.availableYears).toEqual([2027, 2026, 2025]);
  });

  it('leafCount가 leaf 노드 수를 정확히 반환한다', async () => {
    const { result } = renderHook(() => useCategoryTree());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.leafCount).toBe(2); // 한글교실, 영어교실
  });

  it('filteredLeafs가 검색어로 필터링된다', async () => {
    const { result } = renderHook(() => useCategoryTree());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    // 전체
    expect(result.current.filteredLeafs.length).toBe(2);

    // 검색
    act(() => {
      result.current.setSearch('한글');
    });
    expect(result.current.filteredLeafs.length).toBe(1);
    expect(result.current.filteredLeafs[0].name).toBe('한글교실');

    // 빈 검색어 → 전체 복구
    act(() => {
      result.current.setSearch('');
    });
    expect(result.current.filteredLeafs.length).toBe(2);
  });

  // 장안종합사회복지관(2026-12): 서버는 단계 깊이 → 경로 순으로 보낸다. 그대로 leaf만 거르면
  // 3단계에서 끝나는 사업이 대분류 순으로 먼저 다 나오고, 4단계 사업이 그 뒤에 다시 대분류 순으로
  // 나와서 "총무팀 아래에 답십리전농동팀이 또 나온다". 목록은 대분류 → 중분류 → … 경로 순이어야 한다.
  it('filteredLeafs는 단계 깊이와 상관없이 경로 순으로 정렬된다', async () => {
    const base = MOCK_CATEGORIES[1];
    const leaf = (id: string, path: string): CategoryNode => ({
      ...base,
      id,
      name: path.split('/').pop()!,
      path,
      level: path.split('/').filter(Boolean).length,
      isLeaf: true,
    });
    // 서버 응답 순서 그대로: level 3 leaf 먼저, level 4 leaf 나중
    mockGetCategories.mockResolvedValue([
      leaf('a3', '/답십리전농동팀/공간개방사업/주민공개강좌'),
      leaf('b3', '/서비스제공팀/가정지원사업/꿈지원금'),
      leaf('c3', '/총무팀/직원역량강화/근무성적평정'),
      leaf('a4', '/답십리전농동팀/공간개방사업/문화행사/장안 잡월드'),
      leaf('a4b', '/답십리전농동팀/돌봄특화사업/오병이어/캠페인'),
    ]);
    const { result } = renderHook(() => useCategoryTree());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.filteredLeafs.map((n) => n.id)).toEqual(['a4', 'a3', 'a4b', 'b3', 'c3']);
  });

  it('검색어와 사업명의 띄어쓰기가 달라도 찾는다', async () => {
    mockGetCategories.mockResolvedValue([
      ...MOCK_CATEGORIES,
      {
        ...MOCK_CATEGORIES[1],
        id: 'cat-4',
        name: '1인가구 커뮤니티 활동',
        path: '/교육사업/1인가구 커뮤니티 활동',
      },
    ]);
    const { result } = renderHook(() => useCategoryTree());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    // 검색어에 띄어쓰기가 없어도
    act(() => {
      result.current.setSearch('1인가구커뮤니티');
    });
    expect(result.current.filteredLeafs.map((n) => n.id)).toEqual(['cat-4']);

    // 사업명에 없는 띄어쓰기를 넣어도
    act(() => {
      result.current.setSearch('한글 교실');
    });
    expect(result.current.filteredLeafs.map((n) => n.id)).toEqual(['cat-2']);
  });

  it('selectedId 설정 시 selectedNode를 찾는다', async () => {
    const { result } = renderHook(() => useCategoryTree());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    act(() => {
      result.current.setSelectedId('cat-2');
    });

    expect(result.current.selectedNode).toBeTruthy();
    expect(result.current.selectedNode?.name).toBe('한글교실');
  });

  it('nodeIdByPath가 올바른 맵핑을 생성한다', async () => {
    const { result } = renderHook(() => useCategoryTree());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.nodeIdByPath.get('/교육사업')).toBe('cat-1');
    expect(result.current.nodeIdByPath.get('/교육사업/한글교실')).toBe('cat-2');
    expect(result.current.nodeIdByPath.get('/교육사업/영어교실')).toBe('cat-3');
  });

  it('submitCreate가 빈 이름일 때 에러 토스트를 표시한다', async () => {
    const { result } = renderHook(() => useCategoryTree());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    // newName이 비어있는 상태에서 submitCreate 호출
    await act(async () => {
      await result.current.submitCreate(null);
    });

    const toast = await import('react-hot-toast');
    expect(toast.default.error).toHaveBeenCalledWith('이름을 입력해주세요.');
    expect(mockCreateCategory).not.toHaveBeenCalled();
  });

  it('handleDelete가 confirm 후 삭제 API를 호출한다', async () => {
    const { result } = renderHook(() => useCategoryTree());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    await act(async () => {
      await result.current.handleDelete(MOCK_CATEGORIES[1]);
    });

    expect(mockConfirm).toHaveBeenCalled();
    expect(mockDeleteCategory).toHaveBeenCalledWith('cat-2');
  });

  it('handleDelete에서 confirm 취소 시 삭제하지 않는다', async () => {
    mockConfirm.mockResolvedValue(false);

    const { result } = renderHook(() => useCategoryTree());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    await act(async () => {
      await result.current.handleDelete(MOCK_CATEGORIES[1]);
    });

    expect(mockDeleteCategory).not.toHaveBeenCalled();
  });

  it('levelLabels 기본값은 DEFAULT_LEVEL_LABELS를 따른다', async () => {
    const { result } = renderHook(() => useCategoryTree());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    // 기본 5단계 레이블
    expect(result.current.levelLabels.length).toBeGreaterThan(0);
    expect(result.current.maxLevel).toBe(result.current.levelLabels.length);
  });

  it('labelOf가 올바른 레이블을 반환한다', async () => {
    const { result } = renderHook(() => useCategoryTree());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    const label1 = result.current.labelOf(1);
    expect(typeof label1).toBe('string');
    expect(label1.length).toBeGreaterThan(0);

    // 범위 밖의 레벨은 "N단계" 형식
    const outOfRange = result.current.labelOf(99);
    expect(outOfRange).toBe('99단계');
  });

  it('로딩 실패는 화면에 남는 error로 알린다', async () => {
    // 토스트만 띄우면 사라진 뒤 "등록된 사업이 없습니다"와 구분되지 않는다.
    mockGetCategories.mockRejectedValue(new Error('네트워크 에러'));

    const { result } = renderHook(() => useCategoryTree());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.error).toBe('네트워크 에러');

    const toast = await import('react-hot-toast');
    expect(toast.default.error).not.toHaveBeenCalledWith('사업 트리를 불러오지 못했습니다.');
  });

  it('retry로 재조회하면 error가 지워진다', async () => {
    mockGetCategories.mockRejectedValueOnce(new Error('네트워크 에러'));

    const { result } = renderHook(() => useCategoryTree());
    await waitFor(() => expect(result.current.error).toBe('네트워크 에러'));

    mockGetCategories.mockResolvedValue([]);
    await act(async () => { result.current.retry(); });

    await waitFor(() => expect(result.current.error).toBeNull());
  });

  it('pathDescription이 levelLabels로 구성된 설명 문자열이다', async () => {
    const { result } = renderHook(() => useCategoryTree());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.pathDescription).toContain('→');
    expect(result.current.pathDescription).toContain('트리');
  });

  it('showCreateRoot, showBulkRegister 토글이 동작한다', () => {
    const { result } = renderHook(() => useCategoryTree());

    expect(result.current.showCreateRoot).toBe(false);
    act(() => { result.current.setShowCreateRoot(true); });
    expect(result.current.showCreateRoot).toBe(true);

    expect(result.current.showBulkRegister).toBe(false);
    act(() => { result.current.setShowBulkRegister(true); });
    expect(result.current.showBulkRegister).toBe(true);
  });
});
