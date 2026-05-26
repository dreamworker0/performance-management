/**
 * RecordEntryForms — RecordEntryPage에서 사용하는 실적 유형별 폼 컴포넌트 모음
 * Section, EditField 헬퍼와 5개 폼(IndividualForm, AttendanceForm, AggregateForm, PartnerForm, StaffForm) 포함
 */
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useConfirm } from '../../hooks/useConfirm';
import { getClients } from '../../lib/api/clients';
import { getPartners } from '../../lib/api/partners';
import { getUsers } from '../../lib/api/users';
import {
  createPerformanceRecord,
  createBulkRecords,
  getEnrollments,
} from '../../lib/api/performance';
import type { ClientListItem } from '../../types/client';
import { GENDER_LABEL, computeAge } from '../../types/client';
import type { Partner } from '../../types/partner';
import type { Enrollment } from '../../types/performance';

// ─── 헬퍼 컴포넌트 ─────────────────────────────────────────────

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-2">
        {title}
      </p>
      {children}
    </div>
  );
}

export function EditField({
  label,
  children,
  colSpan,
}: {
  label: string;
  children: React.ReactNode;
  colSpan?: boolean;
}) {
  return (
    <div className={colSpan ? 'col-span-2' : ''}>
      <p className="text-xs text-surface-500 mb-1">{label}</p>
      {children}
    </div>
  );
}

