import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

// ── API mocks ──
const mockGetClients = vi.fn();
const mockGetClient = vi.fn();
const mockCloseClient = vi.fn();
const mockReactivateClient = vi.fn();
const mockDeleteClient = vi.fn();
const mockUpdateClientProfile = vi.fn();
const mockUpdateClient = vi.fn();
const mockBulkCloseClients = vi.fn();
const mockBulkDeleteClients = vi.fn();

vi.mock('../../lib/api/clients', () => ({
  getClients: (...args: unknown[]) => mockGetClients(...args),
  getClient: (...args: unknown[]) => mockGetClient(...args),
  closeClient: (...args: unknown[]) => mockCloseClient(...args),
  reactivateClient: (...args: unknown[]) => mockReactivateClient(...args),
  deleteClient: (...args: unknown[]) => mockDeleteClient(...args),
  updateClientProfile: (...args: unknown[]) => mockUpdateClientProfile(...args),
  updateClient: (...args: unknown[]) => mockUpdateClient(...args),
  bulkCloseClients: (...args: unknown[]) => mockBulkCloseClients(...args),
  bulkDeleteClients: (...args: unknown[]) => mockBulkDeleteClients(...args),
}));

// ApiError는 실제 클래스와 동일한 instanceof 판정이 되도록 목 모듈에서 정의해 재사용한다.
vi.mock('../../lib/api', () => {
  class ApiError extends Error {
    constructor(
      public readonly status: number,
      message: string,
      public readonly body?: unknown,
    ) {
      super(message);
      this.name = 'ApiError';
    }
  }
  return { ApiError };
});

const mockGetMasterItems = vi.fn();
vi.mock('../../lib/api/master', () => ({
  getMasterItems: (...args: unknown[]) => mockGetMasterItems(...args),
}));

