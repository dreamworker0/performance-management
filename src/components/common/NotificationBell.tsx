import { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from '../../hooks/useAuth';
import {
    getUnreadNotifications, getNotifications, markNotificationRead, markAllNotificationsRead, deleteNotification,
} from '../../lib/api/notifications';
import type { Notification } from '../../types/notification';
import MarkdownText from './MarkdownText';

/** 미읽음 폴링 간격 — 화면이 보이는 동안만 */
const UNREAD_POLL_MS = 5 * 60_000;

const URL_REGEX = /(https?:\/\/[^\s]+)/g;

function renderMessageWithLinks(text: string) {
    if (!text) return null;
    const parts = text.split(URL_REGEX);
    return parts.map((part, i) => {
        if (part.match(URL_REGEX)) {
            return (
                <a
                    key={i}
                    href={part}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary-500 hover:text-primary-600 dark:text-primary-400 dark:hover:text-primary-300 underline break-all"
                    onClick={(e) => e.stopPropagation()}
                >
                    {part}
                </a>
            );
        }
        return <span key={i}>{part}</span>;
    });
}

/** 알림 유형별 아이콘 반환 */
function getNotificationIcon(type?: string) {
    switch (type) {
        case 'feedback_reply': return '💬';
        case 'approval': return '✅';
        case 'rejection': return '❌';
        case 'admin_notice': return '📢';
        default: return 'ℹ️';
    }
}

export default function NotificationBell() {
    const { user } = useAuth();
    const [notifications, setNotifications] = useState<Notification[]>([]);
    const [isOpen, setIsOpen] = useState(false);
    const [allNotifications, setAllNotifications] = useState<Notification[]>([]);
    const containerRef = useRef<HTMLDivElement>(null);

    // 미읽음 폴링 — 2026-10-16 Firestore 실시간 구독(onSnapshot)을 PG API 폴링으로 바꿨다(Firestore 종결 A4).
    // 인앱 알림은 관리자 공지·피드백 답변뿐이라 초 단위 즉시성이 필요 없다(공지는 FCM 푸시로도 간다).
    // 화면이 보일 때만 묻는다 — 처음·탭 복귀 때 한 번, 그 뒤 5분마다.
    // pollSeq: 종을 열어 "전부 읽음" 처리한 뒤에 그 전에 출발한 폴링 응답이 배지를 되살리지 않게 한다.
    const pollSeq = useRef(0);

    useEffect(() => {
        if (!user) return;

        let timer: ReturnType<typeof setInterval> | null = null;
        let cancelled = false;

        const poll = () => {
            const seq = pollSeq.current;
            getUnreadNotifications()
                .then((unread) => {
                    if (!cancelled && seq === pollSeq.current) setNotifications(unread);
                })
                .catch(() => { /* 배지는 다음 폴링에 다시 맞춘다 — apiFetch 가 오류 보고를 맡는다 */ });
        };

        const startWatch = () => {
            if (timer) return;
            poll();
            timer = setInterval(poll, UNREAD_POLL_MS);
        };

        const stopWatch = () => {
            if (timer) {
                clearInterval(timer);
                timer = null;
            }
        };

        const handleVisibility = () => {
            if (document.visibilityState === 'visible') {
                startWatch();
            } else {
                stopWatch();
            }
        };

        // 초기 마운트 시 가시성 체크 후 시작
        if (document.visibilityState === 'visible') {
            startWatch();
        }

        document.addEventListener('visibilitychange', handleVisibility);

        return () => {
            cancelled = true;
            document.removeEventListener('visibilitychange', handleVisibility);
            stopWatch();
        };
    }, [user]);

    // 외부 클릭 감지
    const handleClickOutside = useCallback((e: MouseEvent | TouchEvent) => {
        if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
            setIsOpen(false);
        }
    }, []);

    useEffect(() => {
        if (isOpen) {
            document.addEventListener('mousedown', handleClickOutside);
            document.addEventListener('touchstart', handleClickOutside);
        }
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('touchstart', handleClickOutside);
        };
    }, [isOpen, handleClickOutside]);

    const handleOpen = async () => {
        setIsOpen(!isOpen);
        if (!isOpen && user) {
            // 읽지 않은 알림 모두 읽음 처리 → 뱃지 숫자 즉시 제거
            pollSeq.current += 1;
            setNotifications([]);
            // 배지가 0 이어도 부른다 — 마지막 폴링 뒤에 온 알림은 배지에 아직 없을 수 있다
            await markAllNotificationsRead().catch(() => { });
            try {
                const all = await getNotifications();
                setAllNotifications(all.map(n => ({ ...n, read: true })));
            } catch {
                // 목록을 못 받으면 "알림이 없습니다"로 남는다 — 다시 열면 다시 받는다
            }
        }
    };

    const handleMarkRead = async (id: string) => {
        await markNotificationRead(id);
        setAllNotifications(prev =>
            prev.map(n => n.id === id ? { ...n, read: true } : n)
        );
    };

    const handleDelete = async (e: React.MouseEvent, id: string) => {
        e.stopPropagation();
        try {
            await deleteNotification(id);
            setAllNotifications(prev => prev.filter(n => n.id !== id));
            setNotifications(prev => prev.filter(n => n.id !== id));
        } catch (error) {
            console.error('Failed to delete notification:', error);
        }
    };

    const unreadCount = notifications.length;

    return (
        <div className="relative" ref={containerRef}>
            <button
                onClick={handleOpen}
                className="relative btn-icon text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:text-surface-300"
                aria-label={`알림${unreadCount > 0 ? ` (${unreadCount}건 읽지 않음)` : ''}`}
            >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0" />
                </svg>
                {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 dark:bg-red-600 text-white text-xs font-bold rounded-full flex items-center justify-center animate-scale-in">
                        {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                )}
            </button>

            {isOpen && (
                <div className="notification-dropdown">
                    <div className="p-4 border-b border-surface-100 dark:border-surface-700">
                        <h3 className="font-semibold text-surface-800 dark:text-surface-200">알림</h3>
                    </div>
                    {allNotifications.length === 0 ? (
                        <div className="p-8 text-center text-sm text-surface-400">
                            알림이 없습니다
                        </div>
                    ) : (
                        <div className="divide-y divide-surface-50 dark:divide-surface-700">
                            {allNotifications.map(n => {
                                const icon = getNotificationIcon(n.type);
                                return (
                                    <div
                                        key={n.id}
                                        onClick={() => !n.read && handleMarkRead(n.id)}
                                        className={`p-4 cursor-pointer transition-colors ${n.read ? 'bg-white dark:bg-surface-800' : 'bg-primary-50/50 dark:bg-primary-900/20'
                                            } hover:bg-surface-50 dark:hover:bg-surface-700`}
                                    >
                                        <div className="flex items-start gap-2">
                                            <span className="text-base mt-0.5 shrink-0">{icon}</span>
                                            <div className="min-w-0 flex-1 pr-4">
                                                <div className="flex justify-between items-start gap-2">
                                                    <p className="text-sm font-medium text-surface-800 dark:text-surface-200">{n.title}</p>
                                                    <button
                                                        onClick={(e) => handleDelete(e, n.id)}
                                                        className="text-surface-400 hover:text-red-500 transition-colors p-1 -mr-2"
                                                        aria-label="알림 삭제"
                                                    >
                                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                                                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                                                        </svg>
                                                    </button>
                                                </div>
                                                {/* 의견 답변은 운영자가 서식(마크다운)을 넣어 쓴다 — 서식대로 그린다.
                                                    관리자 공지 등 다른 알림은 지금처럼 글자 + 맨 주소 링크로 둔다 */}
                                                {n.type === 'feedback_reply' ? (
                                                    <MarkdownText
                                                        text={n.message}
                                                        size="xs"
                                                        stopLinkPropagation
                                                        className="text-xs text-surface-500 dark:text-surface-400 mt-1 leading-relaxed"
                                                    />
                                                ) : (
                                                    <p className="text-xs text-surface-500 dark:text-surface-400 mt-1 break-words whitespace-pre-wrap leading-relaxed">
                                                        {renderMessageWithLinks(n.message)}
                                                    </p>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
