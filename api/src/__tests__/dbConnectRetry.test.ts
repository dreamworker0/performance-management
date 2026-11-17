import { describe, it, expect, vi } from 'vitest';
import { withConnectRetry, isConnectFailure } from '../lib/dbConnectRetry.js';

// 운영에서 본 모양 그대로 — PrismaClientKnownRequestError, code P1001.
// 2026-11-17 02:02 `/organizations/me`·`/notifications/unread`가 Neon 새 연결에서 5초 만에 끊겨 500이 났다.
function p1001() {
  return Object.assign(new Error("Can't reach database server at `ep-x.neon.tech:5432`"), {
    name: 'PrismaClientKnownRequestError',
    code: 'P1001',
  });
}

describe('isConnectFailure', () => {
  it('P1001은 연결 실패다', () => {
    expect(isConnectFailure(p1001())).toBe(true);
  });

  it('쿼리가 실제로 실행됐을 수 있는 오류는 연결 실패가 아니다', () => {
    expect(isConnectFailure(Object.assign(new Error('unique'), { code: 'P2002' }))).toBe(false);
    expect(isConnectFailure(new Error('boom'))).toBe(false);
    expect(isConnectFailure(null)).toBe(false);
  });
});

describe('withConnectRetry', () => {
  it('연결 실패 한 번은 다시 시도해 성공을 돌려준다', async () => {
    const run = vi.fn()
      .mockRejectedValueOnce(p1001())
      .mockResolvedValueOnce({ id: 'org-1' });

    await expect(withConnectRetry(run)).resolves.toEqual({ id: 'org-1' });
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('다시 시도는 한 번뿐이다 — 두 번째도 실패하면 그 오류를 던진다', async () => {
    const second = p1001();
    const run = vi.fn().mockRejectedValueOnce(p1001()).mockRejectedValueOnce(second);

    await expect(withConnectRetry(run)).rejects.toBe(second);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('연결 실패가 아닌 오류는 다시 시도하지 않는다 — 쓰기가 두 번 일어나면 안 된다', async () => {
    const err = Object.assign(new Error('unique'), { code: 'P2002' });
    const run = vi.fn().mockRejectedValueOnce(err);

    await expect(withConnectRetry(run)).rejects.toBe(err);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('성공하면 한 번만 부른다', async () => {
    const run = vi.fn().mockResolvedValueOnce(1);
    await expect(withConnectRetry(run)).resolves.toBe(1);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
