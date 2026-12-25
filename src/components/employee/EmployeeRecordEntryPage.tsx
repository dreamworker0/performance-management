import { useState, useMemo } from 'react';
import { aggregateCounts } from '../../lib/aggregateCounts';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useRecordEntry } from '../admin/hooks/useRecordEntry';
import { useConfirm } from '../../hooks/useConfirm';
import RecordCreatePanel from '../admin/RecordCreatePanel';
import RecordDetailPanel from '../admin/RecordDetailPanel';
import type { PerformanceRecord } from '../../types/performance';
import { useDialog } from '../../hooks/useDialog';

export default function EmployeeRecordEntryPage() {
  const navigate = useNavigate();
  const { confirm } = useConfirm();
  const {
    categories,
    records,
    loadingCats,
    isOnline,
    queue,
    syncing,
    syncAll,
    fetchRecords,
    handleDelete,
  } = useRecordEntry();

  // 오늘 등록한 실적 목록 아코디언 접힘/펼침 상태 (기본값: 닫힘)
  const [isOpenAccordion, setIsOpenAccordion] = useState(false);

  // 현재 상세 조회를 선택한 실적 (모달용)
  const [selectedRecord, setSelectedRecord] = useState<PerformanceRecord | null>(null);

  // 세부 정보 모달의 접근성 동작(Escape·포커스 트랩·포커스 복원·스크롤 잠금).
  const detailDialog = useDialog({
    open: selectedRecord !== null,
    onClose: () => setSelectedRecord(null),
  });

  // 오늘 날짜 문자열 (YYYY-MM-DD)
  const todayStr = useMemo(() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }, []);

  // 오늘 등록된 실적만 필터링
  const todaysRecords = useMemo(() => {
    return records.filter((r) => r.date.startsWith(todayStr));
  }, [records, todayStr]);

  const handleSaved = (shouldClose?: boolean) => {
    fetchRecords();
    toast.success('실적이 안전하게 저장되었습니다.');
    if (shouldClose !== false) {
      navigate('/employee/today');
    }
  };

  const handleRowDelete = async (id: string) => {
    if (await confirm({ message: '정말 이 실적을 삭제하시겠습니까?' })) {
      try {
        await handleDelete(id);
        toast.success('실적이 성공적으로 삭제되었습니다.');
        if (selectedRecord?.id === id) {
          setSelectedRecord(null);
        }
      } catch {
        toast.error('실적 삭제에 실패했습니다.');
      }
    }
  };

  // 실적 유형에 따른 요약 텍스트 생성
  const getRecordSummary = (r: PerformanceRecord) => {
    switch (r.recordType) {
      case 'INDIVIDUAL':
      case 'ATTENDANCE':
        return {
          title: r.client?.name ?? '이용자 미지정',
          sub: `${r.category?.name ?? '사업'} · ${r.isPaid === true ? '유료' : r.isPaid === false ? '무료' : '미지정'} · ${r.session}회차`,
          badge: '개별/출석',
          badgeColor: 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-400'
        };
      case 'AGGREGATE': {
        const { male, female, unknown, total } = aggregateCounts(r);
        return {
          title: `${r.category?.name ?? '집계 실적'}`,
          sub: `총 인원: ${total}명 (남 ${male} / 여 ${female}${unknown > 0 ? ` / 미상 ${unknown}` : ''}) · ${r.session}회차`,
          badge: '인원·건수',
          badgeColor: 'bg-indigo-50 dark:bg-indigo-950/20 text-indigo-600 dark:text-indigo-400'
        };
      }
      case 'PARTNER':
        return {
          title: r.partner?.name ?? '협력 단체',
          sub: `${r.category?.name ?? '사업'} · 참여: ${r.headCount ?? 0}명 · ${r.session}회차`,
          badge: '단체',
          badgeColor: 'bg-amber-50 dark:bg-amber-950/20 text-amber-600 dark:text-amber-400'
        };
      case 'STAFF':
        return {
          title: r.participant?.name ?? '직원 대상',
          sub: `${r.category?.name ?? '사업'} · ${r.session}회차`,
          badge: '직원',
          badgeColor: 'bg-rose-50 dark:bg-rose-950/20 text-rose-600 dark:text-rose-400'
        };
      default:
        return {
          title: '알 수 없는 실적',
          sub: '',
          badge: '기타',
          badgeColor: 'bg-surface-50 dark:bg-surface-800 text-surface-500'
        };
    }
  };

  return (
    <div className="space-y-4 max-w-lg mx-auto pb-8">
      {/* 오프라인 상태 경고 배너 */}
      {!isOnline && (
        <div className="p-3.5 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 rounded-2xl text-amber-800 dark:text-amber-300 text-xs flex items-center justify-between shadow-sm animate-pulse">
          <div className="flex items-center gap-2">
            <span className="text-sm">⚠️</span>
            <span>오프라인 상태입니다. 실적은 기기에 임시 보관됩니다.</span>
          </div>
          <span className="text-[10px] px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-900/30 font-bold">
            임시보관: {queue.length}건
          </span>
        </div>
      )}

      {/* 온라인 복구 시 동기화 추천 배너 */}
      {isOnline && queue.length > 0 && (
        <div className="p-3.5 bg-primary-50 dark:bg-primary-950/20 border border-primary-200 dark:border-primary-900/50 rounded-2xl text-primary-800 dark:text-primary-300 text-xs flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-2">
            <span className="text-sm">💾</span>
            <span>보관된 오프라인 실적 <strong>{queue.length}건</strong>을 전송할 수 있습니다.</span>
          </div>
          <button
            onClick={() => {
              toast.promise(syncAll(), {
                loading: '실적 동기화 중...',
                success: '동기화 처리가 완료되었습니다.',
                error: '일부 실적 동기화 중 오류가 발생했습니다.',
              }).then(() => { void fetchRecords(); });
            }}
            disabled={syncing}
            className="px-3 py-1.5 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-[10px] font-bold rounded-xl shadow active:scale-95 transition-all min-h-[32px]"
          >
            {syncing ? '동기화 중...' : '지금 전송'}
          </button>
        </div>
      )}

      {/* 스마트폰 전용 1열 단일 실적 등록 폼 */}
      <div className="shadow-sm">
        {loadingCats ? (
          <div className="flex items-center justify-center py-20 bg-white dark:bg-surface-900 rounded-2xl border border-surface-200 dark:border-surface-700">
            <div className="w-8 h-8 spinner" />
          </div>
        ) : (
          <RecordCreatePanel
            categories={categories}
            onClose={() => {
              // 폼 닫기(X) 시 첫 화면으로 부드럽게 복귀
              navigate('/employee/today');
            }}
            onSaved={(shouldClose) => handleSaved(shouldClose)}
          />
        )}
      </div>

      {/* 오늘 등록한 실적 목록 아코디언 카드 */}
      <div className="bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 rounded-2xl overflow-hidden shadow-sm">
        <button
          type="button"
          onClick={() => setIsOpenAccordion((prev) => !prev)}
          className="w-full px-4 py-3.5 flex items-center justify-between font-bold text-sm text-surface-900 dark:text-surface-100 bg-surface-50/50 dark:bg-surface-800/10 border-b border-surface-200 dark:border-surface-700 select-none min-h-[48px]"
        >
          <div className="flex items-center gap-2">
            <svg className="w-4 h-4 text-surface-500" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            <span>오늘 등록한 실적 내역</span>
            <span className="ml-1 text-xs px-2 py-0.5 rounded-full bg-primary-100 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400">
              {todaysRecords.length}건
            </span>
          </div>
          <svg
            className={`w-4 h-4 text-surface-400 transition-transform duration-200 ${
              isOpenAccordion ? 'rotate-180' : ''
            }`}
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={2.5}
            stroke="currentColor"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
          </svg>
        </button>

        {isOpenAccordion && (
          <div className="p-3 bg-white dark:bg-surface-900">
            {todaysRecords.length === 0 ? (
              <p className="text-center py-8 text-xs text-surface-400">오늘 등록한 실적이 없습니다.</p>
            ) : (
              <ul className="space-y-2">
                {todaysRecords.map((r) => {
                  const summary = getRecordSummary(r);
                  return (
                    <li key={r.id}>
                      <div className="w-full flex items-center justify-between p-3 border border-surface-150 dark:border-surface-850 rounded-xl hover:bg-surface-50/50 dark:hover:bg-surface-800/20 transition-colors">
                        <button
                          type="button"
                          onClick={() => setSelectedRecord(r)}
                          className="flex-1 text-left min-h-[40px] mr-2"
                        >
                          <div className="flex items-center gap-2">
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${summary.badgeColor}`}>
                              {summary.badge}
                            </span>
                            <span className="text-xs font-bold text-surface-900 dark:text-surface-100 truncate">
                              {summary.title}
                            </span>
                          </div>
                          <p className="text-[10px] text-surface-400 mt-1 truncate">
                            {summary.sub}
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleRowDelete(r.id)}
                          className="w-10 h-10 rounded-full flex items-center justify-center text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/20 active:scale-95 transition-all min-h-[40px]"
                          aria-label="삭제"
                        >
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
                          </svg>
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* 실적 세부 정보 모달 */}
      {selectedRecord && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" role="presentation" onClick={detailDialog.requestClose}>
          <div {...detailDialog.dialogProps} className="bg-white dark:bg-surface-900 rounded-3xl w-full max-w-sm overflow-hidden flex flex-col max-h-[90vh] shadow-2xl animate-in fade-in zoom-in-95 duration-150 border border-surface-100 dark:border-surface-800" onClick={(e) => e.stopPropagation()}>
            {/* 모달 헤더 */}
            <div className="px-5 py-4 border-b border-surface-100 dark:border-surface-800 bg-surface-50/50 dark:bg-surface-800/20 flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-primary-600 dark:text-primary-400">실적 세부 정보</p>
                <h3 id={detailDialog.titleId} className="text-base font-bold text-surface-900 dark:text-surface-100 mt-0.5">
                  상세 보기
                </h3>
              </div>
              <button
                onClick={() => setSelectedRecord(null)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-850 hover:text-surface-700 dark:hover:text-surface-200 transition-colors"
                aria-label="닫기"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* 모달 본문 - 상세 패널 컴포넌트 마운트 */}
            <div className="p-5 overflow-y-auto min-h-[250px]">
              <RecordDetailPanel
                record={selectedRecord}
                categories={categories}
                onClose={() => setSelectedRecord(null)}
                onDelete={handleRowDelete}
                onUpdated={(updated) => {
                  void fetchRecords();
                  setSelectedRecord(updated);
                }}
              />
            </div>

            {/* 모달 하단 닫기 */}
            <div className="p-4 border-t border-surface-100 dark:border-surface-800 bg-surface-50/30 dark:bg-surface-800/10">
              <button
                type="button"
                onClick={() => setSelectedRecord(null)}
                className="w-full py-3 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 rounded-2xl font-bold text-sm transition-colors min-h-[48px]"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
