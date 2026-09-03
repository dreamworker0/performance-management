import { apiFetch } from './client';

// 피드백 데이터 타입 (API 응답 형태)
export interface ApiFeedback {
  id: string;
  organizationId: string | null;
  organizationName: string | null;
  authorUid: string;
  authorName: string | null;
  authorEmail: string | null;
  category: string | null;
  title: string | null;
  content: string;
  imageUrls: string[];
  status: 'unread' | 'read' | 'in_progress' | 'resolved';
  reply: string | null;
  aiDraft: string | null;
  aiMatchedFaqId: string | null;
  aiConfidence: number | null;
  repliedAt: string | null;
  repliedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * 의견 목록. 서버가 한 번에 최대 1000건까지만 내려주므로, 그 이상은 offset으로 넘긴다.
 */
export async function getAllFeedbacks(
  status?: string,
  page?: { limit?: number; offset?: number },
): Promise<ApiFeedback[]> {
  const q = new URLSearchParams();
  if (status) q.set('status', status);
  if (page?.limit !== undefined) q.set('limit', String(page.limit));
  if (page?.offset !== undefined) q.set('offset', String(page.offset));
  const query = q.toString();
  return apiFetch(`/feedbacks${query ? `?${query}` : ''}`);
}

export async function createFeedback(data: { category?: string; title?: string; message: string; imageUrls?: string[] }): Promise<ApiFeedback> {
  return apiFetch('/feedbacks', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function createPublicFeedback(data: { userName: string; userEmail: string; message: string }): Promise<ApiFeedback> {
  return apiFetch('/public-feedbacks', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateFeedback(id: string, data: { status?: string; reply?: string }): Promise<ApiFeedback> {
  return apiFetch(`/feedbacks/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

export async function deleteFeedback(id: string): Promise<void> {
  return apiFetch(`/feedbacks/${id}`, {
    method: 'DELETE',
  });
}

export async function sendFeedbackReply(id: string, replyText: string): Promise<ApiFeedback> {
  return apiFetch(`/feedbacks/${id}/reply`, {
    method: 'POST',
    body: JSON.stringify({ replyText }),
  });
}

export async function regenerateFeedbackDraft(id: string): Promise<ApiFeedback> {
  return apiFetch(`/feedbacks/${id}/draft`, {
    method: 'POST',
  });
}

export async function getUnreadFeedbacksCount(): Promise<number> {
  const feedbacks = await apiFetch<ApiFeedback[]>('/feedbacks?status=unread');
  return feedbacks.length;
}
