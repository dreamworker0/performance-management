import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { getClients, type ListClientsParams } from '../../lib/api/clients';
import { useClientSearch } from '../../hooks/useClientSearch';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';
import { useMyOrganization } from '../../hooks/useMyOrganization';
import { formatClientSearchHint, normalizeClientSearchFields } from '../../lib/clientSearchFields';
import { addEnrollments } from '../../lib/api/performance';
import type { OrgMember } from '../../lib/api/users';
import type { CategoryNode } from '../../types/category';
import type { ClientListItem } from '../../types/client';
import { GENDER_LABEL, computeAge } from '../../types/client';
import type { Enrollment } from '../../types/performance';
import { matchesSearch } from '../../lib/searchMatch';

// 후보 목록은 서버 페이지 단위로만 가져온다 — 기관 이용자가 수천 명이어도
// 응답 크기와 렌더 노드 수를 한 페이지 분량으로 일정하게 유지한다.
const CANDIDATE_PAGE_SIZE = 50;

// 우측 패널 — 이용자 추가
//
// 예전에는 검색창 아래에 체크박스 목록이 있어, 이름을 치고 **탭으로 목록까지 내려가**
// 체크해야 했다. Enter는 첫 후보를 그냥 집었는데, 동명이인이면 누가 집혔는지 알 수 없었다.
// 실적 개별 입력과 같은 자동완성으로 바꾼다 — 치면 아래에 뜨고, 화살표로 고르고, Enter로 담는다.
export function EnrollmentAddPanel({
  categoryId,
  enrollments,
  onClose,
  onSaved,
}: {
  categoryId: string;
  enrollments: Enrollment[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const [query, setQuery] = useState('');
  // 담은 사람은 이용자 정보째로 보관한다 — 검색어를 바꿔 목록이 교체돼도 칩으로 남는다.
  const [selected, setSelected] = useState<Map<string, ClientListItem>>(new Map());
  const [saving, setSaving] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const [hint, setHint] = useState('');

  // 결과에 함께 보여줄 항목은 기관 설정을 따른다(실적 개별 입력과 같은 조합).
  const { organization } = useMyOrganization();
  const searchFields = normalizeClientSearchFields(organization?.clientSearchFields);

  // 디바운스·이전 요청 취소·상한은 useClientSearch가 맡는다.
  const { results: searchResults, searching } = useClientSearch(query, {
    onError: () => toast.error('이용자 검색에 실패했습니다.'),
  });

  // 이름을 적지 않았을 때 훑어볼 명부. 첫 페이지만 받고 필요하면 이어 붙인다 —
  // 이용자가 수천 명이어도 응답 크기와 렌더 노드 수를 한 페이지 분량으로 유지한다.
  const [roster, setRoster] = useState<ClientListItem[]>([]);
  const [rosterTotal, setRosterTotal] = useState(0);
  const [rosterPage, setRosterPage] = useState(1);
  const [rosterLoading, setRosterLoading] = useState(true);

  const loadRoster = useCallback(async (page: number, base: ClientListItem[]) => {
    setRosterLoading(true);
    try {
      const params: ListClientsParams & { page: number; limit: number } = {
        status: 'active',
        page,
        limit: CANDIDATE_PAGE_SIZE,
      };
      const res = await getClients(params);
      setRoster([...base, ...res.clients]);
      setRosterTotal(res.total);
      setRosterPage(page);
    } catch {
      toast.error('이용자 목록을 불러오지 못했습니다.');
    } finally {
      setRosterLoading(false);
    }
  }, []);

  useEffect(() => { void loadRoster(1, []); }, [loadRoster]);

  const enrolledIds = useMemo(() => new Set(enrollments.map((e) => e.clientId)), [enrollments]);

  const hasQuery = query.trim() !== '';
  const options = hasQuery ? searchResults : roster;

  /**
   * 같은 이름이 목록에 둘 이상이면 그 줄에는 생년월일을 반드시 붙인다.
   *
   * 기관이 고른 표시 항목이 성별·나이뿐일 수도 있는데, 동명이인은 나이까지 같을 수
   * 있다. 누구인지 가릴 수 없는 목록에서 고르게 해서는 안 된다.
   */
  const duplicateNames = useMemo(() => {
    const count = new Map<string, number>();
    options.forEach((c) => count.set(c.name, (count.get(c.name) ?? 0) + 1));
    return new Set(
      Array.from(count.entries())
        .filter(([, n]) => n > 1)
        .map(([name]) => name),
    );
  }, [options]);

  function describe(c: ClientListItem): string {
    const hintText = formatClientSearchHint(c, searchFields);
    const birth = c.profile?.birthDate?.slice(0, 10) ?? '';
    const needBirth = duplicateNames.has(c.name) && birth && !hintText.includes(birth);
    return [needBirth ? `생 ${birth}` : '', hintText].filter(Boolean).join(' · ');
  }

  /** 담을 수 있는 사람인지 — 이미 명단에 있거나 이미 담은 사람은 다시 담지 않는다. */
  function pickableOf(c: ClientListItem): { ok: boolean; reason: string } {
    if (enrolledIds.has(c.id)) return { ok: false, reason: '이미 명단에 있음' };
    if (selected.has(c.id)) return { ok: false, reason: '담음' };
    return { ok: true, reason: '' };
  }

  const pickable = useMemo(
    () => options.filter((c) => !enrolledIds.has(c.id) && !selected.has(c.id)),
    [options, enrolledIds, selected],
  );

  // 검색 결과가 도착하면 목록을 열고 포커스를 초기화한다.
  useEffect(() => {
    if (searchResults.length > 0) {
      setIsOpen(true);
      setFocusedIndex(-1);
    }
  }, [searchResults]);

  useEffect(() => { setHint(''); }, [query]);

  // 자동완성 바깥을 누르면 닫는다.
  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('.autocomplete-container')) setIsOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  function pick(client: ClientListItem) {
    if (!pickableOf(client).ok) return;
    setSelected((prev) => new Map(prev).set(client.id, client));
    setQuery('');
    setFocusedIndex(-1);
    setHint('');
    // 담은 뒤에는 닫는다. 목록이 떠 있으면 아래 "추가" 버튼을 덮어 손이 한 번 더 간다.
    setIsOpen(false);
  }

  function unpick(id: string) {
    setSelected((prev) => {
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setIsOpen(false);
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setIsOpen(true);
      if (options.length === 0) return;
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setFocusedIndex((prev) => {
        const start = prev < 0 ? (step === 1 ? -1 : 0) : prev;
        return (start + step + options.length) % options.length;
      });
      return;
    }
    if (e.key !== 'Enter') return;

    e.preventDefault();
    const focused = focusedIndex >= 0 ? options[focusedIndex] : undefined;
    if (focused) {
      const { ok, reason } = pickableOf(focused);
      if (!ok) {
        setHint(reason === '담음'
          ? `${focused.name} 님은 이미 담았습니다.`
          : `${focused.name} 님은 이미 명단에 있습니다.`);
        return;
      }
      pick(focused);
      return;
    }
    // 화살표로 고르지 않은 채 Enter — 담을 사람이 딱 한 명일 때만 담는다.
    // 예전에는 첫 후보를 그냥 집었다. 동명이인이면 누가 담겼는지 알 수 없었다.
    if (pickable.length === 1) {
      pick(pickable[0]!);
      return;
    }
    if (pickable.length > 1) setHint('찾은 사람이 여러 명입니다 — 화살표(↑↓)로 골라주세요.');
  };

  async function handleAdd() {
    if (selected.size === 0) {
      toast.error('추가할 이용자를 선택해주세요.');
      return;
    }
    setSaving(true);
    try {
      const result = await addEnrollments({ categoryId, clientIds: Array.from(selected.keys()) });
      toast.success(`${result.added}명 추가`);
      setSelected(new Map());
      await onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '추가에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  // 담아만 놓고 "추가"를 누르지 않은 채 메뉴를 옮기면 고른 것이 사라진다.
  useUnsavedGuard(selected.size > 0, '출석부 명단 추가');

  const listLoading = hasQuery ? searching : rosterLoading;
  const hasMoreRoster = !hasQuery && roster.length < rosterTotal;

  return (
    <div className="border border-surface-200 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-900 flex flex-col">
      <div className="flex-none flex items-center justify-between px-4 py-3 border-b border-surface-200 dark:border-surface-700">
        <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">이용자 추가</p>
        <button
          onClick={onClose}
          className="text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 text-xl leading-none"
          title="닫기"
        >
          ×
        </button>
      </div>

      <div className="px-4 pt-4 pb-3 space-y-2">
        <div className="autocomplete-container">
          {/* 담은 이용자 — 검색어를 바꿔 목록이 교체돼도 여기서 확인·해제한다 */}
          {selected.size > 0 && (
            <div className="client-chip-list select-none">
              {Array.from(selected.values()).map((c) => (
                <span key={c.id} className="client-chip animate-slide-in">
                  <span>{c.name}</span>
                  <span className="text-[10px] text-surface-500 font-mono">({c.clientNumber})</span>
                  <button
                    type="button"
                    onClick={() => unpick(c.id)}
                    className="client-chip-remove"
                    aria-label={`${c.name} 선택 해제`}
                    title="제외"
                  >
                    <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="relative">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onFocus={() => { if (hasQuery) setIsOpen(true); }}
              onKeyDown={handleKeyDown}
              placeholder="이름 또는 번호로 찾아 Enter로 담기..."
              aria-label="이용자 찾기"
              role="combobox"
              aria-expanded={isOpen}
              aria-controls="enrollment-add-listbox"
              autoFocus
              className="w-full pl-8 pr-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500 focus:ring-1 focus:ring-primary-500"
            />
            <div className="absolute left-2.5 top-1/2 -translate-y-1/2 text-surface-400">
              {listLoading ? (
                <div className="w-3.5 h-3.5 rounded-full border border-surface-300 border-t-primary-500 animate-spin" />
              ) : (
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
              )}
            </div>
            {/* 이름을 모르고 훑어보는 쓰임도 남긴다 — 치지 않아도 명부를 펼칠 수 있다. */}
            <button
              type="button"
              onClick={() => setIsOpen((prev) => !prev)}
              aria-label={isOpen ? '목록 닫기' : '명부에서 고르기'}
              title={isOpen ? '목록 닫기' : '명부에서 고르기'}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-surface-400 hover:text-surface-600 dark:hover:text-surface-200"
            >
              <svg className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
          </div>

          {isOpen && (
            <div className="autocomplete-dropdown shadow-lg" role="listbox" id="enrollment-add-listbox">
              {options.length === 0 ? (
                <div className="px-4 py-3 text-xs text-center text-surface-500">
                  {listLoading
                    ? '불러오는 중...'
                    : hasQuery
                      ? '검색 결과가 없습니다.'
                      : '등록된 이용자가 없습니다.'}
                </div>
              ) : (
                <>
                  {options.map((c, index) => {
                    const { ok, reason } = pickableOf(c);
                    return (
                      <div
                        key={c.id}
                        role="option"
                        aria-selected={index === focusedIndex}
                        aria-disabled={!ok}
                        onClick={() => pick(c)}
                        onMouseEnter={() => setFocusedIndex(index)}
                        className={`autocomplete-item text-xs ${
                          ok
                            ? 'text-surface-900 dark:text-surface-100'
                            : 'text-surface-400 cursor-not-allowed'
                        } ${index === focusedIndex ? 'autocomplete-item-active' : ''}`}
                      >
                        <div className="flex-1 text-left">
                          <span className="font-semibold">{c.name}</span>
                          <span className="ml-1.5 text-[10px] text-surface-500 font-mono">
                            ({c.clientNumber})
                          </span>
                          {!ok && (
                            <span className="ml-2 text-[10px] font-medium text-surface-500">{reason}</span>
                          )}
                        </div>
                        <span className="text-[10px] text-surface-500 truncate max-w-[45%] text-right">
                          {describe(c)}
                        </span>
                      </div>
                    );
                  })}

                  {hasMoreRoster && (
                    <button
                      type="button"
                      onClick={() => void loadRoster(rosterPage + 1, roster)}
                      disabled={rosterLoading}
                      className="w-full px-3 py-2 text-xs font-medium text-primary-600 dark:text-primary-400 hover:bg-surface-50 dark:hover:bg-surface-800/50 disabled:opacity-50"
                    >
                      {rosterLoading ? '불러오는 중...' : `더 보기 (남은 ${rosterTotal - roster.length}명)`}
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        <p className="text-xs text-surface-500">
          {hint ? (
            <span className="text-amber-600 dark:text-amber-400">{hint}</span>
          ) : (
            '이름을 치면 아래에 뜹니다. 같은 이름이 여럿이면 생년월일까지 보고 고르세요. 전체 명부는 ∨ 버튼으로 펼칩니다.'
          )}
        </p>
      </div>

      <div className="flex-none flex items-center justify-between gap-2 px-4 py-3 border-t border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-800/40">
        <p className="text-xs text-surface-500">
          {selected.size > 0 ? `${selected.size}명 선택됨` : '추가할 이용자를 선택하세요'}
        </p>
        <div className="flex gap-2">
          <button
            onClick={onClose}
            className="px-3 py-1.5 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-sm font-medium rounded text-surface-900 dark:text-surface-100"
          >
            취소
          </button>
          <button
            onClick={handleAdd}
            disabled={selected.size === 0 || saving}
            className="px-3 py-1.5 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-medium rounded whitespace-nowrap"
          >
            {selected.size > 0 ? `${selected.size}명 추가` : '추가'}
          </button>
        </div>
      </div>
    </div>
  );
}

// 우측 패널 — 선택한 등록 이용자 상세
export function EnrollmentDetailPanel({
  enrollment,
  onClose,
  onRemove,
}: {
  enrollment: Enrollment;
  onClose: () => void;
  onRemove: (e: Enrollment) => void | Promise<void>;
}) {
  const { client, registeredBy } = enrollment;
  const gender = client.profile?.gender
    ? GENDER_LABEL[client.profile.gender as keyof typeof GENDER_LABEL]
    : '-';
  const age = client.profile?.birthDate ? `${computeAge(client.profile.birthDate)}세` : '-';
  const initial = client.name?.slice(0, 1) ?? '?';

  return (
    <div className="border border-surface-200 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-900 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-surface-200 dark:border-surface-700">
        <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">이용자 정보</p>
        <button
          onClick={onClose}
          className="text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 text-xl leading-none"
          title="닫기"
        >
          ×
        </button>
      </div>

      <div className="p-4 space-y-5 max-h-[calc(100vh_-_180px)] overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
        <div className="flex flex-col items-center text-center">
          <div className="w-20 h-20 rounded-full bg-surface-200 dark:bg-surface-700 flex items-center justify-center text-2xl font-medium text-surface-700 dark:text-surface-200">
            {initial}
          </div>
          <p className="text-base font-semibold text-surface-900 dark:text-surface-100 mt-2">
            {client.name}
          </p>
          <p className="font-mono text-xs text-surface-500 mt-0.5">{client.clientNumber}</p>
        </div>

        <div>
          <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-2">기본 정보</p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs text-surface-500 mb-0.5">성별</p>
              <p className="text-sm text-surface-900 dark:text-surface-100">{gender}</p>
            </div>
            <div>
              <p className="text-xs text-surface-500 mb-0.5">나이</p>
              <p className="text-sm text-surface-900 dark:text-surface-100">{age}</p>
            </div>
          </div>
        </div>

        <div>
          <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-2">등록 정보</p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs text-surface-500 mb-0.5">등록자</p>
              <p className="text-sm text-surface-900 dark:text-surface-100">{registeredBy.name}</p>
            </div>
            <div>
              <p className="text-xs text-surface-500 mb-0.5">등록 시각</p>
              <p className="text-xs text-surface-500">
                {new Date(enrollment.createdAt).toLocaleString('ko-KR')}
              </p>
            </div>
          </div>
        </div>

        <button
          onClick={() => onRemove(enrollment)}
          className="w-full px-3 py-2 text-sm font-medium rounded border border-red-300 dark:border-red-800/60 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-900/20"
        >
          명단에서 제거
        </button>
      </div>
    </div>
  );
}

// ── 사업 담당 강사 ──────────────────────────────────────────────
// 카테고리의 instructorUserIds를 칩으로 표시. admin/teamLeader는 추가·제거 가능,
// 그 외 역할은 읽기 전용. 강사 추가 picker는 우측 sticky 패널(InstructorAddPanel)에서 처리.
export function AssignedInstructors({
  category,
  members,
  loading,
  saving,
  canEdit,
  onRemove,
}: {
  category: CategoryNode | null;
  members: OrgMember[];
  loading: boolean;
  saving: boolean;
  canEdit: boolean;
  onRemove: (memberId: string) => Promise<void> | void;
}) {
  const memberById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const assigned = useMemo(
    () => (category?.instructorUserIds ?? []).map((id) => memberById.get(id)).filter((m): m is OrgMember => !!m),
    [category, memberById],
  );

  if (loading) {
    return <div className="text-xs text-surface-500">강사 불러오는 중...</div>;
  }

  return (
    <div className="rounded-lg border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-800/40 p-3">
      <div className="flex items-center gap-2 mb-2">
        <h3 className="text-xs font-semibold text-surface-700 dark:text-surface-300">강사</h3>
      </div>

      {assigned.length === 0 ? (
        <p className="text-xs text-surface-500">지정된 강사가 없습니다.</p>
      ) : (
        <ul className="flex flex-wrap gap-1.5">
          {assigned.map((m) => (
            <li
              key={m.id}
              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-full bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300 text-xs"
            >
              <span className="font-medium">{m.name}</span>
              {canEdit && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => onRemove(m.id)}
                  className="ml-0.5 text-primary-500 hover:text-red-500 disabled:opacity-50"
                  aria-label={`${m.name} 제거`}
                >
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// 우측 패널 — 강사 추가
// instructor 역할의 기관 멤버 중 아직 지정되지 않은 사용자를 검색·선택해 즉시 등록.
export function InstructorAddPanel({
  category,
  members,
  saving,
  onAdd,
  onClose,
}: {
  category: CategoryNode | null;
  members: OrgMember[];
  saving: boolean;
  onAdd: (memberId: string) => Promise<void> | void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState('');

  const candidates = useMemo(() => {
    const assignedSet = new Set(category?.instructorUserIds ?? []);
    return members
      .filter((m) => !assignedSet.has(m.id))
      .filter((m) => m.role === 'instructor')
      .filter((m) => matchesSearch(search, m.name));
  }, [members, category, search]);

  return (
    <div className="border border-surface-200 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-900 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-surface-200 dark:border-surface-700">
        <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">강사 추가</p>
        <button
          onClick={onClose}
          className="text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 text-xl leading-none"
          title="닫기"
        >
          ×
        </button>
      </div>

      <div className="p-4 space-y-3 max-h-[calc(100vh_-_180px)] overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="이름으로 검색..."
          autoFocus
          className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        />
        <div className="border border-surface-200 dark:border-surface-700 rounded max-h-[420px] overflow-y-auto">
          {candidates.length === 0 ? (
            <p className="p-3 text-xs text-surface-500">
              등록 가능한 강사가 없습니다. (강사 역할 사용자만 후보로 표시됨)
            </p>
          ) : (
            <ul className="divide-y divide-surface-100 dark:divide-surface-700">
              {candidates.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={async () => {
                      await onAdd(m.id);
                      setSearch('');
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-left hover:bg-surface-50 dark:hover:bg-surface-800 disabled:opacity-50"
                  >
                    <span className="text-sm text-surface-900 dark:text-surface-100">{m.name}</span>
                    <span className="text-xs text-primary-600 dark:text-primary-400">+ 추가</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
