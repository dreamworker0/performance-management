/**
 * NoticeList — 공지 모아보기.
 * 관리자·팀장에게는 기관의 모든 공지와 읽은 사람을, 직원에게는 받은 공지를 보여준다.
 * 무엇을 볼 수 있는지는 서버가 역할로 가른다 — canManage 는 표시만 바꾼다.
 */
import { useEffect, useRef, useState } from 'react';
import { deleteNotice, getNotices, getNoticeReaders, markNoticeRead } from '../../lib/api/notifications';
import type { OrgNotice, NoticeReader } from '../../types/notification';
import { formatTimestampFull } from '../../lib/dateUtils';
import LinkedText from '../common/LinkedText';
import toast from 'react-hot-toast';

function ReaderNames({ label, readers }: { label: string; readers: NoticeReader[] }) {
    return (
        <div>
            <p className="text-xs font-semibold text-surface-600 dark:text-surface-300">{label} {readers.length}명</p>
            <ul className="mt-1 flex flex-wrap gap-1">
                {readers.map((r) => (
                    <li
                        key={r.userId}
                        title={r.readAt ? `${formatTimestampFull(r.readAt)} 읽음` : undefined}
                        className="px-2 py-0.5 rounded-full text-xs bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-600 text-surface-700 dark:text-surface-300"
                    >
                        {r.name}
                    </li>
                ))}
            </ul>
        </div>
    );
}

/** 공지를 펼쳤을 때만 명단을 받는다. */
function NoticeReaders({ noticeId }: { noticeId: string }) {
    const [readers, setReaders] = useState<NoticeReader[] | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let cancelled = false;
        getNoticeReaders(noticeId)
            .then((list) => { if (!cancelled) setReaders(list); })
            .catch(() => { if (!cancelled) setFailed(true); });
        return () => { cancelled = true; };
    }, [noticeId]);

    if (failed) return <p className="text-xs text-red-600 dark:text-red-400">읽은 사람을 불러오지 못했습니다.</p>;
    if (!readers) return <p className="text-xs text-surface-500 dark:text-surface-400">읽은 사람을 불러오는 중...</p>;
    return (
        <div className="space-y-2">
            <ReaderNames label="안 읽음" readers={readers.filter((r) => !r.readAt)} />
            <ReaderNames label="읽음" readers={readers.filter((r) => r.readAt)} />
        </div>
    );
}

/** 삭제 버튼과 확인. 공지 창 안이라 확인 창을 겹쳐 띄우지 않고 그 자리에서 묻는다. */
function NoticeDelete({ noticeId, onDeleted }: { noticeId: string; onDeleted: () => void }) {
    const [asking, setAsking] = useState(false);
    const [deleting, setDeleting] = useState(false);

    const handleDelete = async () => {
        setDeleting(true);
        try {
            await deleteNotice(noticeId);
            toast.success('공지를 삭제했습니다.');
            onDeleted();
        } catch (err) {
            console.error('공지 삭제 실패:', err);
            toast.error('공지를 삭제하지 못했습니다.');
            setDeleting(false);
        }
    };

    if (!asking) {
        return (
            <button
                type="button"
                onClick={() => setAsking(true)}
                className="min-h-12 px-3 -ml-3 text-sm font-medium text-red-600 dark:text-red-400 hover:underline"
            >
                공지 삭제
            </button>
        );
    }
    return (
        <div role="group" aria-label="공지 삭제 확인">
            <p className="text-sm text-surface-700 dark:text-surface-300">
                이 공지를 삭제할까요? 직원의 공지 목록과 알림에서도 사라지며 되돌릴 수 없습니다. 휴대폰에 이미 뜬 알림은 남을 수 있습니다.
            </p>
            <div className="flex gap-2 mt-2">
                <button type="button" onClick={() => setAsking(false)} disabled={deleting} className="btn-secondary flex-1">취소</button>
                <button type="button" onClick={handleDelete} disabled={deleting} className="btn-danger flex-1">
                    {deleting ? '삭제 중...' : '삭제'}
                </button>
            </div>
        </div>
    );
}

