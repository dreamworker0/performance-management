import React from 'react';
import type { ClientListItem as ClientListItemType } from '../../types/client';
import { GENDER_LABEL, computeAge, clientEmoji } from '../../types/client';

interface ClientListViewProps {
  clients: ClientListItemType[];
  loading: boolean;
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
  currentPage: number;
  setCurrentPage: (page: number) => void;
  total: number;
  limit: number;
  load: (page?: number) => void;
  showClientNumber: boolean;
}

const ClientListItem = React.memo(({
  c,
  idx,
  currentPage,
  limit,
  selectedId,
  setSelectedId,
  showClientNumber,
}: {
  c: ClientListItemType;
  idx: number;
  currentPage: number;
  limit: number;
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
  showClientNumber: boolean;
}) => {
  const age = computeAge(c.profile?.birthDate);
  const emoji = clientEmoji(c.profile?.gender, c.profile?.birthDate);
  const isSelected = c.id === selectedId;
  const rowNumber = (currentPage - 1) * limit + idx + 1;
  return (
    <button
      onClick={() => setSelectedId(c.id)}
      className={`w-full text-left px-4 py-3 rounded-lg border transition-colors ${
        isSelected
          ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/20'
          : 'border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 hover:bg-surface-50 dark:hover:bg-surface-800/50'
      }`}
    >
      <div className="flex items-center gap-3">
        <span className="text-xs font-medium text-surface-400 dark:text-surface-500 tabular-nums w-6 text-right shrink-0">
          {rowNumber}
        </span>
        <div className="w-10 h-10 rounded-full bg-surface-200 dark:bg-surface-700 flex items-center justify-center text-base font-medium text-surface-700 dark:text-surface-200 shrink-0">
          {emoji ? <span className="text-xl leading-none">{emoji}</span> : c.name.slice(0, 1)}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">{c.name}</p>
          <p className="text-xs text-surface-500 mt-0.5 truncate">
            {showClientNumber && <span className="font-mono">{c.clientNumber}</span>}
            {c.profile?.birthDate && (
              <>{showClientNumber && ' · '}{c.profile.birthDate.slice(0, 10)}{age !== null ? ` (만 ${age}세)` : ''}</>
            )}
            {c.profile?.gender && <> · {GENDER_LABEL[c.profile.gender]}</>}
            {c.profile?.phone && <> · {c.profile.phone}</>}
            {c.profile?.adminDistrict?.name && <> · {c.profile.adminDistrict.name}</>}
            {c.profile?.incomeBracket?.name && <> · {c.profile.incomeBracket.name}</>}
            <> · 등록: {new Date(c.createdAt).toLocaleDateString('ko-KR')}</>
          </p>
        </div>
        <span
          className={`text-xs px-2 py-0.5 rounded-full shrink-0 ${
            c.status === 'active'
              ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300'
              : 'bg-surface-200 text-surface-600 dark:bg-surface-700 dark:text-surface-300'
          }`}
        >
          {c.status === 'active' ? '활성' : '종결'}
        </span>
      </div>
    </button>
  );
});

export default function ClientListView({
  clients,
  loading,
  selectedId,
  setSelectedId,
  currentPage,
  setCurrentPage,
  total,
  limit,
  load,
  showClientNumber,
}: ClientListViewProps) {
  return (
    <div className="space-y-2">
      {loading ? (
        <p className="text-sm text-surface-500">불러오는 중...</p>
      ) : clients.length === 0 ? (
        <p className="text-sm text-surface-500">조회된 이용자가 없습니다.</p>
      ) : (
        clients.map((c, idx) => (
          <ClientListItem
            key={c.id}
            c={c}
            idx={idx}
            currentPage={currentPage}
            limit={limit}
            selectedId={selectedId}
            setSelectedId={setSelectedId}
            showClientNumber={showClientNumber}
          />
        ))
      )}

      {/* 모던 프리미엄 페이지네이션 컨트롤 */}
      {total > limit && (
        <div className="flex items-center justify-between pt-4 border-t border-surface-200/50 dark:border-surface-800/50 mt-4 select-none animate-fade-in">
          <span className="text-xs font-medium text-surface-500 dark:text-surface-400">
            전체 {total}명 중 {(currentPage - 1) * limit + 1}-{Math.min(currentPage * limit, total)}명
          </span>
          <div className="flex items-center gap-1.5">
            {/* 이전 페이지 버튼 */}
            <button
              type="button"
              disabled={currentPage === 1}
              onClick={() => {
                const prev = Math.max(1, currentPage - 1);
                setCurrentPage(prev);
                load(prev);
              }}
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200"
              aria-label="이전 페이지"
              style={{ minHeight: '44px', minWidth: '44px' }}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
              </svg>
            </button>

            {/* 페이지 번호 동적 생성 및 매핑 */}
            {(() => {
              const totalPages = Math.ceil(total / limit);
              const pages: (number | string)[] = [];
              const range = 2; // 현재 페이지 앞뒤로 보여줄 범위

              for (let i = 1; i <= totalPages; i++) {
                if (
                  i === 1 ||
                  i === totalPages ||
                  (i >= currentPage - range && i <= currentPage + range)
                ) {
                  pages.push(i);
                } else if (
                  pages[pages.length - 1] !== '...'
                ) {
                  pages.push('...');
                }
              }

              return pages.map((p, idx) => {
                if (p === '...') {
                  return (
                    <span
                      key={`ellipsis-${idx}`}
                      className="w-9 h-9 flex items-center justify-center text-xs font-semibold text-surface-400"
                    >
                      •••
                    </span>
                  );
                }
                const isPageSelected = p === currentPage;
                return (
                  <button
                    key={`page-${p}`}
                    type="button"
                    onClick={() => {
                      setCurrentPage(p as number);
                      load(p as number);
                    }}
                    className={`w-9 h-9 flex items-center justify-center text-xs font-semibold rounded-lg transition-all duration-200 ${
                      isPageSelected
                        ? 'bg-primary-600 text-white shadow-md shadow-primary-500/20'
                        : 'border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-700'
                    }`}
                    style={{ minHeight: '44px', minWidth: '44px' }} // 모바일 터치 타겟 최소 규격 확보
                  >
                    {p}
                  </button>
                );
              });
            })()}

            {/* 다음 페이지 버튼 */}
            <button
              type="button"
              disabled={currentPage >= Math.ceil(total / limit)}
              onClick={() => {
                const totalPages = Math.ceil(total / limit);
                const next = Math.min(totalPages, currentPage + 1);
                setCurrentPage(next);
                load(next);
              }}
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200"
              aria-label="다음 페이지"
              style={{ minHeight: '44px', minWidth: '44px' }}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
              </svg>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
