import { orgMemberRoleLabel, type OrgMember } from '../../lib/api/users';
import { NoAssignedCategoriesNotice } from './NoAssignedCategoriesNotice';
import { capCategoryList, CategoryListMoreHint } from './RecordEntryFormHelpers';
import type { CategoryNode } from '../../types/category';
import type { ClientListItem } from '../../types/client';
import { GENDER_LABEL, computeAge } from '../../types/client';
import type { Partner } from '../../types/partner';

// 사업·이용자·단체 통합 검색 뷰
export function UnifiedSearchView({
  search,
  setSearch,
  categories,
  totalCategories,
  clientResults,
  searchingClients,
  partnerResults,
  searchingPartners,
  staffResults,
  onPickCategory,
  onPickPartner,
  onPickStaff,
  selectedClients,
  onAddClient,
  onRemoveClient,
  onGoToPickCategory,
}: {
  search: string;
  setSearch: (v: string) => void;
  categories: CategoryNode[];
  totalCategories: number;
  clientResults: ClientListItem[];
  searchingClients: boolean;
  partnerResults: Partner[];
  searchingPartners: boolean;
  staffResults: OrgMember[];
  onPickCategory: (id: string) => void;
  onPickPartner: (p: Partner) => void;
  onPickStaff: (u: OrgMember) => void;
  selectedClients: ClientListItem[];
  onAddClient: (c: ClientListItem) => void;
  onRemoveClient: (id: string) => void;
  onGoToPickCategory: () => void;
}) {
  const hasQuery = search.trim().length > 0;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      // 검색 결과가 있고, 그 중 아직 선택되지 않은 첫 번째 이용자 찾기
      const firstAvailable = clientResults.find(
        (c) => !selectedClients.some((sc) => sc.id === c.id)
      );
      if (firstAvailable) {
        onAddClient(firstAvailable);
      }
    }
  };

  return (
    <div className="p-4 space-y-4">
      {/* 선택된 이용자 칩 리스트 */}
      {selectedClients.length > 0 && (
        <div className="px-3 py-2.5 rounded-lg bg-sky-50 dark:bg-sky-900/10 border border-sky-100 dark:border-sky-900/30 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-sky-700 dark:text-sky-400">
              담은 이용자 ({selectedClients.length}명)
            </span>
            <button
              onClick={onGoToPickCategory}
              className="px-3 py-1 bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-semibold rounded-full shadow-sm hover:shadow active:scale-95 transition-all flex items-center gap-1"
            >
              <span>사업 선택</span>
              <span>→</span>
            </button>
          </div>
          <div className="client-chip-list select-none">
            {selectedClients.map((c) => (
              <span key={c.id} className="client-chip animate-slide-in">
                <span>{c.name}</span>
                <span className="text-[10px] text-surface-500 font-mono">({c.clientNumber})</span>
                <span
                  onClick={() => onRemoveClient(c.id)}
                  className="client-chip-remove"
                  title="제외"
                >
                  <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                     <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </span>
              </span>
            ))}
          </div>
        </div>
      )}

      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="사업, 이용자(이름·전화), 단체명 또는 직원명 검색"
        autoFocus
        className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded-lg bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
      />

      {/* 이용자 섹션 — 검색어가 있을 때만 노출 (전체 명단 노출 방지) */}
      {hasQuery && (
        <div>
          <p className="text-xs font-medium text-surface-500 mb-2 px-1">
            이용자 {searchingClients ? '검색 중...' : `(${clientResults.length}명)`}
          </p>
          {clientResults.length === 0 && !searchingClients ? (
            <p className="text-xs text-surface-400 px-1 py-2">
              일치하는 이용자가 없습니다.
            </p>
          ) : (
            <div className="space-y-2">
              {clientResults.map((c) => {
                const isAlreadySelected = selectedClients.some((sc) => sc.id === c.id);
                return (
                  <button
                    key={c.id}
                    disabled={isAlreadySelected}
                    onClick={() => onAddClient(c)}
                    className={`w-full text-left px-3 py-2 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 hover:bg-surface-50 dark:hover:bg-surface-800/50 transition-colors ${
                      isAlreadySelected ? 'opacity-40 cursor-not-allowed' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-sky-100 dark:bg-sky-900/30 flex items-center justify-center text-sm text-sky-700 dark:text-sky-300 shrink-0">
                        👤
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate flex items-center gap-2">
                          {c.name}
                          <span className="text-xs text-surface-500 font-mono">
                            {c.clientNumber}
                          </span>
                          {isAlreadySelected && (
                            <span className="text-[10px] text-sky-600 dark:text-sky-400 font-semibold px-1.5 py-0.5 rounded bg-sky-100/50 dark:bg-sky-900/20">
                              추가됨
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-surface-500 mt-0.5 truncate">
                          {[
                            c.profile?.gender ? GENDER_LABEL[c.profile.gender] : null,
                            c.profile?.birthDate
                              ? `${computeAge(c.profile.birthDate)}세`
                              : null,
                            c.profile?.phone,
                          ]
                            .filter(Boolean)
                            .join(' · ') || '프로필 정보 없음'}
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 단체 섹션 — 검색어가 있을 때만 노출 */}
      {hasQuery && (
        <div>
          <p className="text-xs font-medium text-surface-500 mb-2 px-1">
            단체 {searchingPartners ? '검색 중...' : `(${partnerResults.length}개)`}
          </p>
          {partnerResults.length === 0 && !searchingPartners ? (
            <p className="text-xs text-surface-400 px-1 py-2">
              일치하는 단체가 없습니다.
            </p>
          ) : (
            <div className="space-y-2">
              {partnerResults.map((p) => (
                <button
                  key={p.id}
                  onClick={() => onPickPartner(p)}
                  className="w-full text-left px-3 py-2 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 hover:bg-surface-50 dark:hover:bg-surface-800/50 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center text-sm text-amber-700 dark:text-amber-300 shrink-0">
                      🏢
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate">
                        {p.name}
                      </p>
                      <p className="text-xs text-surface-500 mt-0.5 truncate">
                        {p.partnerType.name}
                      </p>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 직원 섹션 — 검색어가 있을 때만 노출 */}
      {hasQuery && (
        <div>
          <p className="text-xs font-medium text-surface-500 mb-2 px-1">
            직원 ({staffResults.length}명)
          </p>
          {staffResults.length === 0 ? (
            <p className="text-xs text-surface-400 px-1 py-2">
              일치하는 직원이 없습니다.
            </p>
          ) : (
            <div className="space-y-2">
              {staffResults.map((u) => (
                <button
                  key={u.id}
                  onClick={() => onPickStaff(u)}
                  className="w-full text-left px-3 py-2 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 hover:bg-surface-50 dark:hover:bg-surface-800/50 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center text-sm text-emerald-700 dark:text-emerald-300 shrink-0">
                      👥
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate">
                        {u.name}
                      </p>
                      <p className="text-xs text-surface-500 mt-0.5 truncate">
                        {orgMemberRoleLabel(u.role)}
                      </p>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 사업 섹션 */}
      <div>
        <p className="text-xs font-medium text-surface-500 mb-2 px-1">
          사업 ({categories.length}개)
        </p>
        {categories.length === 0 ? (
          totalCategories === 0 ? (
            <NoAssignedCategoriesNotice />
          ) : (
            <p className="text-sm text-surface-500 py-4 text-center">검색 결과가 없습니다.</p>
          )
        ) : (
          <div className="space-y-2">
            {capCategoryList(categories).shown.map((c) => (
              <button
                key={c.id}
                onClick={() => onPickCategory(c.id)}
                className="w-full text-left px-3 py-2 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 hover:bg-surface-50 dark:hover:bg-surface-800/50"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-primary-100 dark:bg-primary-900/30 flex items-center justify-center text-sm text-primary-700 dark:text-primary-300 shrink-0">
                    📋
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate">
                      {c.name}
                    </p>
                    <p className="text-xs text-surface-500 mt-0.5 truncate">{c.path}</p>
                  </div>
                </div>
              </button>
            ))}
            <CategoryListMoreHint hidden={capCategoryList(categories).hidden} />
          </div>
        )}
      </div>
    </div>
  );
}
