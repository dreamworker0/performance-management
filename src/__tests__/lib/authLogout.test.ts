import { describe, it, expect, beforeEach, vi } from 'vitest';

const mockSignOut = vi.fn();
vi.mock('firebase/auth', () => ({
  signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(),
  getRedirectResult: vi.fn(),
  signOut: (...a: unknown[]) => mockSignOut(...a),
}));
vi.mock('../../lib/firebase', () => ({ auth: {}, googleProvider: {} }));

import { logout } from '../../lib/auth';
import { useOfflineQueueStore } from '../../store/useOfflineQueueStore';
import { useConfirmStore } from '../../store/useConfirmStore';

const keyFor = (uid: string) => `offline-performance-drafts:${uid}`;

function addDraft() {
  useOfflineQueueStore.getState().addToQueue({
    categoryId: 'cat-1',
    categoryName: '한글교실',
    date: '2026-12-13',
    session: 1,
    recordType: 'INDIVIDUAL',
    clientId: 'c1',
    clientName: '김복지',
  });
}

describe('logout — 안 보낸 실적 임시저장', () => {
  beforeEach(() => {
    localStorage.clear();
    mockSignOut.mockReset().mockResolvedValue(undefined);
    useOfflineQueueStore.setState({ ownerUid: null, queue: [] });
    useConfirmStore.setState({ open: false, resolveCallback: null });
    useOfflineQueueStore.getState().setOwner('user-a');
  });

  it('임시저장이 없으면 묻지 않고 로그아웃한다', async () => {
    const confirm = vi.spyOn(useConfirmStore.getState(), 'confirm');
    await expect(logout()).resolves.toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it('임시저장이 있으면 묻고, 지우기로 고르면 브라우저에서 지운 뒤 로그아웃한다', async () => {
    addDraft();
    const pending = logout();
    await vi.waitFor(() => expect(useConfirmStore.getState().open).toBe(true));
    expect(useConfirmStore.getState().options.message).toContain('1건');
    useConfirmStore.getState().handleConfirm();

    await expect(pending).resolves.toBe(true);
    expect(localStorage.getItem(keyFor('user-a'))).toBeNull();
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it('취소하면 로그아웃하지 않고 임시저장도 그대로 둔다', async () => {
    addDraft();
    const pending = logout();
    await vi.waitFor(() => expect(useConfirmStore.getState().open).toBe(true));
    useConfirmStore.getState().handleCancel();

    await expect(pending).resolves.toBe(false);
    expect(localStorage.getItem(keyFor('user-a'))).toContain('김복지');
    expect(mockSignOut).not.toHaveBeenCalled();
  });
  it('로그아웃이 실패하면 임시저장을 지우지 않는다(로그인도, 실적도 그대로)', async () => {
    addDraft();
    mockSignOut.mockReset().mockRejectedValue(new Error('network'));
    const pending = logout();
    await vi.waitFor(() => expect(useConfirmStore.getState().open).toBe(true));
    useConfirmStore.getState().handleConfirm();

    await expect(pending).rejects.toThrow('network');
    expect(localStorage.getItem(keyFor('user-a'))).toContain('김복지');
  });

  it('로그아웃 도중 인증 리스너가 소유자를 비워도 그 사람의 임시저장을 지운다', async () => {
    addDraft();
    // 실제 앱에서는 signOut이 끝나기 전에 onAuthStateChanged → setOwner(null)이 돈다
    mockSignOut.mockReset().mockImplementation(async () => {
      useOfflineQueueStore.getState().setOwner(null);
    });
    const pending = logout();
    await vi.waitFor(() => expect(useConfirmStore.getState().open).toBe(true));
    useConfirmStore.getState().handleConfirm();

    await expect(pending).resolves.toBe(true);
    expect(localStorage.getItem(keyFor('user-a'))).toBeNull();
  });
});
