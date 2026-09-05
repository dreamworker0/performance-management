import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';

// ── Mocks ──
const mockGetAllFeedbacks = vi.fn();
const mockUpdateFeedback = vi.fn().mockResolvedValue({});
const mockDeleteFeedback = vi.fn().mockResolvedValue(undefined);
const mockSendFeedbackReply = vi.fn().mockResolvedValue({});
const mockRegenerateFeedbackDraft = vi.fn();

vi.mock('../../lib/api/feedback', () => ({
    getAllFeedbacks: (...args: unknown[]) => mockGetAllFeedbacks(...args),
    updateFeedback: (...args: unknown[]) => mockUpdateFeedback(...args),
    deleteFeedback: (...args: unknown[]) => mockDeleteFeedback(...args),
    sendFeedbackReply: (...args: unknown[]) => mockSendFeedbackReply(...args),
    regenerateFeedbackDraft: (...args: unknown[]) => mockRegenerateFeedbackDraft(...args),
}));

// react-hot-toast 모킹 — 기본 export 는 함수이면서 .success/.error 를 갖는다.
// vi.hoisted 로 감싼다 — vi.mock 은 파일 맨 위로 끌어올려지므로 일반 const 는
// 팩토리가 도는 시점에 아직 초기화 전이다(TDZ). 이전 useToast 목은 팩토리가 값을
// 즉시 읽지 않고 호출 시점에 읽어서 우연히 피해 가던 형태였다.
const mockToast = vi.hoisted(() =>
    Object.assign(vi.fn(), {
        success: vi.fn(),
        error: vi.fn(),
        dismiss: vi.fn(),
    }),
);
vi.mock('react-hot-toast', () => ({ default: mockToast }));

import useFeedbackManagement from '../../hooks/useFeedbackManagement';

// 서로 다른 타임스탬프 형태를 섞어 getTime 정규화 분기를 모두 태운다.
// - 문자열 ISO
// - { toMillis() } (Firestore Timestamp 유사)
// - { seconds } (Firestore Timestamp 직렬화 유사)
const STR_TS = '2026-07-10T00:00:00.000Z';           // 그룹 a의 오래된 항목
const MILLIS_TS = new Date('2026-07-11T00:00:00.000Z').getTime(); // 그룹 a의 최신 항목
const SECONDS_TS = Math.floor(new Date('2026-07-12T00:00:00.000Z').getTime() / 1000); // 그룹 b(최신)

// API가 돌려주는 원본 형태: authorName/authorEmail/content 사용 → 훅이 매핑
function makeFeedbacks() {
    return [
        {
            id: 'fb1',
            organizationId: 'org1',
            organizationName: '테스트기관',
            authorName: 'Alice',
            authorEmail: 'a@test.com',
            content: 'msg1',
            status: 'unread',
            createdAt: STR_TS,
        },
        {
            id: 'fb2',
            organizationId: 'org1',
            organizationName: '테스트기관',
            authorName: 'Alice',
            authorEmail: 'a@test.com',
            content: 'msg2',
            status: 'resolved',
            createdAt: { toMillis: () => MILLIS_TS },
        },
        {
            id: 'fb3',
            organizationId: 'org2',
            organizationName: '다른기관',
            authorName: 'Bob',
            authorEmail: 'b@test.com',
            content: 'msg3',
            status: 'unread',
            createdAt: { seconds: SECONDS_TS },
        },
    ];
}

