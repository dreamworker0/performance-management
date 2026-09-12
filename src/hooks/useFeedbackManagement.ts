import { useState, useMemo, useCallback } from 'react';
import { useAsyncData } from './useAsyncData';
import { getAllFeedbacks, updateFeedback, deleteFeedback, sendFeedbackReply, regenerateFeedbackDraft } from '../lib/api/feedback';
import type { Feedback } from '../types';
import toast from 'react-hot-toast';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function getTime(fb: Feedback | any) {
    const t = fb.createdAt;
    if (!t) return 0;
    if (typeof t === 'string') return new Date(t).getTime();
    if ('toMillis' in t) return t.toMillis();
    if ('seconds' in t) return t.seconds * 1000;
    return 0;
}

export default function useFeedbackManagement() {
    const [searchQuery, setSearchQuery] = useState('');
    const [filter, setFilter] = useState<'all' | 'unread' | 'resolved'>('unread');
    const [selectedImage, setSelectedImage] = useState<string | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<Feedback | null>(null);
    const [deleting, setDeleting] = useState(false);
    const [orgNames, _setOrgNames] = useState<Record<string, string>>({});

    const [expandedId, setExpandedId] = useState<string | null>(null);
    const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
    const [copiedEmail, setCopiedEmail] = useState<string | null>(null);
    const [copiedMessage, setCopiedMessage] = useState<string | null>(null);
    const [sendingReply, setSendingReply] = useState<string | null>(null);
    const [replyError, setReplyError] = useState<string | null>(null);
    const [regeneratingDraftId, setRegeneratingDraftId] = useState<string | null>(null);

    // getAllFeedbacks는 ApiFeedback[]을 준다 — any로 열어 둘 이유가 없었다.
    // authorName/authorEmail/content가 정본이고, userName·userEmail·message는
    // 화면이 쓰는 이름이라 여기서 맞춰 준다(과거 Firestore 시절 필드명).
    const fetchFeedbacks = useCallback(async (): Promise<Feedback[]> => {
        const data = await getAllFeedbacks();
        return data.map((d) => ({
            ...d,
            userName: d.authorName || undefined,
            userEmail: d.authorEmail || undefined,
            message: d.content,
        })) as Feedback[];
    }, []);

    // 손으로 쓰던 isMounted 가드를 useAsyncData에 넘긴다. 실패해도 목록은 빈 배열로
    // 두고 콘솔에만 남기던 동작을 그대로 유지한다(이 화면에는 에러 표면이 없다).
    const { data: feedbacks = [], loading, setData } = useAsyncData<Feedback[]>(fetchFeedbacks, {
        initialData: [],
        onError: (err) => console.error(err),
    });

    /**
     * 쓰기가 성공한 뒤 목록을 그 자리에서 고친다 — 다시 받아오지 않는다.
     * 네 곳(상태 토글·삭제·초안 재생성·답변 발송)이 모두 갱신 함수만 넘기므로
     * SetStateAction 전체가 아니라 갱신 함수만 받는다.
     */
    const setFeedbacks = useCallback(
        (updater: (prev: Feedback[]) => Feedback[]) => setData((prev) => updater(prev ?? [])),
        [setData],
    );

    const handleToggleResolve = useCallback(async (fb: Feedback) => {
        const newStatus = (fb.status === 'read' || fb.status === 'resolved') ? 'unread' : 'resolved';
        try {
            await updateFeedback(fb.id, { status: newStatus });
            setFeedbacks(prev =>
                prev.map(f => f.id === fb.id ? { ...f, status: newStatus } : f)
            );
        } catch (err) {
            console.error('상태 변경 실패:', err);
        }
    }, [setFeedbacks]);

    const handleDelete = useCallback(async () => {
        if (!deleteTarget) return;
        setDeleting(true);
        try {
            await deleteFeedback(deleteTarget.id);
            setFeedbacks(prev => prev.filter(f => f.id !== deleteTarget.id));
        } catch (err) {
            console.error('삭제 실패:', err);
        } finally {
            setDeleting(false);
            setDeleteTarget(null);
        }
    }, [deleteTarget, setFeedbacks]);

    // 필터링
    const filteredRaw = feedbacks.filter(fb => {
        if (filter === 'unread' && (fb.status === 'read' || fb.status === 'resolved')) return false;
        if (filter === 'resolved' && fb.status === 'unread') return false;

        if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase();
            return (
                fb.userName?.toLowerCase().includes(q) ||
                fb.userEmail?.toLowerCase().includes(q) ||
                fb.message?.toLowerCase().includes(q)
            );
        }
        return true;
    });

    // 정렬/그룹핑
    const groupedFeedbacks = useMemo(() => {
        const groups = new Map<string, { key: string; name: string; email: string; orgName: string; items: Feedback[]; unreadCount: number }>();
        for (const fb of filteredRaw) {
            const key = fb.userEmail || fb.authorEmail || fb.userName || fb.authorName || fb.id;
            if (!groups.has(key)) {
                groups.set(key, {
                    key,
                    name: fb.userName || fb.authorName || '이름 없음',
                    email: fb.userEmail || fb.authorEmail || '',
                    orgName: fb.organizationName || orgNames[fb.organizationId || ''] || '',
                    items: [],
                    unreadCount: 0,
                });
            }
            const group = groups.get(key)!;
            group.items.push(fb);
            if (fb.status !== 'read' && fb.status !== 'resolved') group.unreadCount++;
        }

        for (const group of groups.values()) {
            group.items.sort((a, b) => getTime(b) - getTime(a));
        }

        return [...groups.values()].sort(
            (a, b) => getTime(b.items[0]) - getTime(a.items[0])
        );
    }, [filteredRaw, orgNames]);

    const toggleGroup = useCallback((key: string) => {
        setExpandedGroups(prev => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    }, []);

    const handleCopyEmail = useCallback(async (e: React.MouseEvent, email: string) => {
        e.stopPropagation();
        try {
            await navigator.clipboard.writeText(email);
            setCopiedEmail(email);
            setTimeout(() => setCopiedEmail(null), 1500);
        } catch (err) {
            console.error('클립보드 복사 실패:', err);
        }
    }, []);

    const handleCopyMessage = useCallback(async (e: React.MouseEvent, fbId: string, message: string) => {
        e.stopPropagation();
        try {
            await navigator.clipboard.writeText(message);
            setCopiedMessage(fbId);
            setTimeout(() => setCopiedMessage(null), 1500);
        } catch (err) {
            console.error('본문 복사 실패:', err);
        }
    }, []);

    // AI 초안 강제 재생성
    const handleRegenerateDraft = useCallback(async (feedbackId: string) => {
        setRegeneratingDraftId(feedbackId);
        try {
            const response = await regenerateFeedbackDraft(feedbackId);
            
            if (response && response.aiDraft) {
                // 로컬 상태 업데이트
                setFeedbacks(prev => prev.map(f => f.id === feedbackId ? {
                    ...f,
                    aiDraft: response.aiDraft || undefined,
                    aiMatchedFaqId: response.aiMatchedFaqId || null,
                    aiMatchedFaqIndex: undefined,
                    aiConfidence: response.aiConfidence || undefined,
                } : f));
                toast.success('AI 초안이 새롭게 작성되었습니다.');
            } else {
                throw new Error('응답 실패');
            }
        } catch (err) {
            console.error('AI 초안 재생성 실패:', err);
            toast.error('초안을 새로 생성하지 못했습니다. 콘솔 로그를 확인해주세요.');
        } finally {
            setRegeneratingDraftId(null);
        }
    }, [setFeedbacks]);

    // 답변 발송
    const handleSendReply = useCallback(async (feedbackId: string, replyText: string) => {
        setSendingReply(feedbackId);
        setReplyError(null);
        try {
            await sendFeedbackReply(feedbackId, replyText);
            // 로컬 상태 즉시 업데이트
            setFeedbacks(prev =>
                prev.map(f => f.id === feedbackId
                    ? { ...f, reply: replyText, status: 'resolved' as const, repliedBy: 'superAdmin' as const }
                    : f
                )
            );
            toast.success('답변이 성공적으로 발송되었습니다.');
        } catch (err) {
            console.error('답변 발송 실패:', err);
            setReplyError('답변 발송에 실패했습니다. 다시 시도해주세요.');
        } finally {
            setSendingReply(null);
        }
    }, [setFeedbacks]);

    const totalFiltered = groupedFeedbacks.reduce((s, g) => s + g.items.length, 0);
    const unreadCount = feedbacks.filter(f => f.status !== 'read' && f.status !== 'resolved').length;
    const resolvedCount = feedbacks.filter(f => f.status === 'read' || f.status === 'resolved').length;

    const timelineFeedbacks = useMemo(() => {
        return [...filteredRaw].sort((a, b) => getTime(b) - getTime(a));
    }, [filteredRaw]);

    return {
        loading,
        feedbacks,
        searchQuery,
        setSearchQuery,
        filter,
        setFilter,
        selectedImage,
        setSelectedImage,
        deleteTarget,
        setDeleteTarget,
        deleting,
        orgNames,
        expandedId,
        setExpandedId,
        expandedGroups,
        copiedEmail,
        copiedMessage,
        sendingReply,
        replyError,
        regeneratingDraftId,
        handleToggleResolve,
        handleDelete,
        handleSendReply,
        handleRegenerateDraft,
        groupedFeedbacks,
        timelineFeedbacks,
        toggleGroup,
        handleCopyEmail,
        handleCopyMessage,
        totalFiltered,
        unreadCount,
        resolvedCount,
    };
}
