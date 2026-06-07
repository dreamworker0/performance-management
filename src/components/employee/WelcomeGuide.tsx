/**
 * WelcomeGuide — 첫 방문 시 1회 표시되는 웰컴 가이드 카드
 */

interface WelcomeGuideProps {
    onDismiss: () => void;
}

export default function WelcomeGuide({ onDismiss }: WelcomeGuideProps) {
    return (
        <div className="glass-card border-2 border-primary-200 p-5 mb-5 animate-fade-in relative">
            <button
                onClick={onDismiss}
                className="absolute top-3 right-3 p-1 rounded-lg text-surface-400 hover:text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-700 transition-colors"
                title="닫기"
            >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                </svg>
            </button>
            <h3 className="text-base font-bold text-surface-900 dark:text-surface-100 mb-3">👋 환영합니다!</h3>
            <div className="space-y-2.5 text-sm text-surface-600 dark:text-surface-400">
                <div className="flex items-start gap-3">
                    <span className="w-7 h-7 rounded-lg bg-primary-100 dark:bg-primary-900/30 flex items-center justify-center text-sm flex-shrink-0">📋</span>
                    <div>
                        <p className="font-medium text-surface-800 dark:text-surface-200">담당 사업 확인</p>
                        <p className="text-xs text-surface-400">오늘 진행할 사업과 등록된 이용자 명단을 먼저 확인하세요!</p>
                    </div>
                </div>
                <div className="flex items-start gap-3">
                    <span className="w-7 h-7 rounded-lg bg-accent-100 dark:bg-accent-900/30 flex items-center justify-center text-sm flex-shrink-0">✅</span>
                    <div>
                        <p className="font-medium text-surface-800 dark:text-surface-200">실적 입력</p>
                        <p className="text-xs text-surface-400">출석부에서 참석한 이용자를 체크하거나 개별 실적을 입력하면 끝이에요.</p>
                    </div>
                </div>
                <div className="flex items-start gap-3">
                    <span className="w-7 h-7 rounded-lg bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center text-sm flex-shrink-0">📊</span>
                    <div>
                        <p className="font-medium text-surface-800 dark:text-surface-200">자동 집계</p>
                        <p className="text-xs text-surface-400">입력한 실적은 자동으로 집계되어 통계에 바로 반영된답니다.</p>
                    </div>
                </div>
            </div>
        </div>
    );
}
