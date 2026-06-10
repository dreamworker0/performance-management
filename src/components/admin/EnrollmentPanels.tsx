import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { addEnrollments } from '../../lib/api/performance';
import type { OrgMember } from '../../lib/api/users';
import type { CategoryNode } from '../../types/category';
import type { ClientListItem } from '../../types/client';
import { GENDER_LABEL, computeAge } from '../../types/client';
import type { Enrollment } from '../../types/performance';

// 우측 패널 — 이용자 추가
export function EnrollmentAddPanel({
  categoryId,
  allClients,
  enrollments,
  onClose,
  onSaved,
}: {
  categoryId: string;
  allClients: ClientListItem[];
  enrollments: Enrollment[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  const enrolledIds = useMemo(() => new Set(enrollments.map((e) => e.clientId)), [enrollments]);
  const available = useMemo(() => {
    const s = search.toLowerCase();
    return allClients.filter(
      (c) =>
        !enrolledIds.has(c.id) &&
        (!s || c.name.toLowerCase().includes(s) || c.clientNumber.toLowerCase().includes(s)),
    );
  }, [allClients, enrolledIds, search]);

  // Enter 입력 시 검색된 첫 후보를 자동 선택하고 검색어 리셋 — 연속 추가 편의.
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const first = available.find((c) => !selectedIds.has(c.id));
      if (first) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.add(first.id);
          return next;
        });
        setSearch('');
      }
    }
  };

  async function handleAdd() {
    if (selectedIds.size === 0) { toast.error('추가할 이용자를 선택해주세요.'); return; }
    setSaving(true);
    try {
      const result = await addEnrollments({ categoryId, clientIds: Array.from(selectedIds) });
      toast.success(`${result.added}명 추가`);
      setSelectedIds(new Set());
      await onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '추가에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="border border-surface-200 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-900 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-surface-200 dark:border-surface-700">
        <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">이용자 추가</p>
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
          onKeyDown={handleKeyDown}
          placeholder="이름 또는 번호 검색 후 Enter로 연속 선택..."
          autoFocus
          className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        />
        <div className="border border-surface-200 dark:border-surface-700 rounded max-h-[420px] overflow-y-auto">
          {available.length === 0 ? (
            <p className="p-3 text-sm text-surface-500">추가 가능한 이용자가 없습니다.</p>
          ) : (
            available.map((c) => {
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
                    checked={selectedIds.has(c.id)}
                    onChange={(e) => {
                      setSelectedIds((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(c.id);
                        else next.delete(c.id);
                        return next;
                      });
                    }}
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
            })
          )}
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button
            onClick={onClose}
            className="px-3 py-1.5 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-sm font-medium rounded text-surface-900 dark:text-surface-100"
          >
            취소
          </button>
          <button
            onClick={handleAdd}
            disabled={selectedIds.size === 0 || saving}
            className="px-3 py-1.5 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-medium rounded"
          >
            {selectedIds.size > 0 ? `${selectedIds.size}명 추가` : '추가'}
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
