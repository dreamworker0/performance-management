import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

// API 모킹
const mockGetPartners = vi.fn();
const mockCreatePartner = vi.fn();
const mockUpdatePartner = vi.fn();
const mockDeletePartner = vi.fn();
vi.mock('../../lib/api/partners', () => ({
  getPartners: (...args: unknown[]) => mockGetPartners(...args),
  createPartner: (...args: unknown[]) => mockCreatePartner(...args),
  updatePartner: (...args: unknown[]) => mockUpdatePartner(...args),
  deletePartner: (...args: unknown[]) => mockDeletePartner(...args),
}));

const mockGetMasterItems = vi.fn();
vi.mock('../../lib/api/master', () => ({
  getMasterItems: (...args: unknown[]) => mockGetMasterItems(...args),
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

import { usePartnerManager, EMPTY_FORM } from '../../hooks/usePartnerManager';
import { ApiError } from '../../lib/api/client';

const MOCK_TYPES = [
  { id: 'type-1', name: '봉사단체', code: 'volunteer' },
  { id: 'type-2', name: '기업', code: 'company' },
];

const MOCK_PARTNERS = [
  {
    id: 'p-1',
    name: '서울봉사단',
    partnerTypes: [{ id: 'type-1', name: '봉사단체' }],
    contactName: '김담당',
    phone: '010-1234-5678',
    isActive: true,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  },
  {
    id: 'p-2',
    name: '행복기업',
    partnerTypes: [{ id: 'type-2', name: '기업' }],
    contactName: null,
    phone: null,
    isActive: false,
    createdAt: '2026-02-01',
    updatedAt: '2026-02-01',
  },
];

describe('usePartnerManager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetPartners.mockResolvedValue(MOCK_PARTNERS);
    mockGetMasterItems.mockResolvedValue(MOCK_TYPES);
    mockCreatePartner.mockResolvedValue({ id: 'p-new' });
    mockUpdatePartner.mockResolvedValue({ id: 'p-1' });
    mockDeletePartner.mockResolvedValue(undefined);
    mockConfirm.mockResolvedValue(true);
  });

  it('초기 로딩 후 단체 목록과 유형을 로드한다', async () => {
    const { result } = renderHook(() => usePartnerManager());

    expect(result.current.loading).toBe(true);

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.partners).toEqual(MOCK_PARTNERS);
    expect(result.current.types).toEqual(MOCK_TYPES);
  });

  it('EMPTY_FORM 상수가 올바른 초기값을 가진다', () => {
    expect(EMPTY_FORM).toEqual({
      name: '',
      partnerTypeIds: [],
      contactName: '',
      phone: '',
      isActive: true,
    });
  });

  it('API 호출 시 activeFilter가 파라미터로 전달된다', async () => {
    const { result } = renderHook(() => usePartnerManager());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    // 기본 필터는 'active'
    expect(mockGetPartners).toHaveBeenCalledWith(
      expect.objectContaining({ isActive: true })
    );
  });

  it('openCreate가 폼을 열고 첫 번째 유형을 기본값으로 설정한다', async () => {
    const { result } = renderHook(() => usePartnerManager());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    act(() => {
      result.current.openCreate();
    });

    expect(result.current.showForm).toBe(true);
    expect(result.current.form.partnerTypeIds).toEqual(['type-1']);
  });

  it('closeForm이 폼을 닫고 초기화한다', async () => {
    const { result } = renderHook(() => usePartnerManager());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    act(() => {
      result.current.openCreate();
    });
    expect(result.current.showForm).toBe(true);

    act(() => {
      result.current.closeForm();
    });
    expect(result.current.showForm).toBe(false);
    expect(result.current.form).toEqual(EMPTY_FORM);
  });

  it('selectedId로 detail을 찾을 수 있다', async () => {
    const { result } = renderHook(() => usePartnerManager());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    act(() => {
      result.current.setSelectedId('p-1');
    });

    expect(result.current.detail?.name).toBe('서울봉사단');
  });

  it('enterEdit가 상세 정보를 편집 폼에 채운다', async () => {
    const { result } = renderHook(() => usePartnerManager());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    act(() => {
      result.current.setSelectedId('p-1');
    });

    act(() => {
      result.current.enterEdit();
    });

    expect(result.current.editMode).toBe('edit');
    expect(result.current.editForm.name).toBe('서울봉사단');
    expect(result.current.editForm.contactName).toBe('김담당');
  });

  it('cancelEdit가 편집 모드를 초기화한다', async () => {
    const { result } = renderHook(() => usePartnerManager());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    act(() => {
      result.current.setSelectedId('p-1');
    });
    act(() => {
      result.current.enterEdit();
    });
    act(() => {
      result.current.cancelEdit();
    });

    expect(result.current.editMode).toBe('none');
    expect(result.current.editForm).toEqual(EMPTY_FORM);
  });

  it('로딩 실패는 사라지는 토스트가 아니라 화면에 남는 error로 알린다', async () => {
    // 예전에는 토스트만 띄우고 목록을 빈 채로 뒀다. 토스트가 사라지면 실패했다는
    // 사실이 화면에서 없어져 "조회된 단체가 없습니다"와 구분되지 않았다.
    mockGetPartners.mockRejectedValue(new Error('네트워크 에러'));

    const { result } = renderHook(() => usePartnerManager());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.error).toBe('네트워크 에러');

    const toast = await import('react-hot-toast');
    expect(toast.default.error).not.toHaveBeenCalledWith('단체 목록을 불러오지 못했습니다.');
  });

  it('handleDelete가 confirm 후 삭제 API를 호출한다', async () => {
    const { result } = renderHook(() => usePartnerManager());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    act(() => {
      result.current.setSelectedId('p-1');
    });

    await act(async () => {
      await result.current.handleDelete();
    });

    expect(mockConfirm).toHaveBeenCalled();
    expect(mockDeletePartner).toHaveBeenCalledWith('p-1');
  });

  it('handleDelete에서 confirm 취소하면 삭제하지 않는다', async () => {
    mockConfirm.mockResolvedValue(false);

    const { result } = renderHook(() => usePartnerManager());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    act(() => {
      result.current.setSelectedId('p-1');
    });

    await act(async () => {
      await result.current.handleDelete();
    });

    expect(mockDeletePartner).not.toHaveBeenCalled();
  });
});

