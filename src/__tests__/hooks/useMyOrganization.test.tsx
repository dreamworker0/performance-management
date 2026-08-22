/**
 * useMyOrganization — 수제 캐시 기반으로 되돌린 뒤의 동작 검증.
 *
 * TanStack Query 파일럿을 걷어내면서 { organization, loading, refresh } 계약이
 * 그대로 유지되는지, refresh가 실제로 서버를 다시 타는지, 백그라운드 재검증 결과가
 * 화면에 반영되는지를 확인한다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

const { getMyOrganization, invalidateApiPath } = vi.hoisted(() => ({
  getMyOrganization: vi.fn(),
  invalidateApiPath: vi.fn(),
}));

vi.mock('../../lib/api/organizations', () => ({ getMyOrganization }));
vi.mock('../../lib/api/client', () => ({ invalidateApiPath }));

import { useMyOrganization } from '../../hooks/useMyOrganization';

beforeEach(() => {
  getMyOrganization.mockReset();
  invalidateApiPath.mockReset();
});

describe('useMyOrganization', () => {
  it('기관을 불러오고 loading을 내린다', async () => {
    getMyOrganization.mockResolvedValue({ id: 'org-1', name: '테스트 복지관' });

    const { result } = renderHook(() => useMyOrganization());
    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.organization).toEqual({ id: 'org-1', name: '테스트 복지관' });
  });

  it('조회가 실패해도 화면을 깨지 않고 organization을 null로 둔다', async () => {
    // 무소속·권한 없음은 정상 흐름이다 (초대 코드 미입력 상태 등).
    getMyOrganization.mockRejectedValue(new Error('403'));

    const { result } = renderHook(() => useMyOrganization());

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.organization).toBeNull();
  });

  it('refresh는 캐시를 버리고 다시 조회한다', async () => {
    getMyOrganization
      .mockResolvedValueOnce({ id: 'org-1', name: '이전 이름' })
      .mockResolvedValueOnce({ id: 'org-1', name: '바뀐 이름' });

    const { result } = renderHook(() => useMyOrganization());
    await waitFor(() => expect(result.current.organization?.name).toBe('이전 이름'));

    await act(async () => {
      await result.current.refresh();
    });

    expect(invalidateApiPath).toHaveBeenCalledWith('/organizations/me');
    expect(result.current.organization?.name).toBe('바뀐 이름');
  });

  it('백그라운드 재검증(api-cache-updated) 결과를 화면에 반영한다', async () => {
    getMyOrganization
      .mockResolvedValueOnce({ id: 'org-1', name: '이전 이름' })
      .mockResolvedValueOnce({ id: 'org-1', name: '재검증된 이름' });

    const { result } = renderHook(() => useMyOrganization());
    await waitFor(() => expect(result.current.organization?.name).toBe('이전 이름'));

    await act(async () => {
      window.dispatchEvent(
        new CustomEvent('api-cache-updated', { detail: { path: '/organizations/me' } }),
      );
    });

    await waitFor(() => expect(result.current.organization?.name).toBe('재검증된 이름'));
  });

  it('다른 경로의 재검증 이벤트는 무시한다', async () => {
    getMyOrganization.mockResolvedValue({ id: 'org-1', name: '테스트 복지관' });

    const { result } = renderHook(() => useMyOrganization());
    await waitFor(() => expect(result.current.loading).toBe(false));
    const callsBefore = getMyOrganization.mock.calls.length;

    await act(async () => {
      window.dispatchEvent(
        new CustomEvent('api-cache-updated', { detail: { path: '/clients' } }),
      );
    });

    expect(getMyOrganization.mock.calls.length).toBe(callsBefore);
  });

  it('언마운트 후에는 상태를 갱신하지 않는다', async () => {
    let release!: (v: unknown) => void;
    getMyOrganization.mockReturnValue(new Promise((r) => { release = r; }));

    const { unmount } = renderHook(() => useMyOrganization());
    unmount();

    // 언마운트 뒤 응답이 도착해도 경고 없이 조용히 무시돼야 한다.
    await act(async () => {
      release({ id: 'org-1', name: '늦은 응답' });
    });
  });
});
