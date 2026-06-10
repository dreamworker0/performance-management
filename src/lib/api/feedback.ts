import { apiFetch } from './client';
import type { Feedback } from '@/types/feedback'; // Check if this type exists or needs update

// 타입 정의를 로컬에서 하거나 임포트한다.
// 피드백 데이터 타입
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

export async function getAllFeedbacks(status?: string): Promise<ApiFeedback[]> {
  const query = status ? `?status=${status}` : '';
  return apiFetch(`/api/feedbacks${query}`);
}

export async function createFeedback(data: { category?: string; title?: string; message: string; imageUrls?: string[] }): Promise<ApiFeedback> {
  return apiFetch('/api/feedbacks', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function createPublicFeedback(data: { userName: string; userEmail: string; message: string }): Promise<ApiFeedback> {
  return apiFetch('/api/public-feedbacks', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateFeedback(id: string, data: { status?: string; reply?: string }): Promise<ApiFeedback> {
  return apiFetch(`/api/feedbacks/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

export async function deleteFeedback(id: string): Promise<void> {
  return apiFetch(`/api/feedbacks/${id}`, {
    method: 'DELETE',
  });
}

export async function sendFeedbackReply(id: string, replyText: string): Promise<ApiFeedback> {
  return apiFetch(`/api/feedbacks/${id}/reply`, {
    method: 'POST',
    body: JSON.stringify({ replyText }),
  });
}

export async function regenerateFeedbackDraft(id: string): Promise<ApiFeedback> {
  return apiFetch(`/api/feedbacks/${id}/draft`, {
    method: 'POST',
  });
}

export async function getUnreadFeedbacksCount(): Promise<number> {
  const feedbacks = await apiFetch<ApiFeedback[]>('/api/feedbacks?status=unread');
  return feedbacks.length;
}