// ── INDIVIDUAL ───────────────────────────────────────────────────
// lockedClient가 주어지면 이용자 선택 UI 대신 readonly 표시. 통합 검색에서
// 이용자를 먼저 골랐을 때 사용한다.
export function IndividualForm({
  categoryId,
  date,
  session,
  onSaved,
  lockedClients,
}: {
  categoryId: string;
  date: string;
  session: number;
  onSaved: (shouldClose?: boolean) => void;
  lockedClients?: ClientListItem[];
}) {
  const { confirm } = useConfirm();
  const [keepOpen, setKeepOpen] = useState(false);
  const [isPaid, setIsPaid] = useState<'null' | 'true' | 'false'>('null');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState(''); // 모달 내 직관적 에러 표시용 상태 추가

  // 다중 이용자 선택 상태 배열 (prefill된 lockedClients 목록이 있다면 초기값으로 사용)
  const [selectedClients, setSelectedClients] = useState<ClientListItem[]>(
    lockedClients ?? []
  );

  // 자동완성(Autocomplete)을 위한 로컬 상태
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<ClientListItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState(-1);

  // 디바운스 이름 검색 처리 (200ms)
  useEffect(() => {
    setErrorMsg(''); // 검색어 변경 시 기존 에러 초기화
    if (!searchQuery.trim()) {
      setSearchResults([]);
      setIsOpen(false);
      return;
    }

    setSearching(true);
    const timer = setTimeout(() => {
      getClients({ search: searchQuery, status: 'active' })
        .then((data) => {
          setSearchResults(data);
          setIsOpen(true);
          setFocusedIndex(-1);
        })
        .catch(() => toast.error('이용자 검색에 실패했습니다.'))
        .finally(() => setSearching(false));
    }, 200);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  // 자동완성 컨테이너 외부 클릭 시 창 닫기
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('.autocomplete-container')) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleSelect = (client: ClientListItem) => {
    if (!selectedClients.some((sc) => sc.id === client.id)) {
      setSelectedClients((prev) => [...prev, client]);
    }
    setSearchQuery('');
    setIsOpen(false);
    setErrorMsg(''); // 이용자 선택 시 에러 초기화
  };

  const handleRemoveClient = (id: string) => {
    setSelectedClients((prev) => prev.filter((c) => c.id !== id));
    setErrorMsg(''); // 선택 해제 시 에러 초기화
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen || searchResults.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setFocusedIndex((prev) => (prev + 1) % searchResults.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setFocusedIndex((prev) => (prev - 1 + searchResults.length) % searchResults.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (focusedIndex >= 0 && focusedIndex < searchResults.length) {
        const selected = searchResults[focusedIndex];
        if (selected) {
          const isAlreadySelected = selectedClients.some((sc) => sc.id === selected.id);
          if (!isAlreadySelected) handleSelect(selected);
        }
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  async function submit() {
    if (selectedClients.length === 0) {
      setErrorMsg('이용자를 한 명 이상 선택해주세요.');
      toast.error('이용자를 한 명 이상 선택해주세요.');
      return;
    }
    setSaving(true);
    setErrorMsg(''); // 등록 시도 시 에러 초기화
    
    // 각 이용자에 대해 실적 생성 API 병렬 비동기 호출
    const promises = selectedClients.map((client) =>
      createPerformanceRecord({
        recordType: 'INDIVIDUAL',
        categoryId,
        date,
        session,
        clientId: client.id,
        isPaid: isPaid === 'null' ? null : isPaid === 'true',
        note: note || null,
      })
      .then(() => ({ success: true, client, reason: '' }))
      .catch((err: unknown) => ({
        success: false,
        client,
        reason: err instanceof Error ? err.message : '등록에 실패했습니다.',
      }))
    );

    try {
      const results = await Promise.all(promises);
      let succeeded = results.filter((r) => r.success);
      let failed = results.filter((r) => !r.success) as Array<{ success: boolean; client: ClientListItem; reason: string }>;

      // 중복 등록 실패(409 / P2002) 대상 필터링
      const duplicates = failed.filter(
        (f) => f.reason.includes('이미 등록') || f.reason.includes('중복')
      );

      // 만약 중복 실패 건이 있다면 물어보고 자동으로 회차를 N+1로 올려 2차 재시도 수행
      if (duplicates.length > 0) {
        const nextSession = session + 1;
        const confirmMsg =
          duplicates.length === 1
            ? `"${duplicates[0].client.name}" 님은 이 날짜에 이미 ${session}회차 실적이 등록되어 있습니다.\n\n다음 회차(${nextSession}회차)로 자동으로 변경하여 등록하시겠습니까?`
            : `"${duplicates.map((d) => d.client.name).join(', ')}" 등 ${duplicates.length}명은 이 날짜에 이미 ${session}회차 실적이 등록되어 있습니다.\n\n다음 회차(${nextSession}회차)로 자동으로 변경하여 함께 등록하시겠습니까?`;

        const ok = await confirm({
          title: '회차 자동 조정 등록',
          message: confirmMsg,
        });

        if (ok) {
          // 중복 실패한 대상들에 대해 2차 재시도 (session + 1 회차 적용)
          const retryPromises = duplicates.map((dupItem) =>
            createPerformanceRecord({
              recordType: 'INDIVIDUAL',
              categoryId,
              date,
              session: nextSession, // 회차 증가
              clientId: dupItem.client.id,
              isPaid: isPaid === 'null' ? null : isPaid === 'true',
              note: note || null,
            })
            .then(() => ({ success: true, client: dupItem.client, reason: '' }))
            .catch((err: unknown) => ({
              success: false,
              client: dupItem.client,
              reason: err instanceof Error ? err.message : '등록에 실패했습니다.',
            }))
          );

          const retryResults = await Promise.all(retryPromises);
          
          // 2차 재시도의 성공건과 실패건
          const retrySucceeded = retryResults.filter((r) => r.success);
          const retryFailed = retryResults.filter((r) => !r.success) as Array<{ success: boolean; client: ClientListItem; reason: string }>;

          // 전체 성공 건에 병합
          succeeded = [...succeeded, ...retrySucceeded];
          
          // 1차 실패 중 중복이 아니었던 일반 실패와 2차 재시도 실패를 조합하여 최종 실패로 교체
          const nonDupFailed = failed.filter(
            (f) => !f.reason.includes('이미 등록') && !f.reason.includes('중복')
          );
          failed = [...nonDupFailed, ...retryFailed];
        }
      }

      if (succeeded.length > 0) {
        toast.success(`${succeeded.length}명의 실적이 정상 등록되었습니다.`);
      }

      if (failed.length === 0) {
        // 전원 등록 성공 시 폼 초기화
        if (!lockedClients) {
          setSelectedClients([]);
        }
        setNote('');
        onSaved(!keepOpen);
      } else {
        // 일부 또는 전체 등록 실패 시 (재시도 거부 혹은 2차 실패 포함)
        // 실패한 사람들만 선택된 칩 목록에 그대로 남겨두어 재시도 편리성 제공
        if (!lockedClients) {
          setSelectedClients(failed.map((f) => f.client));
        }

        // 버튼 바로 위에 인라인 리포트로 구체적 에러 사유 상세 노출 (줄바꿈 대응)
        const errorLines = failed.map((f) => `● ${f.client.name}: ${f.reason}`).join('\n');
        setErrorMsg(`등록 실패 (${failed.length}건):\n${errorLines}`);
        toast.error(`${failed.length}명의 실적 등록에 실패했습니다.`);
        onSaved(false); // 리프레시만 수행하고 모달 유지
      }
    } catch {
      setErrorMsg('일괄 등록 중 예기치 못한 기술적 에러가 발생했습니다.');
      toast.error('등록에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid grid-cols-2 gap-3">
      <EditField label="이용자 검색 및 다중 선택" colSpan>
        <div className="autocomplete-container">
          {/* 선택된 이용자 칩 리스트 */}
          {selectedClients.length > 0 && (
            <div className="client-chip-list select-none">
              {selectedClients.map((c) => (
                <span key={c.id} className="client-chip animate-slide-in">
                  <span>{c.name}</span>
                  <span className="text-[10px] text-surface-500 font-mono">({c.clientNumber})</span>
                  <span
                    onClick={() => handleRemoveClient(c.id)}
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
          )}

          <div className="relative">
            <input
              type="text"
              placeholder="이름 또는 이용자번호 검색 및 연속 추가..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={() => setIsOpen(true)}
              onKeyDown={handleKeyDown}
              className="w-full pl-8 pr-3 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-none focus:border-primary-500 focus:ring-1 focus:ring-primary-500"
            />
            <div className="absolute left-2.5 top-1/2 -translate-y-1/2 text-surface-400">
              {searching ? (
                <div className="w-3.5 h-3.5 rounded-full border border-surface-300 border-t-primary-500 animate-spin" />
              ) : (
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
              )}
            </div>
          </div>

          {isOpen && searchQuery.trim() !== '' && (
            <div className="autocomplete-dropdown shadow-lg">
              {searchResults.length === 0 && !searching ? (
                <div className="px-4 py-3 text-xs text-center text-surface-500">
                  검색 결과가 없습니다.
                  </div>
              ) : (
                searchResults.map((c, index) => {
                  const isAlreadySelected = selectedClients.some((sc) => sc.id === c.id);
                  return (
                    <div
                      key={c.id}
                      onClick={() => !isAlreadySelected && handleSelect(c)}
                      onMouseEnter={() => setFocusedIndex(index)}
                      className={`autocomplete-item text-xs text-surface-900 dark:text-surface-100 ${
                        index === focusedIndex ? 'autocomplete-item-active' : ''
                      } ${isAlreadySelected ? 'opacity-40 cursor-not-allowed' : ''}`}
                    >
                      <div className="flex-1 text-left">
                        <span className="font-semibold">{c.name}</span>
                        <span className="ml-1.5 text-[10px] text-surface-500 font-mono">({c.clientNumber})</span>
                        {isAlreadySelected && (
                          <span className="ml-2 text-[10px] text-primary-600 dark:text-primary-400 font-medium">[추가됨]</span>
                        )}
                      </div>
                      <span className="text-[10px] text-surface-500">
                        {c.profile?.gender ? `${GENDER_LABEL[c.profile.gender]}` : ''}
                        {c.profile?.birthDate ? ` · 만 ${computeAge(c.profile.birthDate)}세` : ''}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </EditField>
      <EditField label="유료/무료">
        <select
          value={isPaid}
          onChange={(e) => {
            setIsPaid(e.target.value as 'null' | 'true' | 'false');
            setErrorMsg('');
          }}
          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        >
          <option value="null">무관</option>
          <option value="false">무료</option>
          <option value="true">유료</option>
        </select>
      </EditField>
      <EditField label="메모" colSpan>
        <textarea
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            setErrorMsg('');
          }}
          maxLength={500}
          rows={2}
          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        />
      </EditField>
      {errorMsg && (
        <div 
          className="col-span-2 text-xs font-semibold text-red-500 dark:text-red-400 bg-red-50 dark:bg-red-950/20 px-3 py-2.5 rounded-lg border border-red-200 dark:border-red-900/30 flex items-start gap-1.5 animate-slide-in"
          style={{ whiteSpace: 'pre-wrap' }}
        >
          <span>⚠️</span>
          <span>{errorMsg}</span>
        </div>
      )}
      <div className="col-span-2 flex items-center gap-2 pt-1 pb-1">
        <label className="flex items-center gap-1.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={keepOpen}
            onChange={(e) => setKeepOpen(e.target.checked)}
            className="rounded border-surface-300 dark:border-surface-600 text-primary-600 focus:ring-primary-500 w-3.5 h-3.5"
          />
          <span className="text-xs text-surface-600 dark:text-surface-400">계속해서 실적 입력</span>
        </label>
      </div>
      <div className="col-span-2">
        <button
          onClick={submit}
          disabled={saving}
          className="w-full px-3 py-2 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white"
        >
          {saving 
            ? '등록 중...' 
            : selectedClients.length > 1 
              ? `${selectedClients.length}명 일괄 등록` 
              : '등록'}
        </button>
      </div>
    </div>
  );
}

// ── ATTENDANCE ───────────────────────────────────────────────────
export function AttendanceForm({
  categoryId,
  date,
  session,
  onSaved,
}: {
  categoryId: string;
  date: string;
  session: number;
  onSaved: (shouldClose?: boolean) => void;
}) {
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [loading, setLoading] = useState(true);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [keepOpen, setKeepOpen] = useState(false);

  useEffect(() => {
    setLoading(true);
    setChecked(new Set());
    getEnrollments(categoryId)
      .then(setEnrollments)
      .catch(() => toast.error('명단을 불러오지 못했습니다.'))
      .finally(() => setLoading(false));
  }, [categoryId]);

  function toggle(id: string) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function submit() {
    if (checked.size === 0) {
      toast.error('체크된 이용자가 없습니다.');
      return;
    }
    setSaving(true);
    try {
      const result = await createBulkRecords({
        recordType: 'ATTENDANCE',
        categoryId,
        date,
        session,
        entries: Array.from(checked).map((clientId) => ({
          clientId,
          isPaid: enrollments.find((e) => e.clientId === clientId)?.defaultIsPaid ?? null,
        })),
      });
      toast.success(`${result.added}건 등록 (중복 ${result.requested - result.added}건 제외)`);
      setChecked(new Set());
      onSaved(!keepOpen);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '등록에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="text-sm text-surface-500">불러오는 중...</p>;
  if (enrollments.length === 0) {
    return (
      <div className="text-center py-6">
        <p className="text-sm text-surface-600 dark:text-surface-400 mb-2">
          이 사업에 등록된 명단이 없습니다.
        </p>
        <a
          href={`/admin/enrollments?categoryId=${categoryId}`}
          className="text-sm text-primary-600 underline"
        >
          명단 관리에서 이용자를 먼저 등록하세요 →
        </a>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs text-surface-600 dark:text-surface-400">
          명단 {enrollments.length}명 · 체크 {checked.size}명
        </p>
        <div className="flex gap-1">
          <button
            onClick={() => setChecked(new Set(enrollments.map((e) => e.clientId)))}
            className="text-xs px-2 py-1 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 rounded border border-surface-300 dark:border-surface-600"
          >
            전체 선택
          </button>
          <button
            onClick={() => setChecked(new Set())}
            className="text-xs px-2 py-1 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 rounded border border-surface-300 dark:border-surface-600"
          >
            전체 해제
          </button>
        </div>
      </div>
      <div className="border border-surface-200 dark:border-surface-700 rounded max-h-72 overflow-y-auto">
        {enrollments.map((e) => (
          <label
            key={e.id}
            className="flex items-center gap-2 px-3 py-2 hover:bg-surface-50 dark:hover:bg-surface-800/50 cursor-pointer border-b border-surface-100 dark:border-surface-700 last:border-0"
          >
            <input
              type="checkbox"
              checked={checked.has(e.clientId)}
              onChange={() => toggle(e.clientId)}
            />
            <span className="text-sm text-surface-900 dark:text-surface-100 flex-1 truncate">
              {e.client.name}
            </span>
            <span className="text-xs text-surface-500 font-mono">{e.client.clientNumber}</span>
            {e.defaultIsPaid !== null && (
              <span
                className={`text-xs px-1.5 py-0.5 rounded ${
                  e.defaultIsPaid
                    ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
                    : 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300'
                }`}
              >
                {e.defaultIsPaid ? '유료' : '무료'}
              </span>
            )}
          </label>
        ))}
      </div>
      <div className="flex items-center gap-2 pt-1 pb-1">
        <label className="flex items-center gap-1.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={keepOpen}
            onChange={(e) => setKeepOpen(e.target.checked)}
            className="rounded border-surface-300 dark:border-surface-600 text-primary-600 focus:ring-primary-500 w-3.5 h-3.5"
          />
          <span className="text-xs text-surface-600 dark:text-surface-400">계속해서 실적 입력</span>
        </label>
      </div>
      <button
        onClick={submit}
        disabled={saving || checked.size === 0}
        className="w-full px-3 py-2 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white"
      >
        {saving ? '등록 중...' : `${checked.size}명 출석 일괄 등록`}
      </button>
    </div>
  );
}

// ── AGGREGATE ────────────────────────────────────────────────────
export function AggregateForm({
  categoryId,
  date,
  session,
  onSaved,
}: {
  categoryId: string;
  date: string;
  session: number;
  onSaved: (shouldClose?: boolean) => void;
}) {
  const [freeMale, setFreeMale] = useState(0);
  const [freeFemale, setFreeFemale] = useState(0);
  const [paidMale, setPaidMale] = useState(0);
  const [paidFemale, setPaidFemale] = useState(0);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [keepOpen, setKeepOpen] = useState(false);

  const total = freeMale + freeFemale + paidMale + paidFemale;

  async function submit() {
    setSaving(true);
    try {
      await createPerformanceRecord({
        recordType: 'AGGREGATE',
        categoryId,
        date,
        session,
        freeMaleCount: freeMale,
        freeFemaleCount: freeFemale,
        paidMaleCount: paidMale,
        paidFemaleCount: paidFemale,
        note: note || null,
      });
      toast.success(`등록되었습니다. (연인원 ${total}명)`);
      setFreeMale(0);
      setFreeFemale(0);
      setPaidMale(0);
      setPaidFemale(0);
      setNote('');
      onSaved(!keepOpen);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '등록에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-surface-500">
        캠페인·후원 등 개별 식별이 어려운 사업. 같은 (사업, 날짜)에 여러 행 입력 가능 — 행 수가 진행 회수입니다.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <EditField label="무료 남">
          <input
            type="number"
            min={0}
            value={freeMale}
            onChange={(e) => setFreeMale(Math.max(0, Number(e.target.value)))}
            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </EditField>
        <EditField label="무료 여">
          <input
            type="number"
            min={0}
            value={freeFemale}
            onChange={(e) => setFreeFemale(Math.max(0, Number(e.target.value)))}
            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </EditField>
        <EditField label="유료 남">
          <input
            type="number"
            min={0}
            value={paidMale}
            onChange={(e) => setPaidMale(Math.max(0, Number(e.target.value)))}
            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </EditField>
        <EditField label="유료 여">
          <input
            type="number"
            min={0}
            value={paidFemale}
            onChange={(e) => setPaidFemale(Math.max(0, Number(e.target.value)))}
            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </EditField>
        <EditField label="메모" colSpan>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            rows={2}
            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </EditField>
      </div>
      <div className="text-sm text-surface-700 dark:text-surface-300">
        합계: <strong>{total}명</strong>
      </div>
      <div className="flex items-center gap-2 pt-1 pb-1">
        <label className="flex items-center gap-1.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={keepOpen}
            onChange={(e) => setKeepOpen(e.target.checked)}
            className="rounded border-surface-300 dark:border-surface-600 text-primary-600 focus:ring-primary-500 w-3.5 h-3.5"
          />
          <span className="text-xs text-surface-600 dark:text-surface-400">계속해서 실적 입력</span>
        </label>
      </div>
      <button
        onClick={submit}
        disabled={saving}
        className="w-full px-3 py-2 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white"
      >
        {saving ? '등록 중...' : '등록'}
      </button>
    </div>
  );
}

// ── PARTNER ──────────────────────────────────────────────────────
export function PartnerForm({
  categoryId,
  date,
  session,
  onSaved,
}: {
  categoryId: string;
  date: string;
  session: number;
  onSaved: (shouldClose?: boolean) => void;
}) {
  const [partners, setPartners] = useState<Partner[]>([]);
  const [partnerId, setPartnerId] = useState('');
  const [headCount, setHeadCount] = useState(1);
  const [isPaid, setIsPaid] = useState<'null' | 'true' | 'false'>('null');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [keepOpen, setKeepOpen] = useState(false);

  useEffect(() => {
    getPartners({ isActive: true })
      .then(setPartners)
      .catch(() => toast.error('단체 목록을 불러오지 못했습니다.'));
  }, []);

  async function submit() {
    if (!partnerId) {
      toast.error('단체를 선택해주세요.');
      return;
    }
    if (headCount < 1) {
      toast.error('인원수는 1 이상이어야 합니다.');
      return;
    }
    setSaving(true);
    try {
      await createPerformanceRecord({
        recordType: 'PARTNER',
        categoryId,
        date,
        session,
        partnerId,
        headCount,
        isPaid: isPaid === 'null' ? null : isPaid === 'true',
        note: note || null,
      });
      toast.success(`등록되었습니다. (${headCount}명)`);
      setPartnerId('');
      setHeadCount(1);
      setNote('');
      onSaved(!keepOpen);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '등록에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid grid-cols-2 gap-3">
      <EditField label="단체" colSpan>
        <select
          value={partnerId}
          onChange={(e) => setPartnerId(e.target.value)}
          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        >
          <option value="">선택...</option>
          {partners.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.partnerType.name})
            </option>
          ))}
        </select>
      </EditField>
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
          <option value="null">무관</option>
          <option value="false">무료</option>
          <option value="true">유료</option>
        </select>
      </EditField>
      <EditField label="활동 내용" colSpan>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          rows={2}
          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        />
      </EditField>
      <div className="col-span-2 flex items-center gap-2 pt-1 pb-1">
        <label className="flex items-center gap-1.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={keepOpen}
            onChange={(e) => setKeepOpen(e.target.checked)}
            className="rounded border-surface-300 dark:border-surface-600 text-primary-600 focus:ring-primary-500 w-3.5 h-3.5"
          />
          <span className="text-xs text-surface-600 dark:text-surface-400">계속해서 실적 입력</span>
        </label>
      </div>
      <div className="col-span-2">
        <button
          onClick={submit}
          disabled={saving}
          className="w-full px-3 py-2 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white"
        >
          {saving ? '등록 중...' : '등록'}
        </button>
      </div>
    </div>
  );
}

// ── STAFF ────────────────────────────────────────────────────────
export function StaffForm({
  categoryId,
  date,
  session,
  onSaved,
}: {
  categoryId: string;
  date: string;
  session: number;
  onSaved: (shouldClose?: boolean) => void;
}) {
  const [users, setUsers] = useState<Array<{ id: string; name: string; email: string }>>([]);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [keepOpen, setKeepOpen] = useState(false);

  useEffect(() => {
    getUsers()
      .then((rows) => setUsers(rows.filter((u) => u.organizationId)))
      .catch(() => toast.error('직원 목록을 불러오지 못했습니다.'));
    setChecked(new Set());
  }, [categoryId]);

  function toggle(id: string) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function submit() {
    if (checked.size === 0) {
      toast.error('체크된 직원이 없습니다.');
      return;
    }
    setSaving(true);
    try {
      const result = await createBulkRecords({
        recordType: 'STAFF',
        categoryId,
        date,
        session,
        entries: Array.from(checked).map((participantUserId) => ({ participantUserId })),
      });
      toast.success(`${result.added}건 등록 (중복 ${result.requested - result.added}건 제외)`);
      setChecked(new Set());
      onSaved(!keepOpen);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '등록에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-surface-500">
        직원 대상 사업(isInternal=true leaf)에만 입력 가능. 이용자 사업과 격리됩니다.
      </p>
      <div className="flex items-center justify-between">
        <p className="text-xs text-surface-600 dark:text-surface-400">
          직원 {users.length}명 · 체크 {checked.size}명
        </p>
        <div className="flex gap-1">
          <button
            onClick={() => setChecked(new Set(users.map((u) => u.id)))}
            className="text-xs px-2 py-1 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 rounded border border-surface-300 dark:border-surface-600"
          >
            전체 선택
          </button>
          <button
            onClick={() => setChecked(new Set())}
            className="text-xs px-2 py-1 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 rounded border border-surface-300 dark:border-surface-600"
          >
            전체 해제
          </button>
        </div>
      </div>
      <div className="border border-surface-200 dark:border-surface-700 rounded max-h-72 overflow-y-auto">
        {users.map((u) => (
          <label
            key={u.id}
            className="flex items-center gap-2 px-3 py-2 hover:bg-surface-50 dark:hover:bg-surface-800/50 cursor-pointer border-b border-surface-100 dark:border-surface-700 last:border-0"
          >
            <input
              type="checkbox"
              checked={checked.has(u.id)}
              onChange={() => toggle(u.id)}
            />
            <span className="text-sm text-surface-900 dark:text-surface-100 flex-1 truncate">
              {u.name}
            </span>
            <span className="text-xs text-surface-500 truncate max-w-[140px]">{u.email}</span>
          </label>
        ))}
      </div>
      <div className="flex items-center gap-2 pt-1 pb-1">
        <label className="flex items-center gap-1.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={keepOpen}
            onChange={(e) => setKeepOpen(e.target.checked)}
            className="rounded border-surface-300 dark:border-surface-600 text-primary-600 focus:ring-primary-500 w-3.5 h-3.5"
          />
          <span className="text-xs text-surface-600 dark:text-surface-400">계속해서 실적 입력</span>
        </label>
      </div>
      <button
        onClick={submit}
        disabled={saving || checked.size === 0}
        className="w-full px-3 py-2 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white"
      >
        {saving ? '등록 중...' : `${checked.size}명 등록`}
      </button>
    </div>
  );
}