describe('useFeedbackManagement', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockGetAllFeedbacks.mockResolvedValue(makeFeedbacks());
        mockUpdateFeedback.mockResolvedValue({});
        mockDeleteFeedback.mockResolvedValue(undefined);
        mockSendFeedbackReply.mockResolvedValue({});
        mockRegenerateFeedbackDraft.mockResolvedValue({
            aiDraft: '새 초안',
            aiMatchedFaqId: 'faq1',
            aiConfidence: 0.9,
        });
        // jsdom 클립보드 스텁
        Object.assign(navigator, {
            clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
        });
    });

    it('초기 로딩 후 authorName/authorEmail/content를 userName/userEmail/message로 매핑한다', async () => {
        const { result } = renderHook(() => useFeedbackManagement());

        await waitFor(() => expect(result.current.loading).toBe(false));

        expect(result.current.feedbacks).toHaveLength(3);
        const fb1 = result.current.feedbacks.find(f => f.id === 'fb1')!;
        expect(fb1.userName).toBe('Alice');
        expect(fb1.userEmail).toBe('a@test.com');
        expect(fb1.message).toBe('msg1');
    });

    it('groupedFeedbacks: 이메일 기준 그룹핑·미읽음 카운트·이중 정렬을 계산한다', async () => {
        const { result } = renderHook(() => useFeedbackManagement());
        await waitFor(() => expect(result.current.loading).toBe(false));

        // 전체 필터로 전환(기본값 'unread'는 resolved를 숨김)
        act(() => result.current.setFilter('all'));

        await waitFor(() => expect(result.current.groupedFeedbacks).toHaveLength(2));

        const groups = result.current.groupedFeedbacks;
        // 최신 항목 기준 정렬: 그룹 b(2026-07-12) 먼저, 그룹 a(2026-07-11) 다음
        expect(groups[0].email).toBe('b@test.com');
        expect(groups[1].email).toBe('a@test.com');

        const groupA = groups.find(g => g.email === 'a@test.com')!;
        expect(groupA.items).toHaveLength(2);
        // 그룹 내 정렬: 최신(fb2, toMillis) 먼저
        expect(groupA.items[0].id).toBe('fb2');
        expect(groupA.items[1].id).toBe('fb1');
        // fb1(unread) 1건, fb2(resolved) 제외
        expect(groupA.unreadCount).toBe(1);

        const groupB = groups.find(g => g.email === 'b@test.com')!;
        expect(groupB.items).toHaveLength(1);
        expect(groupB.unreadCount).toBe(1);
        expect(groupB.orgName).toBe('다른기관');
    });

    it('timelineFeedbacks와 상단 카운트가 올바르다', async () => {
        const { result } = renderHook(() => useFeedbackManagement());
        await waitFor(() => expect(result.current.loading).toBe(false));

        act(() => result.current.setFilter('all'));
        await waitFor(() => expect(result.current.timelineFeedbacks).toHaveLength(3));

        // 최신순: fb3(07-12) > fb2(07-11) > fb1(07-10)
        expect(result.current.timelineFeedbacks.map(f => f.id)).toEqual(['fb3', 'fb2', 'fb1']);
        expect(result.current.unreadCount).toBe(2);   // fb1, fb3
        expect(result.current.resolvedCount).toBe(1); // fb2
        expect(result.current.totalFiltered).toBe(3);
    });

    it('검색 쿼리로 필터링된다', async () => {
        const { result } = renderHook(() => useFeedbackManagement());
        await waitFor(() => expect(result.current.loading).toBe(false));

        act(() => {
            result.current.setFilter('all');
            result.current.setSearchQuery('bob');
        });

        await waitFor(() => expect(result.current.timelineFeedbacks).toHaveLength(1));
        expect(result.current.timelineFeedbacks[0].id).toBe('fb3');
    });

    it('handleToggleResolve: updateFeedback 호출 + 낙관적 상태 갱신', async () => {
        const { result } = renderHook(() => useFeedbackManagement());
        await waitFor(() => expect(result.current.loading).toBe(false));

        const fb1 = result.current.feedbacks.find(f => f.id === 'fb1')!;
        await act(async () => {
            await result.current.handleToggleResolve(fb1);
        });

        expect(mockUpdateFeedback).toHaveBeenCalledWith('fb1', { status: 'resolved' });
        expect(result.current.feedbacks.find(f => f.id === 'fb1')!.status).toBe('resolved');

        // resolved → unread 토글
        const fb2 = result.current.feedbacks.find(f => f.id === 'fb2')!;
        await act(async () => {
            await result.current.handleToggleResolve(fb2);
        });
        expect(mockUpdateFeedback).toHaveBeenCalledWith('fb2', { status: 'unread' });
        expect(result.current.feedbacks.find(f => f.id === 'fb2')!.status).toBe('unread');
    });

    it('handleDelete: deleteTarget 지정 후 deleteFeedback 호출 + 목록에서 제거', async () => {
        const { result } = renderHook(() => useFeedbackManagement());
        await waitFor(() => expect(result.current.loading).toBe(false));

        const fb3 = result.current.feedbacks.find(f => f.id === 'fb3')!;
        act(() => result.current.setDeleteTarget(fb3));
        await waitFor(() => expect(result.current.deleteTarget?.id).toBe('fb3'));

        await act(async () => {
            await result.current.handleDelete();
        });

        expect(mockDeleteFeedback).toHaveBeenCalledWith('fb3');
        expect(result.current.feedbacks.find(f => f.id === 'fb3')).toBeUndefined();
        expect(result.current.deleteTarget).toBeNull();
    });

    it('handleCopyEmail: 클립보드에 쓰고 copiedEmail을 설정한다', async () => {
        const { result } = renderHook(() => useFeedbackManagement());
        await waitFor(() => expect(result.current.loading).toBe(false));

        const stopPropagation = vi.fn();
        const evt = { stopPropagation } as unknown as React.MouseEvent;

        await act(async () => {
            await result.current.handleCopyEmail(evt, 'a@test.com');
        });

        expect(stopPropagation).toHaveBeenCalled();
        expect(navigator.clipboard.writeText).toHaveBeenCalledWith('a@test.com');
        expect(result.current.copiedEmail).toBe('a@test.com');
    });

    it('handleCopyMessage: 본문을 복사하고 copiedMessage에 피드백 id를 설정한다', async () => {
        const { result } = renderHook(() => useFeedbackManagement());
        await waitFor(() => expect(result.current.loading).toBe(false));

        const evt = { stopPropagation: vi.fn() } as unknown as React.MouseEvent;
        await act(async () => {
            await result.current.handleCopyMessage(evt, 'fb1', 'msg1');
        });

        expect(navigator.clipboard.writeText).toHaveBeenCalledWith('msg1');
        expect(result.current.copiedMessage).toBe('fb1');
    });

    it('toggleGroup: 그룹 확장 상태를 토글한다', async () => {
        const { result } = renderHook(() => useFeedbackManagement());
        await waitFor(() => expect(result.current.loading).toBe(false));

        act(() => result.current.toggleGroup('a@test.com'));
        expect(result.current.expandedGroups.has('a@test.com')).toBe(true);

        act(() => result.current.toggleGroup('a@test.com'));
        expect(result.current.expandedGroups.has('a@test.com')).toBe(false);
    });

    it('handleSendReply: sendFeedbackReply 호출 + 상태 resolved 갱신 + 성공 토스트', async () => {
        const { result } = renderHook(() => useFeedbackManagement());
        await waitFor(() => expect(result.current.loading).toBe(false));

        await act(async () => {
            await result.current.handleSendReply('fb1', '답변 내용');
        });

        expect(mockSendFeedbackReply).toHaveBeenCalledWith('fb1', '답변 내용');
        const fb1 = result.current.feedbacks.find(f => f.id === 'fb1')!;
        expect(fb1.status).toBe('resolved');
        expect(fb1.reply).toBe('답변 내용');
        expect(mockToast.success).toHaveBeenCalledWith('답변이 성공적으로 발송되었습니다.');
        expect(result.current.sendingReply).toBeNull();
    });

    it('handleSendReply: 실패 시 replyError를 설정한다', async () => {
        mockSendFeedbackReply.mockRejectedValueOnce(new Error('boom'));
        const { result } = renderHook(() => useFeedbackManagement());
        await waitFor(() => expect(result.current.loading).toBe(false));

        await act(async () => {
            await result.current.handleSendReply('fb1', '답변');
        });

        expect(result.current.replyError).toBe('답변 발송에 실패했습니다. 다시 시도해주세요.');
    });

    it('handleRegenerateDraft: 성공 시 aiDraft 갱신 + 성공 토스트', async () => {
        const { result } = renderHook(() => useFeedbackManagement());
        await waitFor(() => expect(result.current.loading).toBe(false));

        await act(async () => {
            await result.current.handleRegenerateDraft('fb1');
        });

        expect(mockRegenerateFeedbackDraft).toHaveBeenCalledWith('fb1');
        expect(result.current.feedbacks.find(f => f.id === 'fb1')!.aiDraft).toBe('새 초안');
        expect(mockToast.success).toHaveBeenCalledWith('AI 초안이 새롭게 작성되었습니다.');
        expect(result.current.regeneratingDraftId).toBeNull();
    });

    it('handleRegenerateDraft: 초안 없는 응답이면 에러 토스트', async () => {
        mockRegenerateFeedbackDraft.mockResolvedValueOnce({ aiDraft: null });
        const { result } = renderHook(() => useFeedbackManagement());
        await waitFor(() => expect(result.current.loading).toBe(false));

        await act(async () => {
            await result.current.handleRegenerateDraft('fb1');
        });

        expect(mockToast.error).toHaveBeenCalledWith(
            '초안을 새로 생성하지 못했습니다. 콘솔 로그를 확인해주세요.');
    });
});
