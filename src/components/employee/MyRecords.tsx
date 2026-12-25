import { RECORD_TYPE_LABEL } from '../../types/performance';
import { aggregateCounts } from '../../lib/aggregateCounts';
import { SkeletonBox, SkeletonList } from '../common/Skeleton';
import { useMyRecords, CUSTOM_PERIOD } from './hooks/useMyRecords';
import { DATE_INPUT_MAX } from '../../lib/dateUtils';

export default function MyRecords() {
    const {
        loading,
        expandedId,
        setExpandedId,
        searchQuery,
        setSearchQuery,
        selectedMonth,
        setSelectedMonth,
        customFrom,
        setCustomFrom,
        customTo,
        setCustomTo,
        rangeError,
        rangeLoading,
        selectedCategory,
        setSelectedCategory,
        showSearch,
        handleToggleSearch,
        handleDelete,
        finalRecords,
        monthOptions,
        categoryOptions,
        records,
        totalParticipants
    } = useMyRecords();

    if (loading) {
        return (
            <div className="max-w-lg mx-auto animate-fade-in">
                <SkeletonBox className="h-6 w-24 mb-2" />
                <SkeletonBox className="h-4 w-36 mb-4" />
                <SkeletonList count={5} />
            </div>
        );
    }

    const formatMonthLabel = (value: string) => {
        const [y, m] = value.split('-');
        return `${y}년 ${parseInt(m)}월`;
    };

    return (
        <div className="max-w-lg mx-auto animate-fade-in">
            <div className="flex items-center justify-between mb-2">
                <h1 className="text-lg font-bold text-surface-900 dark:text-surface-100">내 실적</h1>
                <button onClick={handleToggleSearch} className={`p-2 rounded-xl transition-colors ${showSearch ? 'bg-primary-100 text-primary-600 dark:bg-primary-900/40 dark:text-primary-400' : 'text-surface-400 hover:text-surface-600 hover:bg-surface-100 dark:hover:bg-surface-700'}`} aria-label="검색">
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" /></svg>
                </button>
            </div>

            {showSearch && (
                <div className="relative mb-3 animate-fade-in">
                    <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-surface-400" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" /></svg>
                    <input type="text" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="사업명, 이용자, 단체, 비고 검색…" className="w-full pl-9 pr-9 py-2.5 rounded-xl bg-surface-100 dark:bg-surface-700 text-sm text-surface-900 dark:text-surface-100 placeholder-surface-400 border border-surface-200 dark:border-surface-600 focus:outline-hidden focus:ring-2 focus:ring-primary-500/30 focus:border-primary-500 transition-colors" autoFocus />
                    {searchQuery && (
                        <button aria-label="검색어 지우기" onClick={() => setSearchQuery('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-surface-400 hover:text-surface-600 dark:text-surface-500 dark:hover:text-surface-300">
                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
                        </button>
                    )}
                </div>
            )}

            {/* 월 / 사업 필터 드롭다운 */}
            <div className="flex items-center gap-2 mb-3">
                <div className="flex-1 relative">
                    <select
                        value={selectedMonth}
                        onChange={e => setSelectedMonth(e.target.value)}
                        className="w-full appearance-none pl-3 pr-8 py-2.5 rounded-xl bg-surface-100 dark:bg-surface-800 text-sm font-medium text-surface-900 dark:text-surface-100 border border-surface-200 dark:border-surface-700 focus:outline-hidden focus:ring-2 focus:ring-primary-500/30 focus:border-primary-500 transition-colors cursor-pointer dark:[color-scheme:dark]"
                    >
                        <option value="all">📅 전체 월</option>
                        {/* 고른 달에 실적이 없어도 선택칸이 엉뚱한 값으로 보이지 않게 남긴다 */}
                        {(selectedMonth !== 'all' && selectedMonth !== CUSTOM_PERIOD && !monthOptions.includes(selectedMonth)
                            ? [selectedMonth, ...monthOptions] : monthOptions
                        ).map(m => (
                            <option key={m} value={m}>{formatMonthLabel(m)}</option>
                        ))}
                        <option value={CUSTOM_PERIOD}>📆 기간 직접 지정</option>
                    </select>
                    <svg className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-surface-400 pointer-events-none" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" /></svg>
                </div>
                <div className="flex-1 relative">
                    <select
                        value={selectedCategory}
                        onChange={e => setSelectedCategory(e.target.value)}
                        className="w-full appearance-none pl-3 pr-8 py-2.5 rounded-xl bg-surface-100 dark:bg-surface-800 text-sm font-medium text-surface-900 dark:text-surface-100 border border-surface-200 dark:border-surface-700 focus:outline-hidden focus:ring-2 focus:ring-primary-500/30 focus:border-primary-500 transition-colors cursor-pointer dark:[color-scheme:dark]"
                    >
                        <option value="all">📁 전체 사업</option>
                        {categoryOptions.map(c => (
                            <option key={c} value={c}>{c}</option>
                        ))}
                    </select>
                    <svg className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-surface-400 pointer-events-none" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" /></svg>
                </div>
            </div>

            {/* 기간 직접 지정 — 하루만 보려면 두 칸에 같은 날짜 */}
            {selectedMonth === CUSTOM_PERIOD && (
                <div className="mb-3 animate-fade-in">
                    <div className="flex items-center gap-2">
                        <input
                            type="date"
                            aria-label="시작일"
                            max={DATE_INPUT_MAX}
                            value={customFrom}
                            onChange={e => setCustomFrom(e.target.value)}
                            className="flex-1 min-w-0 min-h-12 px-3 rounded-xl bg-surface-100 dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 border border-surface-200 dark:border-surface-700 focus:outline-hidden focus:ring-2 focus:ring-primary-500/30 focus:border-primary-500 dark:[color-scheme:dark]"
                        />
                        <span className="text-surface-400 text-sm shrink-0">~</span>
                        <input
                            type="date"
                            aria-label="종료일"
                            max={DATE_INPUT_MAX}
                            value={customTo}
                            onChange={e => setCustomTo(e.target.value)}
                            className="flex-1 min-w-0 min-h-12 px-3 rounded-xl bg-surface-100 dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 border border-surface-200 dark:border-surface-700 focus:outline-hidden focus:ring-2 focus:ring-primary-500/30 focus:border-primary-500 dark:[color-scheme:dark]"
                        />
                    </div>
                    {rangeError
                        ? <p role="alert" className="mt-1.5 text-xs font-medium text-danger-600 dark:text-danger-400">{rangeError}</p>
                        : <p className="mt-1.5 text-xs text-surface-400 dark:text-surface-500">하루만 보려면 두 칸에 같은 날짜를 고르세요.</p>}
                </div>
            )}

            <p className="text-sm text-surface-500 dark:text-surface-400 mb-3 font-medium" aria-live="polite">
                {rangeLoading && <span className="mr-1">불러오는 중…</span>}
                {(selectedMonth !== 'all' || selectedCategory !== 'all' || searchQuery)
                    ? `필터 결과 ${finalRecords.length}건`
                    : `총 ${records.length}건`} · 수혜 {totalParticipants.toLocaleString()}명
            </p>

            {finalRecords.length === 0 ? (
                <div className="glass-card p-12 text-center">
                    <div className="text-4xl mb-3">{(selectedMonth !== 'all' || selectedCategory !== 'all' || searchQuery) ? '🔍' : '📊'}</div>
                    <p className="text-surface-400 font-medium">{(selectedMonth !== 'all' || selectedCategory !== 'all' || searchQuery) ? '필터 조건에 맞는 실적이 없습니다' : '아직 입력한 실적이 없습니다'}</p>
                    <p className="text-xs text-surface-300 dark:text-surface-500 mt-1">{(selectedMonth !== 'all' || selectedCategory !== 'all') ? '필터를 변경하거나 "전체"로 초기화해보세요' : '아래 [실적 등록] 탭에서 오늘의 실적을 기록해 보세요'}</p>
                </div>
            ) : (
                <div className="space-y-2">
                    {finalRecords.map((rec) => {
                        const counts = aggregateCounts(rec);
                        const displayTarget = 
                            rec.recordType === 'INDIVIDUAL' || rec.recordType === 'ATTENDANCE'
                                ? rec.client?.name || '이용자 미정'
                                : rec.recordType === 'PARTNER'
                                ? rec.partner?.name || '협력단체 미정'
                                : rec.recordType === 'STAFF'
                                ? rec.participant?.name || '직원 미정'
                                : '집계 실적';

                        const typeColors: Record<string, string> = {
                            INDIVIDUAL: 'bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400',
                            ATTENDANCE: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400',
                            AGGREGATE: 'bg-purple-50 text-purple-600 dark:bg-purple-900/30 dark:text-purple-400',
                            PARTNER: 'bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400',
                            STAFF: 'bg-rose-50 text-rose-600 dark:bg-rose-900/30 dark:text-rose-400',
                        };

                        return (
                            <div key={rec.id} className="glass-card overflow-hidden transition-all duration-200">
                                <button onClick={() => setExpandedId(expandedId === rec.id ? null : rec.id)} className="w-full p-4 text-left flex items-center gap-3 group">
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            <span className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold ${typeColors[rec.recordType] || 'bg-surface-100 text-surface-600 dark:bg-surface-800 dark:text-surface-400'}`}>
                                                {RECORD_TYPE_LABEL[rec.recordType]}
                                            </span>
                                            <p className="font-semibold text-sm text-surface-900 dark:text-surface-100 truncate flex-1">{rec.category?.name || '기타 사업'}</p>
                                            <span className="text-xs text-surface-400">{rec.date.slice(0, 10)}</span>
                                        </div>
                                        <div className="flex items-center gap-2 mt-2">
                                            <span className="text-xs text-surface-600 dark:text-surface-300 font-medium">
                                                {rec.recordType === 'AGGREGATE' ? '집계 대상' : displayTarget}
                                            </span>
                                            <span className="text-xs text-surface-300 dark:text-surface-600">|</span>
                                            <span className="text-xs text-surface-500 dark:text-surface-400">{rec.session}회기</span>
                                            {rec.isPaid != null && (
                                                <>
                                                    <span className="text-xs text-surface-300 dark:text-surface-600">|</span>
                                                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${rec.isPaid ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400' : 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-400'}`}>
                                                        {rec.isPaid ? '유료' : '무료'}
                                                    </span>
                                                </>
                                            )}
                                        </div>
                                    </div>
                                    <div className="text-right shrink-0 flex flex-col items-end gap-1.5">
                                        <p className="text-sm font-bold text-primary-600 dark:text-primary-400">
                                            {rec.headCount != null 
                                                ? `${rec.headCount}명` 
                                                : counts.total > 0 
                                                ? `${counts.total}명` 
                                                : '1명'}
                                        </p>
                                        <div className="flex items-center text-xs text-surface-400 gap-0.5 group-hover:text-primary-500 transition-colors">
                                            <span>상세·삭제</span>
                                            <svg className={`w-3.5 h-3.5 transition-transform duration-200 ${expandedId === rec.id ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" /></svg>
                                        </div>
                                    </div>
                                </button>
                                {expandedId === rec.id && (
                                    <div className="px-4 pb-4 border-t border-surface-100 dark:border-surface-700 pt-3 animate-fade-in">
                                        <div className="grid grid-cols-2 gap-3 text-sm mb-4">
                                            <div><span className="text-xs text-surface-400">구분</span><p className="text-surface-700 dark:text-surface-300">{RECORD_TYPE_LABEL[rec.recordType]} 실적</p></div>
                                            <div><span className="text-xs text-surface-400">세션/회기</span><p className="text-surface-700 dark:text-surface-300">{rec.session}회기</p></div>
                                            
                                            {rec.recordType === 'INDIVIDUAL' && rec.client && (
                                                <div className="col-span-2">
                                                    <span className="text-xs text-surface-400">대상 이용자</span>
                                                    <p className="text-surface-700 dark:text-surface-300 font-medium">{rec.client.name} ({rec.client.clientNumber})</p>
                                                </div>
                                            )}
                                            {rec.recordType === 'ATTENDANCE' && rec.client && (
                                                <div className="col-span-2">
                                                    <span className="text-xs text-surface-400">출석부 명단 대상자</span>
                                                    <p className="text-surface-700 dark:text-surface-300 font-medium">{rec.client.name} ({rec.client.clientNumber})</p>
                                                </div>
                                            )}
                                            {rec.recordType === 'PARTNER' && rec.partner && (
                                                <div className="col-span-2">
                                                    <span className="text-xs text-surface-400">협력 단체</span>
                                                    <p className="text-surface-700 dark:text-surface-300 font-medium">{rec.partner.name}</p>
                                                </div>
                                            )}
                                            {rec.recordType === 'STAFF' && rec.participant && (
                                                <div className="col-span-2">
                                                    <span className="text-xs text-surface-400">참여 직원</span>
                                                    <p className="text-surface-700 dark:text-surface-300 font-medium">{rec.participant.name}</p>
                                                </div>
                                            )}
                                            
                                            {(rec.freeMaleCount != null || rec.freeFemaleCount != null || rec.paidMaleCount != null || rec.paidFemaleCount != null) && (
                                                <div className="col-span-2 grid grid-cols-2 gap-2 bg-surface-50 dark:bg-surface-900/50 p-2.5 rounded-xl border border-surface-100 dark:border-surface-800">
                                                    <div className="col-span-2 text-xs font-semibold text-surface-500">성별·유/무료 인원 상세</div>
                                                    <div><span className="text-[11px] text-surface-400">남성:</span> <span className="font-semibold">{((rec.freeMaleCount ?? 0) + (rec.paidMaleCount ?? 0))}명</span> <span className="text-xs text-surface-400">(무료 {rec.freeMaleCount ?? 0} / 유료 {rec.paidMaleCount ?? 0})</span></div>
                                                    <div><span className="text-[11px] text-surface-400">여성:</span> <span className="font-semibold">{((rec.freeFemaleCount ?? 0) + (rec.paidFemaleCount ?? 0))}명</span> <span className="text-xs text-surface-400">(무료 {rec.freeFemaleCount ?? 0} / 유료 {rec.paidFemaleCount ?? 0})</span></div>
                                                    {counts.unknown > 0 && (<div><span className="text-[11px] text-surface-500 dark:text-surface-400">미상:</span> <span className="font-semibold">{counts.unknown}명</span> <span className="text-xs text-surface-500 dark:text-surface-400">(무료 {rec.freeUnknownCount ?? 0} / 유료 {rec.paidUnknownCount ?? 0})</span></div>)}
                                                </div>
                                            )}
                                            
                                            {rec.note && (<div className="col-span-2"><span className="text-xs text-surface-400">비고 (Note)</span><p className="text-surface-700 dark:text-surface-300 text-xs bg-surface-50 dark:bg-surface-900 p-2 rounded-lg whitespace-pre-wrap">{rec.note}</p></div>)}
                                            <div className="col-span-2"><span className="text-xs text-surface-400">등록 정보</span><p className="text-[11px] text-surface-400 font-mono">등록일시: {new Date(rec.createdAt).toLocaleString('ko-KR')}</p></div>
                                        </div>
                                        <div className="flex gap-2 mt-3">
                                            <button onClick={() => handleDelete(rec.id)} className="btn-soft-red flex-1 text-xs py-2">
                                                <svg className="w-4 h-4 mr-1 inline-block" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" /></svg>
                                                삭제
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