export default function NoticeList({ canManage, canDeleteAll = false }: { canManage: boolean; canDeleteAll?: boolean }) {
    const [notices, setNotices] = useState<OrgNotice[]>([]);
    const [nextCursor, setNextCursor] = useState<string | null>(null);
    const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
    const [loadingMore, setLoadingMore] = useState(false);
    // 상태는 다음 렌더에야 바뀐다 — 연달아 누르면 같은 쪽을 두 번 받지 않게 바로 막는다.
    const loadingMoreRef = useRef(false);
    const [moreFailed, setMoreFailed] = useState(false);
    const [openId, setOpenId] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        getNotices()
            .then((page) => {
                if (cancelled) return;
                setNotices(page.items);
                setNextCursor(page.nextCursor);
                setStatus('ready');
            })
            .catch(() => { if (!cancelled) setStatus('error'); });
        return () => { cancelled = true; };
    }, []);

    const loadMore = async () => {
        if (!nextCursor || loadingMoreRef.current) return;
        loadingMoreRef.current = true;
        setLoadingMore(true);
        setMoreFailed(false);
        try {
            const page = await getNotices(nextCursor);
            setNotices((prev) => [...prev, ...page.items]);
            setNextCursor(page.nextCursor);
        } catch {
            setMoreFailed(true);
        } finally {
            loadingMoreRef.current = false;
            setLoadingMore(false);
        }
    };

    const toggle = (notice: OrgNotice) => {
        if (openId === notice.id) { setOpenId(null); return; }
        setOpenId(notice.id);
        if (!notice.unread) return;
        markNoticeRead(notice.id)
            .then(() => setNotices((prev) => prev.map((n) => (n.id === notice.id ? { ...n, unread: false } : n))))
            .catch(() => { /* 표시를 남겨 두면 다시 펼칠 때 한 번 더 보낸다 */ });
    };

    if (status === 'loading') return <p className="py-10 text-center text-sm text-surface-500 dark:text-surface-400">공지를 불러오는 중...</p>;
    if (status === 'error') return <p role="alert" className="py-10 text-center text-sm text-red-600 dark:text-red-400">공지를 불러오지 못했습니다. 창을 닫았다가 다시 열어주세요.</p>;
    if (notices.length === 0) return <p className="py-10 text-center text-sm text-surface-500 dark:text-surface-400">{canManage ? '보낸 공지가 없습니다.' : '받은 공지가 없습니다.'}</p>;

    return (
        <div>
            <ul className="divide-y divide-surface-100 dark:divide-surface-700">
                {notices.map((n) => {
                    const isOpen = openId === n.id;
                    return (
                        <li key={n.id}>
                            <button
                                type="button"
                                onClick={() => toggle(n)}
                                aria-expanded={isOpen}
                                className="w-full min-h-12 py-3 px-1 text-left hover:bg-surface-50 dark:hover:bg-surface-700/50"
                            >
                                <span className="flex items-start justify-between gap-3">
                                    <span className="min-w-0 text-sm font-medium text-surface-800 dark:text-surface-200 break-words">
                                        {n.unread && <span className="mr-1.5 text-xs font-semibold text-primary-600 dark:text-primary-400">안 읽음</span>}
                                        {n.title}
                                    </span>
                                    {n.recipientCount !== undefined && (
                                        <span className="shrink-0 text-xs text-surface-500 dark:text-surface-400">읽음 {n.readCount ?? 0}/{n.recipientCount}명</span>
                                    )}
                                </span>
                                <span className="block mt-0.5 text-xs text-surface-500 dark:text-surface-400">
                                    {n.senderName ?? '탈퇴한 사용자'} · {formatTimestampFull(n.createdAt)}
                                </span>
                            </button>
                            {isOpen && (
                                <div className="mb-3 p-3 rounded-lg bg-surface-50 dark:bg-surface-900/50 space-y-3">
                                    <p className="text-sm text-surface-700 dark:text-surface-300 whitespace-pre-wrap break-words leading-relaxed">
                                        <LinkedText text={n.message} />
                                    </p>
                                    {canManage && (
                                        <div className="pt-3 border-t border-surface-200 dark:border-surface-700">
                                            <NoticeReaders noticeId={n.id} />
                                        </div>
                                    )}
                                    {canManage && (canDeleteAll || n.sentByMe) && (
                                        <div className="pt-2 border-t border-surface-200 dark:border-surface-700">
                                            <NoticeDelete
                                                noticeId={n.id}
                                                onDeleted={() => setNotices((prev) => prev.filter((x) => x.id !== n.id))}
                                            />
                                        </div>
                                    )}
                                </div>
                            )}
                        </li>
                    );
                })}
            </ul>
            {moreFailed && <p role="alert" className="mt-2 text-center text-xs text-red-600 dark:text-red-400">다음 공지를 불러오지 못했습니다.</p>}
            {nextCursor && (
                <button type="button" onClick={loadMore} disabled={loadingMore} className="btn-secondary w-full mt-3">
                    {loadingMore ? '불러오는 중...' : '이전 공지 더 보기'}
                </button>
            )}
        </div>
    );
}
