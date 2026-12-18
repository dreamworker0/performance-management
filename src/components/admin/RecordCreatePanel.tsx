import { useEffect, useMemo, useState } from 'react';
import { getClients } from '../../lib/api/clients';
import { getPartners } from '../../lib/api/partners';
import { getOrgMembers, type OrgMember } from '../../lib/api/users';
import type { CategoryNode } from '../../types/category';
import type { ClientListItem } from '../../types/client';
import type { Partner } from '../../types/partner';
import {
  UnifiedSearchView,
  PartnerCategoryPickView,
  PartnerRecordPanel,
  ClientCategoryPickView,
  ClientIndividualPanel,
  StaffCategoryPickView,
  StaffSingleRecordPanel,
  RecordEntryPanel,
} from './RecordEntryModalViews';
import { matchesSearch } from '../../lib/searchMatch';

// 실적 입력 패널 — 좌측 목록 옆 우측 sticky 패널로 동작.
// 통합 검색: 사업·이용자·단체·직원을 한 검색창에서 동시에 찾는다.
export default function RecordCreatePanel({
  categories,
  initialCategoryId,
  onClose,
  onSaved,
}: {
  categories: CategoryNode[];
  /**
   * 목록 위쪽 "사업" 필터에서 고른 사업. 입력할 수 있는 사업이면 검색을 건너뛰고 그 사업 입력 화면으로 연다.
   * 같은 사업을 두 번 찾게 하던 불편(2026-12-18 제보). 뒤로 가면 지금처럼 통합 검색으로 돌아간다.
   */
  initialCategoryId?: string;
  onClose: () => void;
  onSaved: (shouldClose?: boolean) => void;
}) {
  const [search, setSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(() =>
    initialCategoryId && categories.some((c) => c.id === initialCategoryId) ? initialCategoryId : null,
  );
  const [selectedClients, setSelectedClients] = useState<ClientListItem[]>([]);
  const [pickCategoryMode, setPickCategoryMode] = useState(false);
  const [selectedPartner, setSelectedPartner] = useState<Partner | null>(null);
  const [selectedStaff, setSelectedStaff] = useState<OrgMember | null>(null);

  const [clientResults, setClientResults] = useState<ClientListItem[]>([]);
  const [searchingClients, setSearchingClients] = useState(false);
  const [partnerResults, setPartnerResults] = useState<Partner[]>([]);
  const [searchingPartners, setSearchingPartners] = useState(false);

  // 직원 대상(STAFF) 실적의 대상자 검색. employee 권한도 접근 가능한
  // 라이트 구성원 목록(/users/members)을 쓴다. 관리자 전용 /users는 403.
  const [allStaff, setAllStaff] = useState<OrgMember[]>([]);
  useEffect(() => {
    getOrgMembers()
      .then((rows) => setAllStaff(rows))
      .catch(() => setAllStaff([]));
  }, []);
  const staffResults = useMemo(() => {
    if (!search.trim()) return [];
    return allStaff
      .filter((u) => matchesSearch(search, u.name))
      .slice(0, 20);
  }, [allStaff, search]);

  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === selectedCategoryId) ?? null,
    [categories, selectedCategoryId],
  );

  const stage:
    | 'search'
    | 'category-detail'
    | 'client-pick-category'
    | 'client-individual'
    | 'partner-pick-category'
    | 'partner-entry'
    | 'staff-pick-category'
    | 'staff-entry' =
    selectedStaff && selectedCategory
      ? 'staff-entry'
      : selectedStaff
        ? 'staff-pick-category'
        : selectedPartner && selectedCategory
          ? 'partner-entry'
          : selectedPartner
            ? 'partner-pick-category'
            : selectedClients.length > 0 && selectedCategory
              ? 'client-individual'
              : selectedClients.length > 0 && pickCategoryMode
                ? 'client-pick-category'
                : selectedCategory
                  ? 'category-detail'
                  : 'search';

  useEffect(() => {
    if (stage !== 'search') return;
    const q = search.trim();
    if (!q) {
      setClientResults([]);
      setPartnerResults([]);
      setSearchingClients(false);
      setSearchingPartners(false);
      return;
    }
    setSearchingClients(true);
    setSearchingPartners(true);
    const t = setTimeout(() => {
      getClients({ status: 'active', search: q, page: 1, limit: 20 })
        .then((res) => setClientResults(res.clients))
        .catch(() => setClientResults([]))
        .finally(() => setSearchingClients(false));
      getPartners({ isActive: true, search: q })
        .then((rows) => setPartnerResults(Array.isArray(rows) ? rows.slice(0, 20) : []))
        .catch(() => setPartnerResults([]))
        .finally(() => setSearchingPartners(false));
    }, 250);
    return () => clearTimeout(t);
  }, [search, stage]);

  const filteredCategories = useMemo(() => {
    if (!search.trim()) return categories;
    return categories.filter((c) => matchesSearch(search, c.path, c.name));
  }, [categories, search]);

  function back() {
    if (stage === 'category-detail') setSelectedCategoryId(null);
    else if (stage === 'client-individual') setSelectedCategoryId(null);
    else if (stage === 'partner-entry') setSelectedCategoryId(null);
    else if (stage === 'staff-entry') setSelectedCategoryId(null);
    else if (stage === 'partner-pick-category') setSelectedPartner(null);
    else if (stage === 'staff-pick-category') setSelectedStaff(null);
    else if (stage === 'client-pick-category') {
      setSelectedClients([]);
      setPickCategoryMode(false);
    }
  }

  const title =
    stage === 'search'
      ? '실적 입력'
      : stage === 'client-pick-category' || stage === 'partner-pick-category' || stage === 'staff-pick-category'
        ? '사업 선택'
        : stage === 'client-individual'
          ? '실적 입력 (일괄)'
          : stage === 'partner-entry'
            ? '단체 실적 입력'
            : stage === 'staff-entry'
              ? '직원 실적 입력'
              : '실적 입력';

  return (
    <div className="border border-surface-200 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-900 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-surface-200 dark:border-surface-700">
        <div className="flex items-center gap-2">
          {stage !== 'search' && (
            <button
              onClick={back}
              className="text-sm text-surface-600 dark:text-surface-300 hover:text-surface-900 dark:hover:text-surface-100"
              title="이전 단계"
            >
              ←
            </button>
          )}
          <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">{title}</p>
        </div>
        <button
          onClick={onClose}
          className="text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 text-xl leading-none"
          title="닫기"
        >
          ×
        </button>
      </div>

      <div className="max-h-[calc(100vh_-_180px)] overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
        {stage === 'search' && (
          <UnifiedSearchView
            search={search}
            setSearch={setSearch}
            categories={filteredCategories}
            totalCategories={categories.length}
            clientResults={clientResults}
            searchingClients={searchingClients}
            partnerResults={partnerResults}
            searchingPartners={searchingPartners}
            staffResults={staffResults}
            onPickCategory={setSelectedCategoryId}
            onPickPartner={setSelectedPartner}
            onPickStaff={setSelectedStaff}
            selectedClients={selectedClients}
            onAddClient={(c) => {
              if (!selectedClients.some((sc) => sc.id === c.id)) {
                setSelectedClients((prev) => [...prev, c]);
              }
              setSearch('');
            }}
            onRemoveClient={(id) => setSelectedClients((prev) => prev.filter((sc) => sc.id !== id))}
            onGoToPickCategory={() => setPickCategoryMode(true)}
          />
        )}

        {stage === 'category-detail' && selectedCategory && (
          <RecordEntryPanel key={selectedCategory.id} category={selectedCategory} onSaved={onSaved} />
        )}

        {stage === 'client-pick-category' && selectedClients.length > 0 && (
          <ClientCategoryPickView clients={selectedClients} categories={categories} onPick={setSelectedCategoryId} />
        )}

        {stage === 'client-individual' && selectedCategory && selectedClients.length > 0 && (
          <ClientIndividualPanel
            key={`${selectedClients.map((c) => c.id).join('-')}-${selectedCategory.id}`}
            clients={selectedClients}
            category={selectedCategory}
            onSaved={onSaved}
          />
        )}

        {stage === 'partner-pick-category' && selectedPartner && (
          <PartnerCategoryPickView partner={selectedPartner} categories={categories} onPick={setSelectedCategoryId} />
        )}

        {stage === 'partner-entry' && selectedCategory && selectedPartner && (
          <PartnerRecordPanel partner={selectedPartner} category={selectedCategory} onSaved={onSaved} />
        )}

        {stage === 'staff-pick-category' && selectedStaff && (
          <StaffCategoryPickView staff={selectedStaff} categories={categories} onPick={setSelectedCategoryId} />
        )}

        {stage === 'staff-entry' && selectedCategory && selectedStaff && (
          <StaffSingleRecordPanel staff={selectedStaff} category={selectedCategory} onSaved={onSaved} />
        )}
      </div>
    </div>
  );
}
