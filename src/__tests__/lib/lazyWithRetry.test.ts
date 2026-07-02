import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// react.lazy를 가로채 내부 팩토리(import 재시도 로직)를 캡처한다.
// lazy는 팩토리를 즉시 실행하지 않으므로, 테스트에서 직접 호출해 동작을 관찰한다.
let capturedFactory: (() => Promise<unknown>) | null = null;
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return {
    ...actual,
    lazy: (factory: () => Promise<unknown>) => {
      capturedFactory = factory;
      return { __captured: factory };
    },
  };
});

import { lazyWithRetry } from '../../lib/lazyWithRetry';

const DummyComponent = () => null;
const FLAG = 'chunk-reload-retried';

describe('lazyWithRetry', () => {
  let reload: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    capturedFactory = null;
    sessionStorage.clear();
    reload = vi.fn();
    vi.stubGlobal('location', { reload });
  });

  afterEach(() => {
    sessionStorage.clear();
    vi.unstubAllGlobals();
  });

  // 회귀: 로드 성공 시 플래그를 정리하지 않아, 같은 탭에서 다음 배포 때
  // 청크 실패가 나도 새로고침이 동작하지 않고 즉시 에러가 나던 문제.
  it('로드 성공 시 재시도 플래그를 정리한다', async () => {
    sessionStorage.setItem(FLAG, '1'); // 이전 실패의 잔재
    lazyWithRetry(() => Promise.resolve({ default: DummyComponent }));
    await capturedFactory!();
    expect(sessionStorage.getItem(FLAG)).toBeNull();
  });

  it('첫 로드 실패 시 플래그를 세우고 새로고침한다', async () => {
    lazyWithRetry(() => Promise.reject(new Error('chunk fail')));
    // 반환 프로미스는 reload 대기용으로 resolve되지 않는다 — 마이크로태스크만 흘려보낸다.
    void capturedFactory!();
    await Promise.resolve();
    await Promise.resolve();
    expect(sessionStorage.getItem(FLAG)).toBe('1');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('두 번째 로드 실패 시 에러를 그대로 throw한다', async () => {
    sessionStorage.setItem(FLAG, '1'); // 이미 한 번 재시도한 상태
    const err = new Error('chunk fail again');
    lazyWithRetry(() => Promise.reject(err));
    await expect(capturedFactory!()).rejects.toBe(err);
    expect(reload).not.toHaveBeenCalled();
  });
});
