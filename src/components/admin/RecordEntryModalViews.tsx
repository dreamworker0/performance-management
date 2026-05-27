import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { createPerformanceRecord } from '../../lib/api/performance';
import type { CategoryNode } from '../../types/category';
import type { ClientListItem } from '../../types/client';
import { GENDER_LABEL, computeAge } from '../../types/client';
import type { Partner } from '../../types/partner';
import type { RecordType } from '../../types/performance';
import { RECORD_TYPE_LABEL, RECORD_TYPE_DESC } from '../../types/performance';
import {
  Section,
  EditField,
  IndividualForm,
  AttendanceForm,
  AggregateForm,
  PartnerForm,
  StaffForm,
} from './RecordEntryForms';

// 실적 입력 모달 내 유형 선택용 (RecordType만)
const TYPES: RecordType[] = ['INDIVIDUAL', 'ATTENDANCE', 'AGGREGATE', 'PARTNER', 'STAFF'];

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
  onPickCategory,
  onPickPartner,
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
  onPickCategory: (id: string) => void;
  onPickPartner: (p: Partner) => void;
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
        placeholder="사업, 이용자(이름·전화) 또는 단체명 검색"
        autoFocus
        className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded-lg bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-none focus:border-primary-500"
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
                      <div className="w-8 h-8 rounded-full bg-sky-100 dark:bg-sky-900/30 flex items-center justify-center text-sm text-sky-700 dark:text-sky-300 flex-shrink-0">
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
                    <div className="w-8 h-8 rounded-full bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center text-sm text-amber-700 dark:text-amber-300 flex-shrink-0">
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

      {/* 사업 섹션 */}
      <div>
        <p className="text-xs font-medium text-surface-500 mb-2 px-1">
          사업 ({categories.length}개)
        </p>
        {categories.length === 0 ? (
          <p className="text-sm text-surface-500 py-4 text-center">
            {totalCategories === 0 ? '활성 사업이 없습니다.' : '검색 결과가 없습니다.'}
          </p>
        ) : (
          <div className="space-y-2">
            {categories.map((c) => (
              <button
                key={c.id}
                onClick={() => onPickCategory(c.id)}
                className="w-full text-left px-3 py-2 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 hover:bg-surface-50 dark:hover:bg-surface-800/50"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-primary-100 dark:bg-primary-900/30 flex items-center justify-center text-sm text-primary-700 dark:text-primary-300 flex-shrink-0">
                    {c.isInternal ? '👥' : '📋'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate">
                      {c.name}
                    </p>
                    <p className="text-xs text-surface-500 mt-0.5 truncate">{c.path}</p>
                  </div>
                  {c.isInternal && (
                    <span className="text-xs px-2 py-0.5 rounded-full flex-shrink-0 bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
                      직원
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// 단체가 먼저 선택된 상태에서 사업을 고르는 단계
export function PartnerCategoryPickView({
  partner,
  categories,
  onPick,
}: {
  partner: Partner;
  categories: CategoryNode[];
  onPick: (id: string) => void;
}) {
  const [search, setSearch] = useState('');
  const filtered = useMemo(() => {
    const list = categories.filter((c) => !c.isInternal);
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (c) => c.path.toLowerCase().includes(q) || c.name.toLowerCase().includes(q),
    );
  }, [categories, search]);

  return (
    <div className="p-4 space-y-3">
      <div className="px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800">
        <p className="text-xs text-surface-500 mb-0.5">선택한 단체</p>
        <p className="text-sm font-semibold text-amber-700 dark:text-amber-400 truncate">
          {partner.name}
        </p>
      </div>
      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="사업 이름·경로로 검색"
        autoFocus
        className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded-lg bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-none"
      />
      <div className="space-y-2">
        {filtered.length === 0 ? (
          <p className="text-sm text-surface-500 py-4 text-center">
            검색 결과가 없습니다.
          </p>
        ) : (
          filtered.map((c) => (
            <button
              key={c.id}
              onClick={() => onPick(c.id)}
              className="w-full text-left px-3 py-2 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 hover:bg-surface-50 dark:hover:bg-surface-800/50"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-primary-100 dark:bg-primary-900/30 flex items-center justify-center text-sm text-primary-700 dark:text-primary-300 flex-shrink-0">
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
          ))
        )}
      </div>
    </div>
  );
}

// 단체가 고정(Lock)된 상태의 전용 실적 입력 패널
export function PartnerRecordPanel({
  partner,
  category,
  onSaved,
}: {
  partner: Partner;
  category: CategoryNode;
  onSaved: (shouldClose?: boolean) => void;
}) {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [session, setSession] = useState(1);
  const [headCount, setHeadCount] = useState(1);
  const [isPaid, setIsPaid] = useState<'null' | 'true' | 'false'>('null');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit() {
    if (headCount < 1) {
      toast.error('인원수는 1 이상이어야 합니다.');
      return;
    }
    setSaving(true);
    try {
      await createPerformanceRecord({
        recordType: 'PARTNER',
        categoryId: category.id,
        date,
        session,
        partnerId: partner.id,
        headCount,
        isPaid: isPaid === 'null' ? null : isPaid === 'true',
        note: note || null,
      });
      toast.success(`등록되었습니다. (${headCount}명)`);
      onSaved();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '등록에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="p-4 space-y-5">
      {/* 사업·단체 헤더 */}
      <div className="grid grid-cols-2 gap-3">
        <div className="px-3 py-2 rounded-lg bg-primary-50 dark:bg-primary-900/20 border border-primary-200 dark:border-primary-800">
          <p className="text-xs text-surface-500 mb-0.5">사업</p>
          <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate">
            {category.name}
          </p>
          <p className="text-[11px] text-surface-500 mt-0.5 truncate">{category.path}</p>
        </div>
        <div className="px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800">
          <p className="text-xs text-surface-500 mb-0.5">선택한 단체</p>
          <p className="text-sm font-semibold text-amber-700 dark:text-amber-400 truncate">
            {partner.name}
          </p>
          <p className="text-[11px] text-surface-500 mt-0.5 truncate">{partner.partnerType.name}</p>
        </div>
      </div>

      <Section title="입력 옵션">
        <div className="grid grid-cols-2 gap-3">
          <EditField label="날짜">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            />
          </EditField>
          <EditField label="회차">
            <input
              type="number"
              min={1}
              value={session}
              onChange={(e) => setSession(Math.max(1, Number(e.target.value)))}
              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            />
          </EditField>
        </div>
      </Section>

      <Section title="단체 실적 세부사항">
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <EditField label="참여 인원수">
              <input
                type="number"
                min={1}
                value={headCount}
                onChange={(e) => setHeadCount(Math.max(1, Number(e.target.value)))}
                className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
              />
            </EditField>
            <EditField label="유료/무료">
              <select
                value={isPaid}
                onChange={(e) => setIsPaid(e.target.value as 'null' | 'true' | 'false')}
                className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
              >
                <option value="null">해당 없음</option>
                <option value="true">유료</option>
                <option value="false">무료</option>
              </select>
            </EditField>
          </div>
          <EditField label="비고">
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="특이사항 입력"
              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            />
          </EditField>
        </div>
      </Section>

      <div className="flex justify-end gap-2 pt-2">
        <button
          onClick={submit}
          disabled={saving}
          className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-semibold rounded shadow active:scale-95 transition-all"
        >
          {saving ? '등록 중...' : '단체 실적 등록'}
        </button>
      </div>
    </div>
  );
}

// 이용자가 먼저 선택된 상태에서 사업을 고르는 단계.
// 직원 전용 사업은 INDIVIDUAL 대상이 아니므로 숨긴다.
export function ClientCategoryPickView({
  clients,
  categories,
  onPick,
}: {
  clients: ClientListItem[];
  categories: CategoryNode[];
  onPick: (id: string) => void;
}) {
  const [search, setSearch] = useState('');
  const filtered = useMemo(() => {
    const list = categories.filter((c) => !c.isInternal);
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (c) => c.path.toLowerCase().includes(q) || c.name.toLowerCase().includes(q),
    );
  }, [categories, search]);

  return (
    <div className="p-4 space-y-3">
      <div className="px-3 py-2 rounded-lg bg-sky-50 dark:bg-sky-900/20 border border-sky-200 dark:border-sky-800">
        <p className="text-xs text-surface-500 mb-0.5">선택한 이용자 ({clients.length}명)</p>
        <p className="text-sm font-semibold text-sky-700 dark:text-sky-400 truncate" title={clients.map(c => c.name).join(', ')}>
          {clients.map((c) => c.name).join(', ')}
        </p>
      </div>
      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="사업 이름·경로로 검색"
        autoFocus
        className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded-lg bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-none"
      />
      <div className="space-y-2">
        {filtered.length === 0 ? (
          <p className="text-sm text-surface-500 py-4 text-center">
            검색 결과가 없습니다.
          </p>
        ) : (
          filtered.map((c) => (
            <button
              key={c.id}
              onClick={() => onPick(c.id)}
              className="w-full text-left px-3 py-2 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 hover:bg-surface-50 dark:hover:bg-surface-800/50"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-primary-100 dark:bg-primary-900/30 flex items-center justify-center text-sm text-primary-700 dark:text-primary-300 flex-shrink-0">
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
          ))
        )}
      </div>
    </div>
  );
}

// 이용자+사업이 모두 선택된 상태의 INDIVIDUAL 전용 입력 패널.
// 유형 선택 단계는 생략 — 이용자 컨텍스트에선 INDIVIDUAL만 의미가 있다.
export function ClientIndividualPanel({
  clients,
  category,
  onSaved,
}: {
  clients: ClientListItem[];
  category: CategoryNode;
  onSaved: (shouldClose?: boolean) => void;
}) {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [session, setSession] = useState(1);

  return (
    <div className="p-4 space-y-5">
      {/* 사업·이용자 헤더 */}
      <div className="grid grid-cols-2 gap-3">
        <div className="px-3 py-2 rounded-lg bg-primary-50 dark:bg-primary-900/20 border border-primary-200 dark:border-primary-800">
          <p className="text-xs text-surface-500 mb-0.5">사업</p>
          <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate">
            {category.name}
          </p>
          <p className="text-[11px] text-surface-500 mt-0.5 truncate">{category.path}</p>
        </div>
        <div className="px-3 py-2 rounded-lg bg-sky-50 dark:bg-sky-900/20 border border-sky-200 dark:border-sky-800 max-h-20 overflow-y-auto">
          <p className="text-xs text-surface-500 mb-0.5">이용자 ({clients.length}명)</p>
          <p className="text-sm font-semibold text-sky-700 dark:text-sky-400 truncate" title={clients.map(c => c.name).join(', ')}>
            {clients.map((c) => c.name).join(', ')}
          </p>
        </div>
      </div>

      <Section title="입력 옵션">
        <div className="grid grid-cols-2 gap-3">
          <EditField label="날짜">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            />
          </EditField>
          <EditField label="회차">
            <input
              type="number"
              min={1}
              value={session}
              onChange={(e) => setSession(Math.max(1, Number(e.target.value)))}
              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            />
          </EditField>
        </div>
      </Section>

      <Section title="개별 실적 입력">
        <IndividualForm
          categoryId={category.id}
          date={date}
          session={session}
          onSaved={onSaved}
          lockedClients={clients}
        />
      </Section>
    </div>
  );
}

// ── 입력 패널 (모달 내부) ────────────────────────────────────────
export function RecordEntryPanel({
  category,
  onSaved,
}: {
  category: CategoryNode;
  onSaved: (shouldClose?: boolean) => void;
}) {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [session, setSession] = useState(1);
  const [recordType, setRecordType] = useState<RecordType>('INDIVIDUAL');

  function isTypeDisabled(t: RecordType): boolean {
    if (t === 'STAFF') return !category.isInternal;
    return false;
  }

  return (
    <div className="p-4 space-y-5">
      {/* 사업 헤더 */}
      <div className="flex flex-col items-center text-center">
        <div className="w-16 h-16 rounded-full bg-primary-100 dark:bg-primary-900/30 flex items-center justify-center text-2xl">
          {category.isInternal ? '👥' : '📋'}
        </div>
        <p className="text-base font-semibold text-surface-900 dark:text-surface-100 mt-2">
          {category.name}
        </p>
        <p className="text-xs text-surface-500 mt-0.5 break-all">{category.path}</p>
        {category.isInternal && (
          <span className="mt-2 text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
            직원 사업
          </span>
        )}
      </div>

      {/* 입력 옵션 */}
      <Section title="입력 옵션">
        <div className="grid grid-cols-2 gap-3">
          <EditField label="날짜">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            />
          </EditField>
          <EditField label="회차">
            <input
              type="number"
              min={1}
              value={session}
              onChange={(e) => setSession(Math.max(1, Number(e.target.value)))}
              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            />
          </EditField>
        </div>
      </Section>

      {/* 실적 유형 */}
      <Section title="실적 유형">
        <div className="grid grid-cols-2 gap-2">
          {TYPES.map((t) => {
            const disabled = isTypeDisabled(t);
            const active = recordType === t;
            return (
              <button
                key={t}
                disabled={disabled}
                onClick={() => setRecordType(t)}
                className={`p-2 text-xs rounded border text-left ${
                  active
                    ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300'
                    : disabled
                      ? 'border-surface-200 dark:border-surface-700 text-surface-400 cursor-not-allowed'
                      : 'border-surface-300 dark:border-surface-600 hover:border-primary-300 text-surface-700 dark:text-surface-300'
                }`}
                title={disabled ? '이 사업은 STAFF 유형을 지원하지 않습니다' : ''}
              >
                <div className="font-semibold">{RECORD_TYPE_LABEL[t]}</div>
                <div className="text-[10px] text-surface-500 mt-0.5 leading-tight">
                  {RECORD_TYPE_DESC[t]}
                </div>
              </button>
            );
          })}
        </div>
      </Section>

      {/* 입력 폼 */}
      <Section title={`${RECORD_TYPE_LABEL[recordType]} 입력`}>
        {recordType === 'INDIVIDUAL' && (
          <IndividualForm categoryId={category.id} date={date} session={session} onSaved={onSaved} />
        )}
        {recordType === 'ATTENDANCE' && (
          <AttendanceForm categoryId={category.id} date={date} session={session} onSaved={onSaved} />
        )}
        {recordType === 'AGGREGATE' && (
          <AggregateForm categoryId={category.id} date={date} session={session} onSaved={onSaved} />
        )}
        {recordType === 'PARTNER' && (
          <PartnerForm categoryId={category.id} date={date} session={session} onSaved={onSaved} />
        )}
        {recordType === 'STAFF' && (
          <StaffForm categoryId={category.id} date={date} session={session} onSaved={onSaved} />
        )}
      </Section>
    </div>
  );
}
