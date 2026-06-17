import { describe, it, expect, vi, beforeEach } from 'vitest';

// apiFetch는 내부에서 API_BASE('/api')를 경로 앞에 붙인다.
// 따라서 feedback 클라이언트는 경로에 '/api'를 또 붙이면 안 된다(중복 시 /api/api → 404).
const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn().mockResolvedValue([]) }));
vi.mock('../../lib/api/client', () => ({ apiFetch }));

import {
  getAllFeedbacks,
  getUnreadFeedbacksCount,
  createFeedback,
  createPublicFeedback,
  updateFeedback,
  deleteFeedback,
  sendFeedbackReply,
  regenerateFeedbackDraft,
} from '../../lib/api/feedback';

beforeEach(() => apiFetch.mockReset().mockResolvedValue([]));

function calledPath() {
  return apiFetch.mock.calls[0][0] as string;
}

describe('feedback API 클라이언트 — /api 중복 경로 금지', () => {
  it('getAllFeedbacks는 /feedbacks (status 쿼리 포함)', async () => {
    await getAllFeedbacks('unread');
    expect(calledPath()).toBe('/feedbacks?status=unread');
  });

  it('getUnreadFeedbacksCount는 /feedbacks?status=unread', async () => {
    apiFetch.mockResolvedValueOnce([{ id: 'a' }, { id: 'b' }]);
    const n = await getUnreadFeedbacksCount();
    expect(calledPath()).toBe('/feedbacks?status=unread');
    expect(n).toBe(2);
  });

  it('createFeedback은 /feedbacks', async () => {
    await createFeedback({ message: 'hi' });
    expect(calledPath()).toBe('/feedbacks');
  });

  it('createPublicFeedback은 /public-feedbacks', async () => {
    await createPublicFeedback({ userName: 'a', userEmail: 'a@b.c', message: 'hi' });
    expect(calledPath()).toBe('/public-feedbacks');
  });

  it('updateFeedback / deleteFeedback은 /feedbacks/:id', async () => {
    await updateFeedback('id1', { status: 'read' });
    expect(calledPath()).toBe('/feedbacks/id1');
    apiFetch.mockReset().mockResolvedValue(undefined);
    await deleteFeedback('id2');
    expect(calledPath()).toBe('/feedbacks/id2');
  });

  it('sendFeedbackReply / regenerateFeedbackDraft 경로', async () => {
    await sendFeedbackReply('id1', '답변');
    expect(calledPath()).toBe('/feedbacks/id1/reply');
    apiFetch.mockReset().mockResolvedValue({});
    await regenerateFeedbackDraft('id1');
    expect(calledPath()).toBe('/feedbacks/id1/draft');
  });

  it('어떤 경로도 /api 로 시작하지 않는다 (중복 방지)', async () => {
    await getAllFeedbacks();
    expect(calledPath().startsWith('/api')).toBe(false);
  });
});
