import { useEffect, useMemo, useState } from 'react';
import { getClients } from '../../lib/api/clients';
import { getPartners } from '../../lib/api/partners';
import type { CategoryNode } from '../../types/category';
import type { ClientListItem } from '../../types/client';
import type { Partner } from '../../types/partner';
import {
  UnifiedSearchView,
  PartnerCategoryPickView,
  PartnerRecordPanel,
  ClientCategoryPickView,
  ClientIndividualPanel,
  RecordEntryPanel,
} from './RecordEntryModalViews';

// 실적 입력 모달
// 통합 검색: 사업과 이용자, 단체를 한 검색창에서 동시에 찾는다.
// - 사업 선택 → 기존 5가지 유형 패널
// - 이용자 선택 → 사업 선택 단계 → INDIVIDUAL 입력 폼(이용자 prefill)
// - 단체 선택 → 사업 선택 단계 → PARTNER 입력 폼(단체 prefill)
export default function RecordEntryModal({
  categories,
  onClose,
  onSaved,
}: {
  categories: CategoryNode[];
  onClose: () => void;
  onSaved: (shouldClose?: boolean) => void;
}) {
  const [search, setSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);

  // 이용자 다중 선택을 위한 상태 배열
  const [selectedClients, setSelectedClients] = useState<ClientListItem[]>([]);
  const [pickCategoryMode, setPickCategoryMode] = useState(false);

  // 단체 선택을 위한 상태
  const [selectedPartner, setSelectedPartner] = useState<Partner | null>(null);

  // 이용자 및 단체 검색 (디바운스 250ms, 상위 20명)
  const [clientResults, setClientResults] = useState<ClientListItem[]>([]);
  const [searchingClients, setSearchingClients] = useState(false);
  const [partnerResults, setPartnerResults] = useState<Partner[]>([]);
  const [searchingPartners, setSearchingPartners] = useState(false);

  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === selectedCategoryId) ?? null,
    [categories, selectedCategoryId],
  );

  // 단계 결정
  // - search: 통합 검색 화면
  // - category-detail: 사업만 선택된 상태 → 유형 선택 패널
  // - client-pick-category: 이용자 다중 선택 후 사업 미선택 → 사업 선택 단계
  // - client-individual: 이용자 다중 선택 + 사업 선택 → INDIVIDUAL 폼 (일괄 대입)
  // - partner-pick-category: 단체 선택 후 사업 미선택 → 단체용 사업 선택 단계
  // - partner-entry: 단체 선택 + 사업 선택 → 단체 전용 일괄 입력 폼
  const stage: 'search' | 'category-detail' | 'client-pick-category' | 'client-individual' | 'partner-pick-category' | 'partner-entry' =
    selectedPartner && selectedCategory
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
    // 통합 검색 첫 화면(stage === 'search')이 아닐 때는 검색을 건너뜀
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
      // 이용자 검색
      getClients({ status: 'active', search: q })
        .then((rows) => {
          if (Array.isArray(rows)) setClientResults(rows.slice(0, 20));
          else setClientResults([]);
        })
        .catch(() => setClientResults([]))
        .finally(() => setSearchingClients(false));

      // 단체 검색
      getPartners({ isActive: true, search: q })
        .then((rows) => {
          if (Array.isArray(rows)) setPartnerResults(rows.slice(0, 20));
          else setPartnerResults([]);
        })
        .catch(() => setPartnerResults([]))
        .finally(() => setSearchingPartners(false));
    }, 250);
    return () => clearTimeout(t);
  }, [search, stage]);

  const filteredCategories = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter(
      (c) => c.path.toLowerCase().includes(q) || c.name.toLowerCase().includes(q),
    );
  }, [categories, search]);

  function back() {
    if (stage === 'category-detail') setSelectedCategoryId(null);
    else if (stage === 'client-individual') setSelectedCategoryId(null);
    else if (stage === 'partner-entry') setSelectedCategoryId(null);
    else if (stage === 'partner-pick-category') setSelectedPartner(null);
    else if (stage === 'client-pick-category') {
      setSelectedClients([]);
      setPickCategoryMode(false);
    }
  }

  const title =
    stage === 'search'
      ? '실적 입력'
      : stage === 'client-pick-category' || stage === 'partner-pick-category'
        ? '사업 선택'
        : stage === 'client-individual'
          ? '실적 입력 (일괄)'
          : stage === 'partner-entry'
            ? '단체 실적 입력'
            : '실적 입력';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white dark:bg-surface-900 rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col">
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
            <h2 className="text-base font-semibold text-surface-900 dark:text-surface-100">
              {title}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 text-xl leading-none"
            title="닫기"
          >
            ×
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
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
              onPickCategory={setSelectedCategoryId}
              onPickPartner={setSelectedPartner}
              selectedClients={selectedClients}
              onAddClient={(c) => {
                if (!selectedClients.some((sc) => sc.id === c.id)) {
                  setSelectedClients((prev) => [...prev, c]);
                }
                setSearch(''); // 추가 완료 시 검색어 초기화로 연속 추가 유도
              }}
              onRemoveClient={(id) => {
                setSelectedClients((prev) => prev.filter((sc) => sc.id !== id));
              }}
              onGoToPickCategory={() => setPickCategoryMode(true)}
            />
          )}

          {stage === 'category-detail' && selectedCategory && (
            <RecordEntryPanel
              key={selectedCategory.id}
              category={selectedCategory}
              onSaved={onSaved}
            />
          )}

          {stage === 'client-pick-category' && selectedClients.length > 0 && (
            <ClientCategoryPickView
              clients={selectedClients}
              categories={categories}
              onPick={setSelectedCategoryId}
            />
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
            <PartnerCategoryPickView
              partner={selectedPartner}
              categories={categories}
              onPick={setSelectedCategoryId}
            />
          )}

          {stage === 'partner-entry' && selectedCategory && selectedPartner && (
            <PartnerRecordPanel
              partner={selectedPartner}
              category={selectedCategory}
              onSaved={onSaved}
            />
          )}
        </div>
      </div>
    </div>
  );
}
