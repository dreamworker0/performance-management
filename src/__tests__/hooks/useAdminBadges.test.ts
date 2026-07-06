import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

const mockGetUsers = vi.fn();
vi.mock('../../lib/api/users', () => ({
  getUsers: (...args: unknown[]) => mockGetUsers(...args),
}));

import useAdminBadges from '../../hooks/useAdminBadges';

describe('useAdminBadges', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('직원 목록 길이를 employeeCount로 반환한다', async () => {
    mockGetUsers.mockResolvedValue([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);

    const { result } = renderHook(() => useAdminBadges());

    await waitFor(() => expect(result.current.employeeCount).toBe(3));
  });

  it('조회 실패 시 null을 유지한다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockGetUsers.mockRejectedValue(new Error('boom'));

    const { result } = renderHook(() => useAdminBadges());

    // 실패 후에도 null (초기값 유지)
    await waitFor(() => expect(mockGetUsers).toHaveBeenCalled());
    expect(result.current.employeeCount).toBeNull();
  });
});
