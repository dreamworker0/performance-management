/**
 * AdminNotice — 공지사항 창 (상단 확성기 버튼)
 * 관리자·팀장은 공지를 보내고 보낸 공지와 읽은 사람을 본다. 나머지는 받은 공지만 본다.
 */
import { useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { sendAdminNotice } from '../../lib/api/notifications';
import { useDialog } from '../../hooks/useDialog';
import { useAuth } from '../../hooks/useAuth';
import { resolveEffectiveRole } from '../../lib/saTestMode';
import NoticeList from './NoticeList';
import toast from 'react-hot-toast';

type NoticeTab = 'send' | 'list';
const TABS: Array<{ key: NoticeTab; label: string }> = [
    { key: 'send', label: '공지 보내기' },
    { key: 'list', label: '보낸 공지' },
];
/** 서버(routes/notifications.ts NOTICE_MANAGER_ROLES)와 같은 역할 */
const SENDER_ROLES = ['superAdmin', 'admin', 'teamLeader'];

export default function AdminNotice() {
    const { userData, isSuperAdmin } = useAuth();
    const role = resolveEffectiveRole(userData?.role, isSuperAdmin) ?? '';
    const canSend = SENDER_ROLES.includes(role);
    const [isOpen, setIsOpen] = useState(false);
    const [tab, setTab] = useState<NoticeTab>('send');
    const [title, setTitle] = useState('');
    const [message, setMessage] = useState('');
    const [sending, setSending] = useState(false);
    const titleRef = useRef<HTMLInputElement>(null);

    // 포커스·Escape·포커스 트랩·배경 스크롤 잠금은 useDialog 가 맡는다.
    const { dialogProps, titleId, requestClose } = useDialog({
        open: isOpen,
        onClose: () => setIsOpen(false),
        disableClose: sending,
        initialFocusRef: titleRef,
    });

    const handleSend = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!title.trim() || !message.trim()) {
            toast.error('제목과 내용을 모두 입력해주세요.');
            return;
        }

        setSending(true);
        try {
            // 서버(POST /notifications/admin-notice)가 자기 기관을 강제하므로 orgId 전달 불필요
            await sendAdminNotice(title.trim(), message.trim());

            toast.success('공지사항이 전송되었습니다.');
            setTitle('');
            setMessage('');
            setIsOpen(false);
        } catch (err) {
            console.error('공지 전송 실패:', err);
            toast.error('공지 전송에 실패했습니다.');
        } finally {
            setSending(false);
        }
    };

    return (
        <>
            <button
                onClick={() => { setTab('send'); setIsOpen(true); }}
                className="btn-icon text-surface-500 hover:text-primary-600"
                title="공지사항"
                aria-label="공지사항"
            >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M10.34 15.84c-.688-.06-1.386-.09-2.09-.09H7.5a4.5 4.5 0 1 1 0-9h.75c.704 0 1.402-.03 2.09-.09m0 9.18c.253.962.584 1.892.985 2.783.247.55.06 1.21-.463 1.511l-.657.38c-.551.318-1.26.117-1.527-.461a20.845 20.845 0 0 1-1.44-4.282m3.102.069a18.03 18.03 0 0 1-.59-4.59c0-1.586.205-3.124.59-4.59m0 9.18a23.848 23.848 0 0 1 8.835 2.535M10.34 6.66a23.847 23.847 0 0 0 8.835-2.535m0 0A23.74 23.74 0 0 0 18.795 3m.38 1.125a23.91 23.91 0 0 1 1.014 5.395m-1.014 8.855c-.118.38-.245.754-.38 1.125m.38-1.125a23.91 23.91 0 0 0 1.014-5.395m0-3.46c.495.413.811 1.035.811 1.73 0 .695-.316 1.317-.811 1.73m0-3.46a24.347 24.347 0 0 1 0 3.46" />
                </svg>
            </button>

            {isOpen && createPortal(
                <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 p-4" role="presentation" onClick={requestClose}>
                    <div
                        {...dialogProps}
                        className="bg-white dark:bg-surface-800 rounded-2xl shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto p-6 animate-scale-in"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between mb-4">
                            <h3 id={titleId} className="text-lg font-bold text-surface-900 dark:text-surface-100">📢 공지사항</h3>
                            <button
                                onClick={() => setIsOpen(false)}
                                className="btn-icon text-surface-400 hover:text-surface-600 dark:hover:text-surface-300"
                                aria-label="닫기"
                                disabled={sending}
                            >
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" aria-hidden="true">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                                </svg>
                            </button>
                        </div>

                        {canSend && (
                            <div role="tablist" aria-label="공지사항" className="flex gap-2 mb-4">
                                {TABS.map((t) => (
                                    <button
                                        key={t.key}
                                        type="button"
                                        role="tab"
                                        aria-selected={tab === t.key}
                                        onClick={() => setTab(t.key)}
                                        disabled={sending}
                                        className={`flex-1 min-h-12 rounded-lg text-sm font-medium ${tab === t.key
                                            ? 'bg-primary-600 dark:bg-primary-700 text-white'
                                            : 'bg-surface-100 dark:bg-surface-700 text-surface-600 dark:text-surface-300'}`}
                                    >
                                        {t.label}
                                    </button>
                                ))}
                            </div>
                        )}

                        {canSend && tab === 'send' ? (<>
                            <p className="text-xs text-surface-500 dark:text-surface-400 mb-4">
                                기관 소속 전체 직원에게 알림이 전송됩니다.
                            </p>

                            <form onSubmit={handleSend} className="space-y-3">
                                <div>
                                    <label className="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1">제목</label>
                                    <input
                                        ref={titleRef}
                                        type="text"
                                        value={title}
                                        onChange={(e) => setTitle(e.target.value)}
                                        placeholder="공지 제목을 입력하세요"
                                        className="input w-full"
                                        maxLength={100}
                                        disabled={sending}
                                    />
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1">내용</label>
                                    <textarea
                                        value={message}
                                        onChange={(e) => setMessage(e.target.value)}
                                        placeholder="공지 내용을 입력하세요"
                                        className="input w-full"
                                        rows={4}
                                        maxLength={500}
                                        disabled={sending}
                                    />
                                    <p className="text-xs text-surface-400 mt-1 text-right">{message.length}/500</p>
                                </div>
                                <div className="flex gap-2 pt-2">
                                    <button
                                        type="button"
                                        onClick={() => setIsOpen(false)}
                                        className="btn-secondary flex-1"
                                        disabled={sending}
                                    >
                                        취소
                                    </button>
                                    <button
                                        type="submit"
                                        className="btn-primary flex-1"
                                        disabled={sending}
                                    >
                                        {sending ? '전송 중...' : '📢 공지 전송'}
                                    </button>
                                </div>
                            </form>
                        </>) : (<>
                            <p className="text-xs text-surface-500 dark:text-surface-400 mb-2">
                                {canSend
                                    ? '기관에서 보낸 공지입니다. 공지를 누르면 읽은 사람을 볼 수 있습니다.'
                                    : '받은 공지입니다. 읽으면 관리자와 팀장에게 읽음으로 표시됩니다.'}
                            </p>
                            <NoticeList canManage={canSend} canDeleteAll={canSend && role !== 'teamLeader'} />
                        </>)}
                    </div>
                </div>,
                document.body
            )}
        </>
    );
}
