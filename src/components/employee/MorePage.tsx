/**
 * MorePage — 더보기 페이지
 */
import { useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { logout } from '../../lib/auth';
import { useTheme } from '../../hooks/useTheme';
import { useFontSize } from '../../hooks/useFontSize';
import { leaveOrg } from '../../lib/api/users';
import useNotification from '../../hooks/useNotification';
import { useConfirm } from '../../hooks/useConfirm';
import { ADMIN_MENU_ENTRY_LABEL } from '../../lib/adminMenuGuide';
import { useAdminAccess } from '../../hooks/useAdminAccess';
import FeedbackForm from '../common/FeedbackForm';
import UserManual from '../common/UserManual';
import AskAIModal from '../common/AskAIModal';
import toast from 'react-hot-toast';
import {
    UserIcon, LogoutIcon, BookOpenIcon, SparklesIcon, ChatIcon,
    BellIcon, MoonIcon, SunIcon, Bars3BottomLeftIcon, ArrowUturnLeftIcon, CodeIcon,
    ArrowsRightLeftIcon,
} from '../icons';

export default function MorePage() {
    const { user, userData } = useAuth();
    const [showFeedback, setShowFeedback] = useState(false);
    const [showManual, setShowManual] = useState(false);
    const [showAskAI, setShowAskAI] = useState(false);
    const { permission, requestPermission } = useNotification();
    const { isDark, toggleTheme } = useTheme();
    const { fontSize, setSize } = useFontSize();
    const { confirm } = useConfirm();
    const { hasAdminAccess, openAdmin } = useAdminAccess();
    const notifApiAvailable = typeof window !== 'undefined' && 'Notification' in window;

    return (
        <div className="max-w-lg mx-auto animate-fade-in space-y-3">
            <h1 className="text-lg font-bold text-surface-900 dark:text-surface-100 mb-2">더보기</h1>

            {/* 로그인 계정 정보 */}
            <div className="glass-card p-4 flex items-center gap-3">
                <div className="w-10 h-10 bg-primary-100 dark:bg-primary-900/40 rounded-full flex items-center justify-center shrink-0">
                    <UserIcon className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                </div>
                <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-surface-800 dark:text-surface-200 truncate">{userData?.name || user?.displayName || '사용자'}</p>
                    <p className="text-xs text-surface-500 dark:text-surface-400 truncate">{user?.email || ''}</p>
                </div>
                <button onClick={logout} className="shrink-0 flex items-center gap-1.5 text-xs text-red-500 hover:text-red-600 dark:text-red-400 dark:hover:text-red-300 px-3 py-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors">
                    <LogoutIcon className="w-4 h-4" />
                    로그아웃
                </button>
            </div>

            {/* 관리 메뉴 진입로 — 상단 ⇄ 아이콘만으로는 찾기 어려워 권한 받은 직원에게 글로 한 번 더 보여 준다 */}
            {hasAdminAccess && (
                <button
                    type="button"
                    onClick={openAdmin}
                    className="glass-card w-full min-h-[48px] flex items-center gap-3 p-4 text-left hover:bg-primary-50 dark:hover:bg-primary-900/30 transition-colors"
                >
                    <div className="w-10 h-10 bg-primary-100 dark:bg-primary-900/40 rounded-full flex items-center justify-center shrink-0">
                        <ArrowsRightLeftIcon className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                    </div>
                    <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-primary-700 dark:text-primary-300">{ADMIN_MENU_ENTRY_LABEL}</p>
                        <p className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">
                            이용자 관리·단체 관리처럼 권한을 받은 메뉴는 여기서 등록하고 고칠 수 있어요.
                        </p>
                    </div>
                </button>
            )}

            <div className="glass-card divide-y divide-surface-100 dark:divide-surface-700">
                <button onClick={() => setShowManual(true)} className="w-full flex items-center gap-3 p-4 hover:bg-blue-50 dark:hover:bg-blue-900/30 transition-colors text-left">
                    <BookOpenIcon className="w-5 h-5 text-blue-400" />
                    <span className="text-sm text-blue-600 dark:text-blue-400">사용 설명서</span>
                </button>
                <button onClick={() => setShowAskAI(true)} className="w-full flex items-center gap-3 p-4 hover:bg-blue-50 dark:hover:bg-blue-900/30 transition-colors text-left">
                    <SparklesIcon className="w-5 h-5 text-blue-400" />
                    <span className="text-sm text-blue-600 dark:text-blue-400">AI에게 물어보기</span>
                </button>
                <button onClick={() => setShowFeedback(true)} className="w-full flex items-center gap-3 p-4 hover:bg-primary-50 dark:hover:bg-primary-900/30 transition-colors text-left">
                    <ChatIcon className="w-5 h-5 text-primary-400" />
                    <span className="text-sm text-primary-600 dark:text-primary-400">개발자에게 건의하기</span>
                </button>
                {/* 알림 설정 */}
                {notifApiAvailable && (
                    <div className="flex items-center justify-between p-4 cursor-pointer hover:bg-surface-50 dark:hover:bg-surface-700 transition-colors" onClick={() => {
                        if (permission === 'default') { requestPermission(); }
                        else {
                            const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
                            const isAndroid = /Android/.test(navigator.userAgent);
                            if (isIOS) toast('설정 → 알림에서 이 앱의 알림을 변경할 수 있습니다.', { icon: 'ℹ️' });
                            else if (isAndroid) toast('앱 아이콘을 길게 눌러 앱 정보 → 알림에서 변경할 수 있습니다.', { icon: 'ℹ️' });
                            else toast('주소창 왼쪽 🔒 아이콘을 눌러 알림을 변경할 수 있습니다.', { icon: 'ℹ️' });
                        }
                    }}>
                        <div className="flex items-center gap-3">
                            <BellIcon className={`w-5 h-5 ${permission === 'granted' ? 'text-blue-500' : 'text-surface-400'}`} />
                            <span className="text-sm text-surface-700 dark:text-surface-300">알림</span>
                        </div>
                        {permission === 'default' ? (<span className="text-xs font-medium text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30 px-2.5 py-1 rounded-full">활성화</span>)
                            : permission === 'granted' ? (<span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30 px-2.5 py-1 rounded-full">켜짐</span>)
                                : (<span className="text-xs font-medium text-red-500 dark:text-red-400 bg-red-50 dark:bg-red-900/30 px-2.5 py-1 rounded-full">꺼짐</span>)}
                    </div>
                )}
                {/* 다크 모드 토글 */}
                <div className="flex items-center justify-between p-4">
                    <div className="flex items-center gap-3">
                        {isDark ? (<MoonIcon className="w-5 h-5 text-amber-400" />)
                            : (<SunIcon className="w-5 h-5 text-amber-500" />)}
                        <span className="text-sm text-surface-700 dark:text-surface-300">{isDark ? '다크 모드' : '라이트 모드'}</span>
                    </div>
                    <button onClick={toggleTheme} className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors duration-300 focus:outline-hidden ${isDark ? 'bg-primary-600' : 'bg-surface-200'}`}>
                        <span className={`inline-block h-5 w-5  rounded-full bg-white shadow-md transition-transform duration-300 ${isDark ? 'translate-x-6' : 'translate-x-1'}`} />
                    </button>
                </div>


                {/* 글자 크기 */}
                <div className="flex items-center justify-between p-4">
                    <div className="flex items-center gap-3">
                        <Bars3BottomLeftIcon className="w-5 h-5 text-surface-400" />
                        <span className="text-sm text-surface-700 dark:text-surface-300">글자 크기</span>
                    </div>
                    <div className="flex rounded-lg border border-surface-200 dark:border-surface-600 overflow-hidden">
                        {[{ key: 'small', label: '작게' }, { key: 'normal', label: '보통' }, { key: 'large', label: '크게' }].map(opt => (
                            <button key={opt.key} onClick={() => setSize(opt.key as 'small' | 'normal' | 'large')} className={`px-3 py-1.5 text-xs font-medium transition-colors ${fontSize === opt.key ? 'bg-primary-600 text-white' : 'bg-surface-50 dark:bg-surface-700 text-surface-600 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-600'}`}>{opt.label}</button>
                        ))}
                    </div>
                </div>
                <button onClick={async () => {
                    if (!await confirm({ message: '정말 이 기관에서 나가시겠습니까?\n나가면 다시 초대 코드를 입력해야 합니다.', confirmColor: 'warning' })) return;
                    try {
                        // 서버가 PG(정본)·Firestore 미러를 함께 처리한다.
                        // 하드 리로드로 /me를 재조회해 초대 코드 화면으로 진입한다.
                        await leaveOrg();
                        window.location.assign('/');
                    } catch (err) {
                        console.error('기관 나가기 실패:', err);
                        toast.error('기관 나가기에 실패했습니다.');
                    }
                }} className="w-full flex items-center gap-3 p-4 hover:bg-orange-50 dark:hover:bg-orange-900/30 transition-colors text-left">
                    <ArrowUturnLeftIcon className="w-5 h-5 text-orange-400" />
                    <span className="text-sm text-orange-600 dark:text-orange-400">기관 나가기</span>
                </button>
            </div>

            {/* 제작자 정보 */}
            <div className="mt-6 flex items-center justify-center gap-2 text-xs text-surface-400">
                <CodeIcon className="w-4 h-4" />
                <span>제작자: 소셜프리즘</span><span>·</span>
                <a href="mailto:ehsheh@gmail.com" className="text-primary-500 hover:text-primary-700 transition-colors">ehsheh@gmail.com</a>
            </div>

            {showFeedback && <FeedbackForm onClose={() => setShowFeedback(false)} />}
            {showManual && <UserManual role="employee" onClose={() => setShowManual(false)} />}
            <AskAIModal isOpen={showAskAI} onClose={() => setShowAskAI(false)} />
        </div>
    );
}
