/**
 * PersonalSettings — 개인 설정 (모든 역할 접근 가능)
 * 기관 설정(Settings)과 분리된, 로그인 사용자 본인용 설정.
 * 항목: 내 계정 · 알림 수신 · 다크 모드(테마) · 앱 정보
 * 모바일 더보기(MorePage)와 동일한 훅을 재사용한다.
 */
import { useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { logout } from '../../lib/auth';
import { useTheme } from '../../hooks/useTheme';
import useNotification from '../../hooks/useNotification';
import { useToast } from '../../hooks/useToast';
import FeedbackForm from '../common/FeedbackForm';
import UserManual from '../common/UserManual';
import AskAIModal from '../common/AskAIModal';
import {
  UserIcon, LogoutIcon, BookOpenIcon, SparklesIcon, ChatIcon,
  BellIcon, MoonIcon, SunIcon, CodeIcon,
} from '../icons';

const ROLE_LABEL: Record<string, string> = {
  admin: '관리자',
  teamLeader: '팀장',
  employee: '직원',
  instructor: '강사',
  nutritionist: '영양사',
  superAdmin: '슈퍼관리자',
};

export default function PersonalSettings() {
  const { user, userData } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const { permission, requestPermission } = useNotification();
  const { showToast } = useToast();
  const [showFeedback, setShowFeedback] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [showAskAI, setShowAskAI] = useState(false);

  const notifApiAvailable = typeof window !== 'undefined' && 'Notification' in window;
  const role = userData?.role;
  const roleLabel = role ? ROLE_LABEL[role] ?? role : null;
  const manualRole = role === 'admin' || role === 'teamLeader' ? 'admin' : 'employee';

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-surface-900 dark:text-surface-100">개인 설정</h1>
        <p className="text-sm text-surface-500 dark:text-surface-400 mt-0.5">
          내 계정과 화면·알림 등 본인에게만 적용되는 설정입니다.
        </p>
      </div>

      {/* 내 계정 */}
      <section className="glass-card p-5">
        <h2 className="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-3">내 계정</h2>
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 bg-primary-100 dark:bg-primary-900/40 rounded-full flex items-center justify-center flex-shrink-0">
            <UserIcon className="w-6 h-6 text-primary-600 dark:text-primary-400" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="text-sm font-semibold text-surface-800 dark:text-surface-200 truncate">
                {userData?.name || user?.displayName || '사용자'}
              </p>
              {roleLabel && (
                <span className="text-[11px] px-1.5 py-0.5 rounded bg-surface-200 text-surface-600 dark:bg-surface-700 dark:text-surface-300">
                  {roleLabel}
                </span>
              )}
            </div>
            <p className="text-xs text-surface-500 dark:text-surface-400 truncate">{user?.email || ''}</p>
          </div>
          <button
            onClick={logout}
            className="flex-shrink-0 flex items-center gap-1.5 text-xs text-red-500 hover:text-red-600 dark:text-red-400 dark:hover:text-red-300 px-3 py-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors"
          >
            <LogoutIcon className="w-4 h-4" />
            로그아웃
          </button>
        </div>
      </section>

      {/* 화면 · 알림 */}
      <section className="glass-card divide-y divide-surface-100 dark:divide-surface-700">
        {/* 알림 수신 설정 */}
        {notifApiAvailable && (
          <div
            className="flex items-center justify-between p-4 cursor-pointer hover:bg-surface-50 dark:hover:bg-surface-700/50 transition-colors"
            onClick={() => {
              if (permission === 'default') {
                requestPermission();
              } else {
                const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
                const isAndroid = /Android/.test(navigator.userAgent);
                if (isIOS) showToast('설정 → 알림에서 이 앱의 알림을 변경할 수 있습니다.', 'info');
                else if (isAndroid) showToast('앱 아이콘을 길게 눌러 앱 정보 → 알림에서 변경할 수 있습니다.', 'info');
                else showToast('주소창 왼쪽 🔒 아이콘을 눌러 알림을 변경할 수 있습니다.', 'info');
              }
            }}
          >
            <div className="flex items-center gap-3">
              <BellIcon className={`w-5 h-5 ${permission === 'granted' ? 'text-blue-500' : 'text-surface-400'}`} />
              <span className="text-sm text-surface-700 dark:text-surface-300">알림 수신</span>
            </div>
            {permission === 'default' ? (
              <span className="text-xs font-medium text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30 px-2.5 py-1 rounded-full">활성화</span>
            ) : permission === 'granted' ? (
              <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30 px-2.5 py-1 rounded-full">켜짐</span>
            ) : (
              <span className="text-xs font-medium text-red-500 dark:text-red-400 bg-red-50 dark:bg-red-900/30 px-2.5 py-1 rounded-full">꺼짐</span>
            )}
          </div>
        )}

        {/* 다크 모드 토글 */}
        <div className="flex items-center justify-between p-4">
          <div className="flex items-center gap-3">
            {isDark ? <MoonIcon className="w-5 h-5 text-amber-400" /> : <SunIcon className="w-5 h-5 text-amber-500" />}
            <span className="text-sm text-surface-700 dark:text-surface-300">{isDark ? '다크 모드' : '라이트 모드'}</span>
          </div>
          <button
            onClick={toggleTheme}
            className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors duration-300 focus:outline-none ${isDark ? 'bg-primary-600' : 'bg-surface-200'}`}
          >
            <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-md transition-transform duration-300 ${isDark ? 'translate-x-6' : 'translate-x-1'}`} />
          </button>
        </div>
      </section>

      {/* 앱 정보 · 도움말 */}
      <section className="glass-card divide-y divide-surface-100 dark:divide-surface-700">
        <div className="px-4 pt-4 pb-2">
          <h2 className="text-sm font-semibold text-surface-900 dark:text-surface-100">앱 정보 · 도움말</h2>
        </div>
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
        <div className="flex items-center justify-center gap-2 text-xs text-surface-400 p-4">
          <CodeIcon className="w-4 h-4" />
          <span>실적관리 프로그램 · 소셜프리즘</span><span>·</span>
          <a href="mailto:ehsheh@gmail.com" className="text-primary-500 hover:text-primary-700 transition-colors">ehsheh@gmail.com</a>
        </div>
      </section>

      {showFeedback && <FeedbackForm onClose={() => setShowFeedback(false)} />}
      {showManual && <UserManual role={manualRole} onClose={() => setShowManual(false)} />}
      <AskAIModal isOpen={showAskAI} onClose={() => setShowAskAI(false)} />
    </div>
  );
}
