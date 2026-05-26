import { format } from 'date-fns';
import { ko } from 'date-fns/locale';
import { useAuth } from '../../hooks/useAuth';
import { useNavigate } from 'react-router-dom';

// TODO: 오늘 입력한 실적 요약 (4종 집계), 최근 실적 목록, 빠른 입력 버튼 구현 예정

export default function TodayDashboard() {
    const { userData } = useAuth();
    const navigate = useNavigate();
    const today = format(new Date(), 'yyyy년 M월 d일 (EEEE)', { locale: ko });

    return (
        <div className="space-y-4">
            <div>
                <p className="text-xs text-surface-400">{today}</p>
                <h1 className="text-lg font-semibold text-surface-900 dark:text-surface-100 mt-0.5">
                    안녕하세요, {userData?.name ?? ''}님
                </h1>
            </div>

            {/* 오늘 실적 요약 (TODO) */}
            <div className="grid grid-cols-2 gap-3">
                {[
                    { label: '프로그램 참여', color: 'bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300' },
                    { label: '상담', color: 'bg-green-50 dark:bg-green-950 text-green-700 dark:text-green-300' },
                    { label: '급식·식사', color: 'bg-orange-50 dark:bg-orange-950 text-orange-700 dark:text-orange-300' },
                    { label: '방문·재가', color: 'bg-purple-50 dark:bg-purple-950 text-purple-700 dark:text-purple-300' },
                ].map(card => (
                    <div key={card.label} className={`${card.color} rounded-xl p-4`}>
                        <p className="text-xs font-medium opacity-70">{card.label}</p>
                        <p className="text-2xl font-bold mt-1">—</p>
                        <p className="text-xs opacity-60">오늘</p>
                    </div>
                ))}
            </div>

            {/* 빠른 실적 입력 */}
            <button
                onClick={() => navigate('/employee/input')}
                className="w-full py-3 rounded-xl bg-primary-600 text-white font-medium text-sm hover:bg-primary-700 active:bg-primary-800 transition-colors"
            >
                + 실적 입력하기
            </button>

            {/* 최근 입력 실적 목록 (TODO) */}
            <div className="rounded-xl border border-surface-200 dark:border-surface-700 p-4 text-center text-surface-400 text-sm">
                최근 입력 실적이 여기에 표시됩니다.
            </div>
        </div>
    );
}
