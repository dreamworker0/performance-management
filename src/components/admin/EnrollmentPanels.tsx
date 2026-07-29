import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { getClients, type ListClientsParams } from '../../lib/api/clients';
import { addEnrollments } from '../../lib/api/performance';
import type { OrgMember } from '../../lib/api/users';
import type { CategoryNode } from '../../types/category';
import type { ClientListItem } from '../../types/client';
import { GENDER_LABEL, computeAge } from '../../types/client';
import type { Enrollment } from '../../types/performance';

// 후보 목록은 서버 페이지 단위로만 가져온다 — 기관 이용자가 수천 명이어도
// 응답 크기와 렌더 노드 수를 한 페이지 분량으로 일정하게 유지한다.
const CANDIDATE_PAGE_SIZE = 50;
// 가져온 페이지가 전부 기등록자라 표시할 후보가 없을 때 이어서 당겨올 페이지 수 상한.
const MAX_AUTO_PAGES = 5;

// 우측 패널 — 이용자 추가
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
  const [search, setSearch] = useState('');
  const [candidates, setCandidates] = useState<ClientListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loadedPage, setLoadedPage] = useState(1);
  const [loading, setLoading] = useState(true);
  // 검색어를 바꾸면 후보 목록이 통째로 교체되므로, 선택은 이용자 정보째로 따로 보관한다.
  // (선택한 사람이 현재 검색 결과에 없어도 칩으로 계속 보이게)
  const [selected, setSelected] = useState<Map<string, ClientListItem>>(new Map());
  const [saving, setSaving] = useState(false);
  // 늦게 도착한 이전 검색 응답이 최신 결과를 덮어쓰지 않도록 요청 순번을 든다.
  const reqIdRef = useRef(0);

  const enrolledIds = useMemo(() => new Set(enrollments.map((e) => e.clientId)), [enrollments]);
  const available = useMemo(
    () => candidates.filter((c) => !enrolledIds.has(c.id)),
    [candidates, enrolledIds],
  );

  const fetchPages = useCallback(
    async (term: string, startPage: number, base: ClientListItem[]) => {
      const reqId = ++reqIdRef.current;
      setLoading(true);
      try {
        let acc = base;
        let p = startPage;
        let serverTotal = 0;

        for (let i = 0; i < MAX_AUTO_PAGES; i++) {
          const params: ListClientsParams & { page: number; limit: number } = {
            status: 'active',
            page: p,
            limit: CANDIDATE_PAGE_SIZE,
          };
          if (term) params.search = term;

          const res = await getClients(params);
          if (reqId !== reqIdRef.current) return; // 뒤이은 검색이 시작됐으면 이 결과는 버린다
          serverTotal = res.total;
          acc = [...acc, ...res.clients];

          const hasVisible = acc.some((c) => !enrolledIds.has(c.id));
          const exhausted = res.clients.length === 0 || acc.length >= res.total;
          if (hasVisible || exhausted) break;
          p += 1;
        }

        setCandidates(acc);
        setTotal(serverTotal);
        setLoadedPage(p);
      } catch {
        if (reqId === reqIdRef.current) toast.error('이용자 목록을 불러오지 못했습니다.');
      } finally {
        if (reqId === reqIdRef.current) setLoading(false);
      }
    },
    [enrolledIds],
  );

  // 검색어 디바운스 — 입력이 멎으면 1페이지부터 다시 조회한다.
  useEffect(() => {
    const term = search.trim();
    const timer = setTimeout(() => { void fetchPages(term, 1, []); }, 200);
    return () => clearTimeout(timer);
  }, [search, fetchPages]);

  const hasMore = candidates.length < total;

  function toggleSelect(client: ClientListItem, checked: boolean) {
    setSelected((prev) => {
      const next = new Map(prev);
      if (checked) next.set(client.id, client);
      else next.delete(client.id);
      return next;
    });
  }

  // Enter 입력 시 검색된 첫 후보를 자동 선택하고 검색어 리셋 — 연속 추가 편의.
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const first = available.find((c) => !selected.has(c.id));
      if (first) {
        toggleSelect(first, true);
        setSearch('');
      }
    }
  };

  async function handleAdd() {
    if (selected.size === 0) { toast.error('추가할 이용자를 선택해주세요.'); return; }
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

  return (
    // 이용자가 수천 명이어도 하단 액션(추가·취소)이 항상 보이도록:
    // 헤더·검색창·액션은 고정하고, 후보 목록 영역만 스크롤한다.
    <div className="border border-surface-200 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-900 overflow-hidden flex flex-col max-h-[calc(100vh_-_180px)]">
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

      <div className="flex-none px-4 pt-4 pb-3 space-y-2">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="이름 또는 번호 검색 후 Enter로 연속 선택..."
          autoFocus
          className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        />
        <p className="text-xs text-surface-500">
          {loading
            ? '불러오는 중...'
            : total === 0
              ? search.trim() ? '검색 결과가 없습니다.' : '등록 가능한 이용자가 없습니다.'
              : `${total}명 중 ${available.length}명 표시 — 찾는 사람이 없으면 검색하세요`}
        </p>

        {/* 선택한 이용자 — 검색어를 바꿔 목록이 교체돼도 여기서 확인·해제 가능 */}
        {selected.size > 0 && (
          <ul className="flex flex-wrap gap-1.5 pt-0.5">
            {Array.from(selected.values()).map((c) => (
              <li
                key={c.id}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300 text-xs"
              >
                <span className="font-medium">{c.name}</span>
                <button
                  type="button"
                  onClick={() => toggleSelect(c, false)}
                  className="text-primary-500 hover:text-red-500"
                  aria-label={`${c.name} 선택 해제`}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex-auto min-h-0 mx-4 mb-4 border border-surface-200 dark:border-surface-700 rounded overflow-y-auto">
        {available.length === 0 ? (
          <p className="p-3 text-sm text-surface-500">
            {loading ? '불러오는 중...' : '추가 가능한 이용자가 없습니다.'}
          </p>
        ) : (
          <>
            {available.map((c) => {
              const extraInfo = [
                c.profile?.gender ? GENDER_LABEL[c.profile.gender] : null,
                c.profile?.birthDate ? `${computeAge(c.profile.birthDate)}세` : null,
              ]
                .filter(Boolean)
                .join(' · ');

              return (
                <label
                  key={c.id}
                  className="flex items-center gap-2 px-3 py-2 hover:bg-surface-50 dark:hover:bg-surface-800/50 cursor-pointer border-b border-surface-100 dark:border-surface-700 last:border-0"
                >
                  <input
                    type="checkbox"
                    checked={selected.has(c.id)}
                    onChange={(e) => toggleSelect(c, e.target.checked)}
                  />
                  <span className="text-sm text-surface-900 dark:text-surface-100 flex-1">
                    {c.name}
                    {extraInfo && (
                      <span className="text-xs text-surface-500 font-normal ml-1.5">
                        ({extraInfo})
                      </span>
                    )}
                  </span>
                  <span className="text-xs text-surface-500 font-mono">{c.clientNumber}</span>
                </label>
              );
            })}

            {hasMore && (
              <button
                type="button"
                onClick={() => void fetchPages(search.trim(), loadedPage + 1, candidates)}
                disabled={loading}
                className="w-full px-3 py-2 text-xs font-medium text-primary-600 dark:text-primary-400 hover:bg-surface-50 dark:hover:bg-surface-800/50 disabled:opacity-50"
              >
                {loading ? '불러오는 중...' : `더 보기 (남은 ${total - candidates.length}명)`}
              </button>
            )}
          </>
        )}
      </div>

      {/* 하단 액션 — 목록 길이와 무관하게 패널 바닥에 고정 */}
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
    const s = search.trim().toLowerCase();
    return members
      .filter((m) => !assignedSet.has(m.id))
      .filter((m) => m.role === 'instructor')
      .filter((m) => !s || m.name.toLowerCase().includes(s));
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