describe('목록 페칭 실패 표면화', () => {
  it('실패하면 error에 서버 사유가 담기고 목록은 비워진다', async () => {
    mockGetPartners.mockRejectedValueOnce(
      new ApiError(403, '요청에 실패했습니다.', { error: '페이지 접근 권한이 없습니다.' }),
    );

    const { result } = renderHook(() => usePartnerManager());

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe('페이지 접근 권한이 없습니다.');
    expect(result.current.partners).toEqual([]);
  });

  it('retry로 재조회하면 error가 지워진다', async () => {
    mockGetPartners.mockRejectedValueOnce(new Error('네트워크 오류'));

    const { result } = renderHook(() => usePartnerManager());
    await waitFor(() => expect(result.current.error).toBe('네트워크 오류'));

    mockGetPartners.mockResolvedValueOnce(MOCK_PARTNERS);
    await act(async () => { result.current.retry(); });

    await waitFor(() => expect(result.current.error).toBeNull());
    expect(result.current.partners).toHaveLength(MOCK_PARTNERS.length);
  });
});

// 한 단체에 유형을 여러 개 붙인다(2026-10-10 현장 요청).
describe('다중 유형', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetPartners.mockResolvedValue(MOCK_PARTNERS);
    mockGetMasterItems.mockResolvedValue(MOCK_TYPES);
    mockCreatePartner.mockResolvedValue({ id: 'p-new' });
    mockUpdatePartner.mockResolvedValue({ id: 'p-1' });
  });

  const submitEvent = { preventDefault: () => {} } as React.FormEvent;

  it('고른 유형을 모두 실어 등록한다', async () => {
    const { result } = renderHook(() => usePartnerManager());
    await waitFor(() => expect(result.current.types).toHaveLength(2));

    act(() => { result.current.openCreate(); });
    act(() => { result.current.setForm({ ...result.current.form, name: '미누플레르', partnerTypeIds: ['type-1', 'type-2'] }); });
    await act(async () => { await result.current.handleCreateSubmit(submitEvent); });

    expect(mockCreatePartner).toHaveBeenCalledWith(expect.objectContaining({
      name: '미누플레르', partnerTypeIds: ['type-1', 'type-2'],
    }));
  });

  it('유형을 하나도 고르지 않으면 등록하지 않는다', async () => {
    const { result } = renderHook(() => usePartnerManager());
    await waitFor(() => expect(result.current.types).toHaveLength(2));

    act(() => { result.current.openCreate(); });
    act(() => { result.current.setForm({ ...result.current.form, name: '미누플레르', partnerTypeIds: [] }); });
    await act(async () => { await result.current.handleCreateSubmit(submitEvent); });

    expect(mockCreatePartner).not.toHaveBeenCalled();
  });

  it('수정 폼은 지금 붙은 유형을 모두 채우고, 저장하면 유형 목록을 보낸다', async () => {
    mockGetPartners.mockResolvedValue([
      { ...MOCK_PARTNERS[0]!, partnerTypes: [{ id: 'type-1', name: '봉사단체' }, { id: 'type-2', name: '기업' }] },
    ]);
    const { result } = renderHook(() => usePartnerManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => { result.current.setSelectedId('p-1'); });
    act(() => { result.current.enterEdit(); });
    expect(result.current.editForm.partnerTypeIds).toEqual(['type-1', 'type-2']);

    act(() => { result.current.setEditForm({ ...result.current.editForm, partnerTypeIds: ['type-2'] }); });
    await act(async () => { await result.current.handleSaveEdit(submitEvent); });

    expect(mockUpdatePartner).toHaveBeenCalledWith('p-1', expect.objectContaining({ partnerTypeIds: ['type-2'] }));
  });
});
