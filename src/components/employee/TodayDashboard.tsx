import { format } from 'date-fns';
import { ko } from 'date-fns/locale';
import { useNavigate } from 'react-router-dom';
import { useTodayDashboard } from './hooks/useTodayDashboard';
import { RECORD_TYPE_LABEL, RECORD_TYPE_BADGE_CLASS, type RecordType } from '../../types/performance';
import { SkeletonBox, SkeletonList } from '../common/Skeleton';

export default function TodayDashboard() {
    const navigate = useNavigate();
    const today = format(new Date(), 'yyyy년 M월 d일 (EEEE)', { locale: ko });
    const {
        loading,
        error,
        userName,
        totalCount,
        totalParticipants,
        byType,
        recentRecords,
        reload,
    } = useTodayDashboard();

    // 값이 있는 유형만 칩으로 노출
    const typeEntries = (Object.entries(byType) as [RecordType, number][]).filter(([, c]) => c > 0);

    return (
        <div className="max-w-lg mx-auto space-y-4 animate-fade-in">
            {/* 인사 헤더 */}
            <div>
                <p className="text-xs text-surface-400">{today}</p>
                <h1 className="text-lg font-semibold text-surface-900 dark:text-surface-100 mt-0.5">
                    안녕하세요, {userName}님
                </h1>
            </div>

            {loading ? (
                <>
                    <div className="grid grid-cols-2 gap-3">
                        <SkeletonBox className="h-20 rounded-xl" />
                        <SkeletonBox className="h-20 rounded-xl" />
                    </div>
                    <SkeletonList count={3} />
                </>
            ) : error ? (
                <div className="rounded-xl border border-surface-200 dark:border-surface-700 p-6 text-center">
                    <p className="text-sm text-surface-500 dark:text-surface-400">오늘 실적을 불러오지 못했습니다.</p>
                    <button
                        onClick={reload}
                        className="mt-3 px-4 py-2 rounded-xl bg-surface-100 dark:bg-surface-800 text-sm font-medium text-surface-700 dark:text-surface-200 hover:bg-surface-200 dark:hover:bg-surface-700 transition-colors"
                    >
                        다시 시도
                    </button>
                </div>
            ) : (
                <>
                    {/* 오늘 요약 KPI */}
                    <div className="grid grid-cols-2 gap-3">
                        <div className="rounded-xl p-4 bg-primary-50 dark:bg-primary-900/30">
                            <p className="text-xs font-medium text-primary-700/70 dark:text-primary-300/70">오늘 등록</p>
                            <p className="text-2xl font-bold text-primary-700 dark:text-primary-300 mt-1">
                                {totalCount}<span className="text-sm font-medium ml-0.5">건</span>
                            </p>
                        </div>
                        <div className="rounded-xl p-4 bg-surface-100 dark:bg-surface-800">
                            <p className="text-xs font-medium text-surface-500">수혜 인원</p>
                            <p className="text-2xl font-bold text-surface-900 dark:text-surface-100 mt-1">
                                {totalParticipants.toLocaleString()}<span className="text-sm font-medium ml-0.5">명</span>
                            </p>
                        </div>
                    </div>

                    {/* 유형별 브레이크다운 (값이 있는 유형만) */}
                    {typeEntries.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                            {typeEntries.map(([type, count]) => (
                                <span
                                    key={type}
                                    className={`px-2 py-1 rounded-lg text-[11px] font-semibold ${RECORD_TYPE_BADGE_CLASS[type]}`}
                                >
                                    {RECORD_TYPE_LABEL[type]} {count}
                                </span>
                            ))}
                        </div>
                    )}

                    {/* 빠른 실적 입력 */}
                    <button
                        onClick={() => navigate('/employee/input')}
                        className="w-full py-3 rounded-xl bg-primary-600 text-white font-medium text-sm hover:bg-primary-700 active:bg-primary-800 transition-colors"
                    >
                        + 실적 입력하기
                    </button>

                    {/* 오늘 입력한 실적 */}
                    {recentRecords.length > 0 ? (
                        <div className="space-y-2">
                            <div className="flex items-center justify-between">
                                <h2 className="text-sm font-semibold text-surface-700 dark:text-surface-300">오늘 입력한 실적</h2>
                                <button
                                    onClick={() => navigate('/employee/my-records')}
                                    className="text-xs font-medium text-primary-600 dark:text-primary-400 hover:underline"
                                >
                                    전체 보기 →
                                </button>
                            </div>
                            {recentRecords.map((rec) => {
                                const mCount = (rec.freeMaleCount ?? 0) + (rec.paidMaleCount ?? 0);
                                const fCount = (rec.freeFemaleCount ?? 0) + (rec.paidFemaleCount ?? 0);
                                const target =
                                    rec.recordType === 'INDIVIDUAL' || rec.recordType === 'ATTENDANCE'
                                        ? rec.client?.name || '이용자 미정'
                                        : rec.recordType === 'PARTNER'
                                            ? rec.partner?.name || '협력단체 미정'
                                            : rec.recordType === 'STAFF'
                                                ? rec.participant?.name || '직원 미정'
                                                : '집계 대상';
                                const count = rec.headCount != null ? rec.headCount : mCount + fCount > 0 ? mCount + fCount : 1;

                                return (
                                    <div
                                        key={rec.id}
                                        className="rounded-xl border border-surface-200 dark:border-surface-700 p-3 flex items-center gap-3"
                                    >
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center gap-1.5">
                                                <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${RECORD_TYPE_BADGE_CLASS[rec.recordType]}`}>
                                                    {RECORD_TYPE_LABEL[rec.recordType]}
                                                </span>
                                                <p className="font-medium text-sm text-surface-900 dark:text-surface-100 truncate">
                                                    {rec.category?.name || '기타 사업'}
                                                </p>
                                            </div>
                                            <p className="text-xs text-surface-500 dark:text-surface-400 mt-1 truncate">
                                                {target} · {rec.session}회기
                                            </p>
                                        </div>
                                        <span className="text-sm font-bold text-primary-600 dark:text-primary-400 shrink-0">
                                            {count}명
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                        <div className="rounded-xl border border-surface-200 dark:border-surface-700 p-8 text-center">
                            <div className="text-3xl mb-2">📝</div>
                            <p className="text-sm text-surface-500 dark:text-surface-400">아직 오늘 입력한 실적이 없습니다.</p>
                            <p className="text-xs text-surface-400 dark:text-surface-500 mt-1">위 [실적 입력하기]로 오늘의 실적을 기록해 보세요.</p>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
