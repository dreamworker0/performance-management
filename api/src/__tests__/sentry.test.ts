import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { ErrorEvent } from '@sentry/node';

const init = vi.fn();
const httpIntegration = vi.fn((opts: unknown) => ({ name: 'Http', opts }));
vi.mock('@sentry/node', () => ({
  init: (...args: unknown[]) => init(...args),
  httpIntegration: (opts: unknown) => httpIntegration(opts),
  withScope: vi.fn(),
  captureException: vi.fn(),
}));

import { initSentry } from '../lib/sentry.js';

type BeforeSend = (event: ErrorEvent) => ErrorEvent | null;

function initAndGetBeforeSend(): BeforeSend {
  initSentry();
  const opts = init.mock.calls[0]?.[0] as { beforeSend: BeforeSend };
  return opts.beforeSend;
}

beforeEach(() => {
  init.mockReset();
  vi.stubEnv('SENTRY_DSN_API', 'https://public@example.ingest.sentry.io/1');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('API Sentry beforeSend — 요청 본문 PII 차단', () => {
  it('요청 본문(request.data)을 지워 이용자 PII 평문이 Sentry로 나가지 않는다', () => {
    const beforeSend = initAndGetBeforeSend();
    const event = {
      exception: { values: [{ type: 'PrismaClientKnownRequestError' }] },
      request: {
        method: 'POST',
        url: '/api/clients',
        data: '{"name":"홍길동","phone":"010-1234-5678","address":"서울시"}',
      },
    } as unknown as ErrorEvent;

    const out = beforeSend(event);

    expect(out).not.toBeNull();
    expect(out?.request?.data).toBeUndefined();
    // 진단에 필요한 메서드·경로는 남긴다
    expect(out?.request?.url).toBe('/api/clients');
  });

  it('쿠키·쿼리스트링도 지운다(토큰·검색어 경유 PII 방지)', () => {
    const beforeSend = initAndGetBeforeSend();
    const event = {
      request: { url: '/api/clients', cookies: { a: 'b' }, query_string: 'q=홍길동' },
    } as unknown as ErrorEvent;

    const out = beforeSend(event);

    expect(out?.request?.cookies).toBeUndefined();
    expect(out?.request?.query_string).toBeUndefined();
  });

  it('incoming 요청 본문 수집 자체를 끈다', () => {
    initSentry();
    expect(httpIntegration).toHaveBeenCalledWith(
      expect.objectContaining({ maxIncomingRequestBodySize: 'none' }),
    );
    const opts = init.mock.calls[0]?.[0] as { integrations?: unknown[] };
    expect(opts.integrations).toContainEqual(expect.objectContaining({ name: 'Http' }));
  });

  it('ZodError는 여전히 보내지 않는다', () => {
    const beforeSend = initAndGetBeforeSend();
    const event = { exception: { values: [{ type: 'ZodError' }] } } as unknown as ErrorEvent;
    expect(beforeSend(event)).toBeNull();
  });
});
