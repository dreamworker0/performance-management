/**
 * NutritionistLogListPage — 영양사 일지 목록 (모바일 최적화)
 * 월별 필터, 사진 확대 보기, 수정/삭제
 */
import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useAuth } from '../../hooks/useAuth';
import { useConfirm } from '../../hooks/useConfirm';
import { getMyMealServiceLogs, deleteMealServiceLog } from '../../lib/api/mealServiceLogs';
import { SkeletonBox, SkeletonList } from '../common/Skeleton';
import type { MealServiceLog } from '../../types/mealServiceLog';
import { useDialog } from '../../hooks/useDialog';
import { useMyOrganization } from '../../hooks/useMyOrganization';
import { resolveApprovalLine } from '../../lib/categoryStatsPrint';
import { printMealLogs } from '../../lib/mealLogPrint';

export default function NutritionistLogListPage() {
    const { user, userData } = useAuth();
    const { confirm } = useConfirm();
    const navigate = useNavigate();
    const [logs, setLogs] = useState<MealServiceLog[]>([]);
    const [loading, setLoading] = useState(true);
    const [expandedId, setExpandedId] = useState<string | null>(null);
    const [photoModal, setPhotoModal] = useState<string | null>(null);
    // 결재란 칸 제목은 기관 설정(결재 라인)을 따른다
    // 기관 정보를 받기 전에는 결재란 설정을 모르므로(숨김 기관에 기본 결재란이 찍힌다) 인쇄를 막는다
    const { organization, loading: orgLoading } = useMyOrganization();

    const handlePrint = (targets: MealServiceLog[]) => {
        printMealLogs(
            { logs: targets, approvalLine: resolveApprovalLine(organization?.approvalLine, organization?.hideApprovalLine) },
            { onError: (msg) => toast.error(msg) },
        );
    };

    // 사진 확대 오버레이도 모달이다 — Escape 로 닫히고 Tab 이 새어 나가지 않아야 한다.
    const photoDialog = useDialog({
        open: photoModal !== null,
        onClose: () => setPhotoModal(null),
    });

    const now = useMemo(() => new Date(), []);
    const [selectedMonth, setSelectedMonth] = useState(() =>
        `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    );

    useEffect(() => {
        if (!user?.uid || !userData?.organizationId) { setLoading(false); return; }
        (async () => {
            try {
                setLoading(true);
                // 서버가 본인 일지만 돌려준다(예전엔 기관 전체를 받아 여기서 걸렀다)
                setLogs(await getMyMealServiceLogs());
            } catch {
                toast.error('일지 목록을 불러오지 못했습니다.');
            } finally {
                setLoading(false);
            }
        })();
    }, [user?.uid, userData?.organizationId]);

    // 월 옵션
    const monthOptions = useMemo(() => {
        const set = new Set<string>();
        logs.forEach(l => { const k = l.date.slice(0, 7); if (k) set.add(k); });
        return [...set].sort().reverse();
    }, [logs]);

    // 필터링
    const filteredLogs = useMemo(() => {
        if (selectedMonth === 'all') return logs;
        return logs.filter(l => l.date.startsWith(selectedMonth));
    }, [logs, selectedMonth]);

    const handleDelete = async (id: string) => {
        const ok = await confirm({ message: '이 일지를 삭제하시겠습니까?', confirmColor: 'danger' });
        if (!ok) return;
        try {
            await deleteMealServiceLog(id);
            setLogs(prev => prev.filter(l => l.id !== id));
            toast.success('삭제되었습니다.');
        } catch {
            toast.error('삭제에 실패했습니다.');
        }
    };

    if (loading) {
        return (
            <div className="max-w-lg mx-auto animate-fade-in">
                <SkeletonBox className="h-6 w-32 mb-4" />
                <SkeletonList count={3} />
            </div>
        );
    }

    return (
        <div className="max-w-lg mx-auto animate-fade-in">
            <h1 className="text-lg font-bold text-surface-900 dark:text-surface-100 mb-4">🍱 식단 운영일지</h1>

            {/* 월 필터 */}
            <div className="mb-3">
                <div className="relative">
                    <select
                        value={selectedMonth}
                        onChange={e => setSelectedMonth(e.target.value)}
                        className="w-full appearance-none pl-3 pr-8 py-2.5 rounded-xl bg-surface-100 dark:bg-surface-800 text-sm font-medium text-surface-900 dark:text-surface-100 border border-surface-200 dark:border-surface-700 focus:outline-hidden focus:ring-2 focus:ring-primary-500/30 cursor-pointer"
                    >
                        <option value="all">📅 전체 월</option>
                        {monthOptions.map(m => (
                            <option key={m} value={m}>{m.replace('-', '년 ').replace(/^(\d+년 )0?/, '$1')}월</option>
                        ))}
                    </select>
                    <svg className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-surface-400 pointer-events-none" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" /></svg>
                </div>
            </div>

            <div className="flex items-center justify-between gap-2 mb-3">
                <p className="text-sm text-surface-500 dark:text-surface-400 font-medium">{filteredLogs.length}건</p>
                {filteredLogs.length > 0 && (
                    <button
                        type="button"
                        onClick={() => handlePrint(filteredLogs)}
                        disabled={orgLoading}
                        className="min-h-[48px] px-4 text-sm bg-primary-50 hover:bg-primary-100 dark:bg-primary-900/30 dark:hover:bg-primary-900/50 text-primary-700 dark:text-primary-300 rounded-xl transition-colors font-semibold disabled:opacity-50"
                    >
                        🖨 {filteredLogs.length}건 인쇄
                    </button>
                )}
            </div>

            {filteredLogs.length === 0 ? (
                <div className="glass-card p-12 text-center">
                    <div className="text-4xl mb-3">🍱</div>
                    <p className="text-surface-400 font-medium">등록된 일지가 없습니다</p>
                    <p className="text-xs text-surface-300 dark:text-surface-500 mt-1">아래 버튼으로 오늘의 일지를 작성해보세요</p>
                </div>
            ) : (
                <div className="space-y-2">
                    {filteredLogs.map(log => {
                        const isExpanded = expandedId === log.id;
                        return (
                            <div key={log.id} className="glass-card overflow-hidden transition-all">
                                {/* 카드 헤더 */}
                                <button
                                    type="button"
                                    onClick={() => setExpandedId(isExpanded ? null : log.id)}
                                    className="w-full p-3.5 text-left flex items-center gap-3"
                                >
                                    {/* 날짜 */}
                                    <div className="w-12 h-12 rounded-xl bg-primary-50 dark:bg-primary-900/30 flex flex-col items-center justify-center shrink-0">
                                        <span className="text-lg font-bold text-primary-600 dark:text-primary-400 leading-none">{parseInt(log.date.slice(8))}</span>
                                        <span className="text-[9px] text-primary-500">{parseInt(log.date.slice(5, 7))}월</span>
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate">{log.categoryName}</p>
                                        <p className="text-xs text-surface-500 dark:text-surface-400 truncate mt-0.5">{log.menu}</p>
                                    </div>
                                    {log.photoUrls.length > 0 && (
                                        <span className="text-xs text-surface-400 shrink-0">📷{log.photoUrls.length}</span>
                                    )}
                                    <svg className={`w-4 h-4 text-surface-400 transition-transform shrink-0 ${isExpanded ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
                                    </svg>
                                </button>

                                {/* 펼침 영역 */}
                                {isExpanded && (
                                    <div className="px-3.5 pb-3.5 animate-slide-down space-y-3">
                                        {/* 사진 */}
                                        {log.photoUrls.length > 0 && (
                                            <div>
                                                <span className="text-xs text-surface-400 block mb-1.5">식단사진</span>
                                                <div className="flex gap-2 overflow-x-auto pb-1">
                                                    {log.photoUrls.map((url, i) => (
                                                        <button
                                                            key={i}
                                                            type="button"
                                                            onClick={() => setPhotoModal(url)}
                                                            className="w-24 h-24 rounded-xl overflow-hidden shrink-0 border border-surface-200 dark:border-surface-700"
                                                        >
                                                            <img src={url} alt={`식단 ${i + 1}`} className="w-full h-full object-cover" loading="lazy" />
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        {/* 상세 정보 */}
                                        <div className="grid grid-cols-1 gap-2 text-sm">
                                            <DetailRow label="금일메뉴" value={log.menu} />
                                            <DetailRow label="수행인력" value={log.personnel} />
                                            {log.issues && <DetailRow label="문제점 및 건의사항" value={log.issues} />}
                                            {log.unreceivedReason && <DetailRow label="미수령 사유" value={log.unreceivedReason} />}
                                            {log.notes && <DetailRow label="기타사항" value={log.notes} />}
                                        </div>

                                        {/* 버튼 그룹 */}
                                        <div className="flex gap-2 border-t border-surface-100 dark:border-surface-800 pt-3 mt-1.5">
                                            <button
                                                type="button"
                                                onClick={() => handlePrint([log])}
                                                disabled={orgLoading}
                                                className="flex-1 min-h-[48px] text-xs bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 rounded-xl transition-colors font-semibold disabled:opacity-50 flex items-center justify-center gap-1.5"
                                            >
                                                🖨 인쇄
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => navigate('/employee/meal-log-entry', { state: { editLog: log } })}
                                                className="flex-1 py-2.5 text-xs bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 rounded-xl transition-colors font-semibold flex items-center justify-center gap-1.5"
                                            >
                                                ✏️ 수정
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleDelete(log.id)}
                                                className="flex-1 py-2.5 text-xs bg-red-50 hover:bg-red-100 dark:bg-red-950/20 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 rounded-xl transition-colors font-semibold flex items-center justify-center gap-1.5"
                                            >
                                                🗑 삭제
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}

            {/* 사진 확대 모달 */}
            {photoModal && (
                // 라이트박스는 안쪽 패널이 따로 없다 — 오버레이 자체가 dialog 다.
                // 표제 요소가 없으므로 aria-labelledby 대신 aria-label 로 이름을 준다.
                <div
                    {...photoDialog.dialogProps}
                    aria-labelledby={undefined}
                    aria-label="식단사진 확대 보기"
                    className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
                    onClick={() => setPhotoModal(null)}
                >
                    <img src={photoModal} alt="식단사진 확대" className="max-w-full max-h-full rounded-xl object-contain" />
                    <button
                        className="absolute top-4 right-4 w-10 h-10 bg-white/20 text-white rounded-full flex items-center justify-center text-xl backdrop-blur-sm"
                        onClick={() => setPhotoModal(null)}
                    >✕</button>
                </div>
            )}
        </div>
    );
}

function DetailRow({ label, value }: { label: string; value: string }) {
    if (!value) return null;
    return (
        <div>
            <span className="text-xs text-surface-400 block">{label}</span>
            <p className="text-surface-700 dark:text-surface-300 text-sm whitespace-pre-wrap">{value}</p>
        </div>
    );
}