const mockLookupAdminDistrict = vi.fn();
vi.mock('../../lib/api/addressLookup', () => ({
  lookupAdminDistrict: (...args: unknown[]) => mockLookupAdminDistrict(...args),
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

import { useClientManager } from '../../components/admin/hooks/useClientManager';
import { ApiError } from '../../lib/api';
import toast from 'react-hot-toast';

// ── 픽스처 ──
const LIST = [
  { id: 'c1', clientNumber: 'A0001', name: '홍길동', status: 'active', closedAt: null, createdAt: '2026-01-01', profile: null },
  { id: 'c2', clientNumber: 'A0002', name: '김철수', status: 'closed', closedAt: '2026-02-01', createdAt: '2026-01-02', profile: null },
];

const PAGINATED = { clients: LIST, total: 42, page: 1, limit: 20 };

// 주소·행정동 모두 채워진 상세 — self-heal 미발동
function healedDetail(id = 'c1') {
  return {
    id,
    clientNumber: 'A0001',
    name: '홍길동',
    status: 'active',
    closedAt: null,
    closureReason: null,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    profile: {
      clientId: id,
      gender: 'male',
      birthDate: '1990-05-05T00:00:00.000Z',
      phone: '010-1111-2222',
      address: '인천 남동구 구월동 123',
      adminDistrictId: 'd1',
      incomeBracketId: null,
      note: null,
      extraValues: null,
      adminDistrict: { id: 'd1', name: '구월3동' },
      incomeBracket: null,
    },
    statusChanges: [],
  };
}

// 주소는 있으나 행정동이 비어있어 self-heal이 발동하는 상세
function unhealedDetail(id = 'c1') {
  const d = healedDetail(id);
  const p = d.profile as Record<string, unknown>;
  p.adminDistrictId = null;
  p.adminDistrict = null;
  return d;
}

describe('useClientManager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetClients.mockResolvedValue(PAGINATED);
    mockGetClient.mockResolvedValue(healedDetail());
    mockCloseClient.mockResolvedValue(healedDetail());
    mockReactivateClient.mockResolvedValue(healedDetail());
    mockDeleteClient.mockResolvedValue({ ok: true });
    mockUpdateClientProfile.mockResolvedValue(healedDetail().profile);
    mockUpdateClient.mockResolvedValue(healedDetail());
    mockGetMasterItems.mockResolvedValue([{ id: 'i1', name: '기초생활수급' }]);
    mockBulkCloseClients.mockResolvedValue({ ok: ['c1', 'c2'], failed: [] });
    mockBulkDeleteClients.mockResolvedValue({ ok: ['c1', 'c2'], failed: [] });
    mockLookupAdminDistrict.mockResolvedValue({ kakao: null, masterMatch: null });
    mockConfirm.mockResolvedValue(true);
  });

  it('초기 로딩 시 페이지네이션 응답을 목록·total로 반영한다', async () => {
    const { result } = renderHook(() => useClientManager());
    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.clients).toEqual(LIST);
    expect(result.current.total).toBe(42);
    expect(mockGetClients).toHaveBeenCalledWith({ search: undefined, page: 1, limit: 20 });
  });

  it('평문 배열 응답이면 total을 배열 길이로 계산한다', async () => {
    mockGetClients.mockResolvedValue(LIST);

    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.clients).toEqual(LIST);
    expect(result.current.total).toBe(LIST.length);
  });

  it('목록 로딩 실패는 화면에 남는 error로 알린다', async () => {
    // 토스트만 띄우면 사라진 뒤 "조회된 이용자가 없습니다"와 구분되지 않는다.
    mockGetClients.mockRejectedValue(new Error('네트워크'));

    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBe('네트워크');
    expect(result.current.clients).toEqual([]);
    expect(toast.error).not.toHaveBeenCalledWith('이용자 목록을 불러오지 못했습니다.');
  });

  it('retry로 재조회하면 error가 지워진다', async () => {
    mockGetClients.mockRejectedValueOnce(new Error('네트워크'));

    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.error).toBe('네트워크'));

    mockGetClients.mockResolvedValue({ clients: [], total: 0, page: 1, limit: 20 });
    await act(async () => { result.current.retry(); });

    await waitFor(() => expect(result.current.error).toBeNull());
  });

  it('loadDetail happy path — 행정동이 이미 있으면 self-heal을 하지 않는다', async () => {
    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setSelectedId('c1'));

    await waitFor(() => expect(result.current.detail?.id).toBe('c1'));
    expect(result.current.form.address).toBe('인천 남동구 구월동 123');
    expect(mockLookupAdminDistrict).not.toHaveBeenCalled();
  });

  it('self-heal — 행정동 조회→마스터 매칭→프로필 저장→재조회', async () => {
    mockGetClient.mockResolvedValueOnce(unhealedDetail('c1')).mockResolvedValueOnce(healedDetail('c1'));
    mockLookupAdminDistrict.mockResolvedValue({
      kakao: { adminDongName: '구월3동', legalDongName: null, sigungu: null, sido: null, normalizedAddress: '인천 남동구 구월동 123' },
      masterMatch: { id: 'd1', name: '구월3동' },
    });

    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setSelectedId('c1'));

    await waitFor(() => expect(mockUpdateClientProfile).toHaveBeenCalled());

    expect(mockLookupAdminDistrict).toHaveBeenCalledWith('인천 남동구 구월동 123');
    expect(mockUpdateClientProfile).toHaveBeenCalledWith('c1', { adminDistrictName: '구월3동' });
    // 최초 + 저장 후 재조회 = 2회
    expect(mockGetClient).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(result.current.detail?.profile?.adminDistrict?.name).toBe('구월3동'));
  });

  it('self-heal — 마스터에 아직 없는 행정동(masterMatch: null)도 이름으로 저장한다', async () => {
    // 조회(GET)는 마스터를 만들지 않는다 — 새 행정동은 프로필 저장이 이름으로 만든다.
    mockGetClient.mockResolvedValueOnce(unhealedDetail('c1')).mockResolvedValueOnce(healedDetail('c1'));
    mockLookupAdminDistrict.mockResolvedValue({
      kakao: { adminDongName: '구월3동', legalDongName: null, sigungu: null, sido: null, normalizedAddress: '인천 남동구 구월동 123' },
      masterMatch: null,
    });

    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setSelectedId('c1'));

    await waitFor(() => expect(mockUpdateClientProfile).toHaveBeenCalledWith('c1', { adminDistrictName: '구월3동' }));
  });

  it('self-heal 중 ApiError 503은 세션당 한 번만 토스트한다', async () => {
    mockGetClient.mockResolvedValue(unhealedDetail('c1'));
    mockLookupAdminDistrict.mockRejectedValue(new ApiError(503, '행정동 자동 조회가 비활성화되어 있습니다.'));

    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setSelectedId('c1'));
    await waitFor(() => expect(result.current.detail?.id).toBe('c1'));

    act(() => result.current.setSelectedId('c2'));
    await waitFor(() => expect(mockLookupAdminDistrict).toHaveBeenCalledTimes(2));

    const errorCalls = (toast.error as ReturnType<typeof vi.fn>).mock.calls.filter(
      ([msg]) => msg === '행정동 자동 조회가 비활성화되어 있습니다.',
    );
    expect(errorCalls).toHaveLength(1);
  });

  it('getClient 실패 시 detail을 비우고 토스트를 띄운다', async () => {
    mockGetClient.mockRejectedValue(new Error('없음'));

    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setSelectedId('c1'));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('이용자 정보를 불러오지 못했습니다.'),
    );
    expect(result.current.detail).toBeNull();
  });

  it('handleDelete — confirm 후 삭제하고 선택 해제·목록 재조회', async () => {
    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setSelectedId('c1'));
    await waitFor(() => expect(result.current.detail?.id).toBe('c1'));

    mockGetClients.mockClear();
    await act(async () => {
      await result.current.handleDelete();
    });

    expect(mockConfirm).toHaveBeenCalled();
    expect(mockDeleteClient).toHaveBeenCalledWith('c1');
    expect(toast.success).toHaveBeenCalledWith('삭제되었습니다.');
    expect(result.current.selectedId).toBeNull();
    expect(mockGetClients).toHaveBeenCalled();
  });

  it('handleDelete — confirm 취소 시 삭제하지 않는다', async () => {
    mockConfirm.mockResolvedValue(false);

    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setSelectedId('c1'));
    await waitFor(() => expect(result.current.detail?.id).toBe('c1'));

    await act(async () => {
      await result.current.handleDelete();
    });

    expect(mockDeleteClient).not.toHaveBeenCalled();
  });

  it('reactivate — confirm 후 재활성화하고 목록·상세를 재조회', async () => {
    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setSelectedId('c1'));
    await waitFor(() => expect(result.current.detail?.id).toBe('c1'));

    await act(async () => {
      await result.current.reactivate();
    });

    expect(mockReactivateClient).toHaveBeenCalledWith('c1');
    expect(toast.success).toHaveBeenCalledWith('재활성화 되었습니다.');
  });

  it('handleCloseConfirm — 종결 처리 성공 시 true 반환', async () => {
    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setSelectedId('c1'));
    await waitFor(() => expect(result.current.detail?.id).toBe('c1'));

    let ret: boolean | undefined;
    await act(async () => {
      ret = await result.current.handleCloseConfirm('이사');
    });

    expect(mockCloseClient).toHaveBeenCalledWith('c1', '이사');
    expect(ret).toBe(true);
  });

  it('handleProfileSave — 저장 후 상세를 재조회한다', async () => {
    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setSelectedId('c1'));
    await waitFor(() => expect(result.current.detail?.id).toBe('c1'));

    await act(async () => {
      await result.current.handleProfileSave();
    });

    expect(mockUpdateClientProfile).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('저장되었습니다.');
    expect(result.current.editMode).toBe('none');
  });

  // 생년월일은 중복 확인의 유일한 기준이라 있던 값을 지우고 저장할 수 없다.
  // 신규 등록에서만 막으면 등록하고 나서 지우는 길이 그대로 열려 있다.
  it('handleProfileSave — 있던 생년월일을 비우면 저장하지 않는다', async () => {
    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setSelectedId('c1'));
    await waitFor(() => expect(result.current.detail?.id).toBe('c1'));

    act(() => result.current.setForm((f) => ({ ...f, birthDate: null })));
    await act(async () => { await result.current.handleProfileSave(); });

    expect(mockUpdateClientProfile).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('생년월일은 비울 수 없습니다. 동명이인을 가려내는 기준입니다.');
    expect(result.current.savingProfile).toBe(false);
  });

  it('handleProfileSave — 생년월일이 8자리에 못 미치면 저장하지 않는다', async () => {
    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setSelectedId('c1'));
    await waitFor(() => expect(result.current.detail?.id).toBe('c1'));

    act(() => result.current.setForm((f) => ({ ...f, birthDate: '1990-05' })));
    await act(async () => { await result.current.handleProfileSave(); });

    expect(mockUpdateClientProfile).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('생년월일 8자리를 모두 입력해주세요. (예: 19620921)');
  });

  it('handleProfileSave — 원래 생년월일이 없던 이용자는 빈 값으로도 저장된다', async () => {
    const noBirth = healedDetail();
    (noBirth.profile as Record<string, unknown>).birthDate = null;
    mockGetClient.mockResolvedValue(noBirth);

    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setSelectedId('c1'));
    await waitFor(() => expect(result.current.detail?.id).toBe('c1'));

    await act(async () => { await result.current.handleProfileSave(); });

    expect(mockUpdateClientProfile).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('저장되었습니다.');
  });

  // 등록할 때 이름을 잘못 듣거나 오타를 내도 고칠 길이 없었다(2026-10-21 현장 요청).
  // 서버(PATCH /clients/:id)는 이름 수정을 받는데 화면이 부르지 않았다.
  describe('이름 수정', () => {
    it('이름을 바꿔 저장하면 앞뒤 공백을 다듬어 보내고 목록도 다시 불러온다', async () => {
      const { result } = renderHook(() => useClientManager());
      await waitFor(() => expect(result.current.loading).toBe(false));

      act(() => result.current.setSelectedId('c1'));
      await waitFor(() => expect(result.current.detail?.id).toBe('c1'));
      expect(result.current.nameDraft).toBe('홍길동');

      act(() => result.current.setNameDraft('  홍길순 '));
      mockGetClients.mockClear();
      await act(async () => { await result.current.handleProfileSave(); });

      expect(mockUpdateClient).toHaveBeenCalledWith('c1', { name: '홍길순' });
      expect(toast.success).toHaveBeenCalledWith('저장되었습니다.');
      // 왼쪽 목록에도 이름이 보이므로 목록을 다시 받아야 한다.
      expect(mockGetClients).toHaveBeenCalled();
    });

    it('이름을 그대로 두면 이름 수정 요청을 보내지 않는다', async () => {
      const { result } = renderHook(() => useClientManager());
      await waitFor(() => expect(result.current.loading).toBe(false));

      act(() => result.current.setSelectedId('c1'));
      await waitFor(() => expect(result.current.detail?.id).toBe('c1'));

      await act(async () => { await result.current.handleProfileSave(); });

      expect(mockUpdateClientProfile).toHaveBeenCalled();
      expect(mockUpdateClient).not.toHaveBeenCalled();
    });

    it('이름을 비우면 아무것도 저장하지 않는다', async () => {
      const { result } = renderHook(() => useClientManager());
      await waitFor(() => expect(result.current.loading).toBe(false));

      act(() => result.current.setSelectedId('c1'));
      await waitFor(() => expect(result.current.detail?.id).toBe('c1'));

      act(() => result.current.setNameDraft('   '));
      await act(async () => { await result.current.handleProfileSave(); });

      expect(mockUpdateClient).not.toHaveBeenCalled();
      expect(mockUpdateClientProfile).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalledWith('이름을 입력해주세요.');
    });

    it('cancelEdit는 고치던 이름을 원래 이름으로 되돌린다', async () => {
      const { result } = renderHook(() => useClientManager());
      await waitFor(() => expect(result.current.loading).toBe(false));

      act(() => result.current.setSelectedId('c1'));
      await waitFor(() => expect(result.current.detail?.id).toBe('c1'));

      await act(async () => { await result.current.enterEdit(); });
      act(() => result.current.setNameDraft('홍길순'));
      act(() => result.current.cancelEdit());

      expect(result.current.nameDraft).toBe('홍길동');
    });
  });

  it('enterEdit는 마스터를 로드하고 편집 모드로 전환, cancelEdit는 되돌린다', async () => {
    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setSelectedId('c1'));
    await waitFor(() => expect(result.current.detail?.id).toBe('c1'));

    await act(async () => {
      await result.current.enterEdit();
    });
    expect(result.current.editMode).toBe('edit');
    expect(mockGetMasterItems).toHaveBeenCalledWith('income-brackets');
    expect(result.current.incomes).toHaveLength(1);

    act(() => result.current.cancelEdit());
    expect(result.current.editMode).toBe('none');
  });

  it('handleLookupDistrict — 조회 결과를 form.adminDistrictName에 채운다', async () => {
    mockLookupAdminDistrict.mockResolvedValue({
      kakao: { adminDongName: '간석1동', legalDongName: null, sigungu: null, sido: null, normalizedAddress: 'x' },
      masterMatch: null,
    });

    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setForm({ address: '인천 남동구 간석동 1' }));

    await act(async () => {
      await result.current.handleLookupDistrict();
    });

    expect(result.current.form.adminDistrictName).toBe('간석1동');
    expect(toast.success).toHaveBeenCalledWith('행정동: 간석1동');
  });

  it('필터를 고르면 페이지를 1로 리셋하고 필터를 붙여 재조회한다', async () => {
    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setCurrentPage(3));
    mockGetClients.mockClear();

    await act(async () => {
      result.current.applyFilter('adminDistrictId', 'd1');
    });

    expect(result.current.currentPage).toBe(1);
    expect(result.current.filters.adminDistrictId).toBe('d1');
    await waitFor(() =>
      expect(mockGetClients).toHaveBeenCalledWith(
        expect.objectContaining({ adminDistrictId: 'd1', page: 1, limit: 20 }),
      ),
    );
  });

  it('필터는 항목별로 누적되고, 빈 값으로 고르면 해당 항목만 해제된다', async () => {
    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => { result.current.applyFilter('adminDistrictId', 'd1'); });
    await act(async () => { result.current.applyFilter('gender', 'female'); });
    await act(async () => { result.current.applyFilter('status', 'active'); });

    expect(result.current.filters).toEqual({
      adminDistrictId: 'd1',
      gender: 'female',
      status: 'active',
    });

    mockGetClients.mockClear();
    await act(async () => { result.current.applyFilter('gender', undefined); });

    expect(result.current.filters).toEqual({ adminDistrictId: 'd1', status: 'active' });
    await waitFor(() =>
      expect(mockGetClients).toHaveBeenCalledWith(
        expect.objectContaining({ adminDistrictId: 'd1', status: 'active', gender: undefined }),
      ),
    );
  });

  it('clearFilters는 모든 필터를 비우고 첫 페이지를 재조회한다', async () => {
    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => { result.current.applyFilter('adminDistrictId', 'd1'); });
    mockGetClients.mockClear();

    await act(async () => { result.current.clearFilters(); });

    expect(result.current.filters).toEqual({});
    await waitFor(() =>
      expect(mockGetClients).toHaveBeenCalledWith(
        expect.objectContaining({ adminDistrictId: undefined, page: 1 }),
      ),
    );
  });

  it('검색 제출 시에도 적용된 필터가 함께 전달된다', async () => {
    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => { result.current.applyFilter('incomeBracketId', 'i1'); });
    act(() => result.current.setSearch('홍'));
    mockGetClients.mockClear();

    await act(async () => {
      result.current.handleSearchSubmit({ preventDefault: vi.fn() } as unknown as React.FormEvent);
    });

    await waitFor(() =>
      expect(mockGetClients).toHaveBeenCalledWith(
        expect.objectContaining({ search: '홍', incomeBracketId: 'i1', page: 1 }),
      ),
    );
  });

  // 연령대는 화면 칩까지 잘 그려지는데 요청에 실리지 않아 목록이 그대로 나왔다
  // (2026-09-08 현장 제보: "0~9세를 골랐는데 생년월일 없는 단체까지 나온다").
  // 나이 계산은 서버가 생년월일 범위로 하므로, 프론트가 할 일은 값을 빠짐없이 넘기는 것뿐이다.
  it('연령대 필터를 고르면 ageBand를 요청에 실어 보낸다', async () => {
    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockGetClients.mockClear();
    await act(async () => { result.current.applyFilter('ageBand', '0-9'); });

    expect(result.current.filters.ageBand).toBe('0-9');
    await waitFor(() =>
      expect(mockGetClients).toHaveBeenCalledWith(
        expect.objectContaining({ ageBand: '0-9', page: 1 }),
      ),
    );
  });

  it('연령대를 해제하면 ageBand를 비워 재조회한다', async () => {
    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => { result.current.applyFilter('ageBand', '70+'); });
    mockGetClients.mockClear();
    await act(async () => { result.current.applyFilter('ageBand', undefined); });

    expect(result.current.filters.ageBand).toBeUndefined();
    await waitFor(() =>
      expect(mockGetClients).toHaveBeenCalledWith(
        expect.objectContaining({ ageBand: undefined, page: 1 }),
      ),
    );
  });

  it('마운트 시 필터용 마스터(행정동·소득구분)를 불러온다', async () => {
    mockGetMasterItems.mockImplementation((kind: string) =>
      Promise.resolve(
        kind === 'districts'
          ? [{ id: 'd1', name: '구월3동' }]
          : [{ id: 'i1', name: '기초생활수급' }],
      ),
    );

    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.districts).toHaveLength(1));

    expect(mockGetMasterItems).toHaveBeenCalledWith('districts');
    expect(mockGetMasterItems).toHaveBeenCalledWith('income-brackets');
    expect(result.current.incomes).toHaveLength(1);
  });

  describe('일괄 선택·종결·삭제', () => {
    it('toggleSelect로 개별 선택·해제하고 clearSelection으로 비운다', async () => {
      const { result } = renderHook(() => useClientManager());
      await waitFor(() => expect(result.current.loading).toBe(false));

      act(() => result.current.toggleSelect('c1'));
      act(() => result.current.toggleSelect('c2'));
      expect([...result.current.selectedIds].sort()).toEqual(['c1', 'c2']);

      act(() => result.current.toggleSelect('c1'));
      expect([...result.current.selectedIds]).toEqual(['c2']);

      act(() => result.current.clearSelection());
      expect(result.current.selectedIds.size).toBe(0);
    });

    it('toggleSelectAll은 현재 페이지 전체를 선택하고, 다시 누르면 해제한다', async () => {
      const { result } = renderHook(() => useClientManager());
      await waitFor(() => expect(result.current.loading).toBe(false));

      act(() => result.current.toggleSelectAll());
      expect([...result.current.selectedIds].sort()).toEqual(['c1', 'c2']);

      act(() => result.current.toggleSelectAll());
      expect(result.current.selectedIds.size).toBe(0);
    });

    it('handleBulkClose — 선택분을 사유와 함께 보내고 목록을 재조회한다', async () => {
      const { result } = renderHook(() => useClientManager());
      await waitFor(() => expect(result.current.loading).toBe(false));

      act(() => result.current.toggleSelectAll());
      mockGetClients.mockClear();

      let ret: boolean | undefined;
      await act(async () => {
        ret = await result.current.handleBulkClose('이사');
      });

      expect(mockBulkCloseClients).toHaveBeenCalledWith(['c1', 'c2'], '이사');
      expect(ret).toBe(true);
      expect(result.current.selectedIds.size).toBe(0);
      expect(mockGetClients).toHaveBeenCalled();
      expect(toast.success).toHaveBeenCalledWith('2명을 종결했습니다.');
    });

    it('일괄 처리에서 일부가 실패하면 실패분만 선택에 남고 사유를 알린다', async () => {
      mockBulkDeleteClients.mockResolvedValue({
        ok: ['c1'],
        failed: [{ id: 'c2', error: '실적 또는 상담 기록이 있어 삭제할 수 없습니다.' }],
      });

      const { result } = renderHook(() => useClientManager());
      await waitFor(() => expect(result.current.loading).toBe(false));

      act(() => result.current.toggleSelectAll());

      await act(async () => {
        await result.current.handleBulkDelete();
      });

      expect(mockBulkDeleteClients).toHaveBeenCalledWith(['c1', 'c2']);
      // 성공분만 빠지고 실패분은 남아 재시도·확인이 가능해야 한다
      expect([...result.current.selectedIds]).toEqual(['c2']);
      const errorCalls = (toast.error as ReturnType<typeof vi.fn>).mock.calls;
      const errorMsg = errorCalls[errorCalls.length - 1]?.[0] as string;
      expect(errorMsg).toContain('김철수');
      expect(errorMsg).toContain('삭제할 수 없습니다');
    });

    it('handleBulkDelete — confirm을 취소하면 아무것도 보내지 않는다', async () => {
      mockConfirm.mockResolvedValue(false);

      const { result } = renderHook(() => useClientManager());
      await waitFor(() => expect(result.current.loading).toBe(false));

      act(() => result.current.toggleSelectAll());
      await act(async () => {
        await result.current.handleBulkDelete();
      });

      expect(mockBulkDeleteClients).not.toHaveBeenCalled();
      expect(result.current.selectedIds.size).toBe(2);
    });

    it('선택이 없으면 일괄 처리를 시도하지 않는다', async () => {
      const { result } = renderHook(() => useClientManager());
      await waitFor(() => expect(result.current.loading).toBe(false));

      await act(async () => {
        await result.current.handleBulkDelete();
        await result.current.handleBulkClose('이사');
      });

      expect(mockBulkDeleteClients).not.toHaveBeenCalled();
      expect(mockBulkCloseClients).not.toHaveBeenCalled();
    });
  });

  it('handleSearchSubmit — 페이지를 1로 리셋하고 재조회한다', async () => {
    const { result } = renderHook(() => useClientManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setSearch('홍'));
    mockGetClients.mockClear();

    await act(async () => {
      result.current.handleSearchSubmit({ preventDefault: vi.fn() } as unknown as React.FormEvent);
    });

    expect(result.current.currentPage).toBe(1);
    await waitFor(() =>
      expect(mockGetClients).toHaveBeenCalledWith({ search: '홍', page: 1, limit: 20 }),
    );
  });

  // ── 조회 뼈대(useAsyncData) 이관 뒤 고정해 두는 것 ────────────────
  describe('요청 수와 경쟁 응답', () => {
    it('페이지를 넘길 때 조회가 한 번만 나간다', async () => {
      // 화면(ClientListView)은 setCurrentPage(p)와 load(p)를 연달아 부른다. 조회 조건을
      // useAsyncData의 의존성으로 올리면 상태 변경과 명시 호출이 각각 조회를 띄워 두 번
      // 나간다 — 그래서 조건을 ref로 읽고 load가 그 값을 먼저 쓰도록 했다.
      const { result } = renderHook(() => useClientManager());
      await waitFor(() => expect(result.current.loading).toBe(false));
      mockGetClients.mockClear();

      await act(async () => {
        result.current.setCurrentPage(2);
        await result.current.load(2);
      });

      expect(mockGetClients).toHaveBeenCalledTimes(1);
      expect(mockGetClients).toHaveBeenCalledWith(expect.objectContaining({ page: 2 }));
    });

    it('페이지를 빠르게 넘기면 마지막 응답만 화면에 남는다', async () => {
      // 이관 전에는 먼저 보낸 요청이 늦게 도착하면 그대로 목록을 덮어썼다.
      const { result } = renderHook(() => useClientManager());
      await waitFor(() => expect(result.current.loading).toBe(false));

      let resolveSlow!: (v: unknown) => void;
      let resolveFast!: (v: unknown) => void;
      const slow = new Promise((r) => { resolveSlow = r; });
      const fast = new Promise((r) => { resolveFast = r; });
      mockGetClients.mockReturnValueOnce(slow).mockReturnValueOnce(fast);

      act(() => { void result.current.load(2); });
      act(() => { void result.current.load(3); });

      // 3페이지(나중 요청)가 먼저 도착 → 반영된다.
      await act(async () => {
        resolveFast({ clients: [{ id: '3페이지' }], total: 42 });
        await fast;
      });
      expect(result.current.clients).toEqual([{ id: '3페이지' }]);

      // 2페이지(먼저 보낸 요청)가 뒤늦게 도착 → 버린다.
      await act(async () => {
        resolveSlow({ clients: [{ id: '2페이지' }], total: 42 });
        await slow;
      });
      expect(result.current.clients).toEqual([{ id: '3페이지' }]);
    });
  });
});
