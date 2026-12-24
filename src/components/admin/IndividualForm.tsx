/**
 * IndividualForm — 개별 실적(INDIVIDUAL) 입력 폼
 * 다중 이용자 자동완성 + 회차 자동 조정 재시도 로직 포함
 */
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useConfirm } from '../../hooks/useConfirm';
import { createPerformanceRecord } from '../../lib/api/performance';
import type { ClientListItem } from '../../types/client';
import { useMyOrganization } from '../../hooks/useMyOrganization';
import { formatClientSearchHint, normalizeClientSearchFields } from '../../lib/clientSearchFields';
import { paidSelectValue } from '../../lib/paidDefault';
import { EditField } from './RecordEntryFormHelpers';
import { useClientSearch } from '../../hooks/useClientSearch';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';

// lockedClient가 주어지면 이용자 선택 UI 대신 readonly 표시. 통합 검색에서
// 이용자를 먼저 골랐을 때 사용한다.
export function IndividualForm({
  categoryId,
  categoryIsPaid,
  date,
  session,
  onSaved,
  lockedClients,
}: {
  categoryId: string;
  /** 사업에 정해 둔 유료/무료 — 이 폼의 기본값이 된다. */
  categoryIsPaid?: boolean | null;
  date: string;
  session: number;
  onSaved: (shouldClose?: boolean) => void;
  lockedClients?: ClientListItem[];
}) {
  const { confirm } = useConfirm();
  // 검색 결과에 함께 보여줄 항목 — 마스터 데이터 > 검색 결과 표시 항목에서 정한다.
  const { organization } = useMyOrganization();
  const searchFields = normalizeClientSearchFields(organization?.clientSearchFields);
  const [keepOpen, setKeepOpen] = useState(false);
  // 사업 관리에서 정한 유료/무료로 시작한다. 정해 두지 않은 사업이면 지금처럼 비워 둔다.
  const [isPaid, setIsPaid] = useState(() => paidSelectValue(categoryIsPaid));
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState(''); // 모달 내 직관적 에러 표시용 상태 추가

  // 다중 이용자 선택 상태 배열 (prefill된 lockedClients 목록이 있다면 초기값으로 사용)
  const [selectedClients, setSelectedClients] = useState<ClientListItem[]>(
    lockedClients ?? []
  );

  // 메뉴를 눌러 나가기 전에 한 번 묻는다. 먼저 골라 둔 이용자(lockedClients)는
  // 세지 않는다 — 폼이 열린 것만으로 경고가 뜨면 헛경고가 된다.
  useUnsavedGuard(
    note.trim() !== '' || selectedClients.length > (lockedClients?.length ?? 0),
    '실적 입력',
  );

  // 자동완성(Autocomplete)을 위한 로컬 상태
  const [searchQuery, setSearchQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState(-1);

  // 디바운스·취소·상한은 useClientSearch가 맡는다. 여기 남는 것은 자동완성
  // 창의 열림·키보드 포커스처럼 이 화면에만 있는 상태다.
  const { results: searchResults, searching } = useClientSearch(searchQuery, {
    onError: () => toast.error('이용자 검색에 실패했습니다.'),
  });

  // 검색어가 바뀌면 이전 에러를 지우고, 비면 자동완성 창을 닫는다.
  useEffect(() => {
    setErrorMsg('');
    if (!searchQuery.trim()) setIsOpen(false);
  }, [searchQuery]);

  // 결과가 도착하면 창을 열고 포커스를 초기화한다.
  useEffect(() => {
    if (searchResults.length > 0) {
      setIsOpen(true);
      setFocusedIndex(-1);
    }
  }, [searchResults]);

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

  /**
   * 같은 이용자를 한 번 더 고르는 것을 막지 않는다.
   *
   * 2026-09-06 현장 제보: 하루에 수업을 2번 한 아동을 한 번 더 넣으려 하면
   * `[추가됨]`으로 비활성화돼 선택이 안 됐다. 실제로 두 번 참여했다면 두 건이 맞다.
   *
   * 다만 **같은 날짜·같은 회차에 같은 사람을 두 번 넣을 수는 없다**(서버가 막는다).
   * 그래서 두 번째부터는 회차를 하나씩 올려서 등록한다 — 하루 두 번 수업을 회차로
   * 구분하는 기존 모델 그대로다. 몇 회차로 들어가는지는 칩에 적어 눈에 보이게 한다.
   */
  const handleSelect = (client: ClientListItem) => {
    setSelectedClients((prev) => [...prev, client]);
    setSearchQuery('');
    setIsOpen(false);
    setErrorMsg(''); // 이용자 선택 시 에러 초기화
  };

  /** 같은 사람이 여러 번 들어갈 수 있으므로 id 가 아니라 자리(index)로 뺀다. */
  const handleRemoveClient = (index: number) => {
    setSelectedClients((prev) => prev.filter((_, i) => i !== index));
    setErrorMsg(''); // 선택 해제 시 에러 초기화
  };

  /**
   * 선택 목록에 회차를 매긴다. 같은 사람이 n번째로 나오면 session + (n-1) 회차다.
   * 화면(칩)과 등록이 같은 계산을 써야 "보이는 회차"와 "저장된 회차"가 어긋나지 않는다.
   */
  function withSessions(list: ClientListItem[]): { client: ClientListItem; session: number }[] {
    const seen = new Map<string, number>();
    return list.map((client) => {
      const nth = seen.get(client.id) ?? 0;
      seen.set(client.id, nth + 1);
      return { client, session: session + nth };
    });
  }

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
        // 이미 고른 사람도 다시 고를 수 있다 — 두 번째부터 회차가 올라간다.
        if (selected) handleSelect(selected);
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

    // 각 이용자에 대해 실적 생성 API 병렬 비동기 호출.
    // 같은 사람을 두 번 고른 경우 두 번째부터 회차가 하나씩 올라간다(withSessions).
    const promises = withSessions(selectedClients).map(({ client, session: entrySession }) =>
      createPerformanceRecord({
        recordType: 'INDIVIDUAL',
        categoryId,
        date,
        session: entrySession,
        clientId: client.id,
        isPaid: isPaid === 'null' ? null : isPaid === 'true',
        note: note || null,
      })
      .then(() => ({ success: true, client, session: entrySession, reason: '' }))
      .catch((err: unknown) => ({
        success: false,
        client,
        session: entrySession,
        reason: err instanceof Error ? err.message : '등록에 실패했습니다.',
      }))
    );

    try {
      const results = await Promise.all(promises);
      let succeeded = results.filter((r) => r.success);
      let failed = results.filter((r) => !r.success) as Array<{ success: boolean; client: ClientListItem; session: number; reason: string }>;

      // 중복 등록 실패(409 / P2002) 대상 필터링
      const duplicates = failed.filter(
        (f) => f.reason.includes('이미 등록') || f.reason.includes('중복')
      );

      // 만약 중복 실패 건이 있다면 물어보고 자동으로 회차를 N+1로 올려 2차 재시도 수행
      if (duplicates.length > 0) {
        // 건마다 시도했던 회차가 다를 수 있다(같은 사람을 두 번 고른 경우).
        // 그래서 하나로 묶지 않고 "그 건의 회차 + 1"로 각각 올린다.
        const confirmMsg =
          duplicates.length === 1
            ? `"${duplicates[0].client.name}" 님은 이 날짜에 이미 ${duplicates[0].session}회차 실적이 등록되어 있습니다.\n\n다음 회차(${duplicates[0].session + 1}회차)로 자동으로 변경하여 등록하시겠습니까?`
            : `"${duplicates.map((d) => d.client.name).join(', ')}" 등 ${duplicates.length}명은 이 날짜에 이미 등록된 회차가 있습니다.\n\n각각 다음 회차로 자동 변경하여 함께 등록하시겠습니까?`;

        const ok = await confirm({
          title: '회차 자동 조정 등록',
          message: confirmMsg,
        });

        if (ok) {
          // 중복 실패한 대상들에 대해 2차 재시도 (session + 1 회차 적용)
          const retryPromises = duplicates.map((dupItem) => {
            const retrySession = dupItem.session + 1; // 그 건이 시도했던 회차에서 하나 올린다
            return createPerformanceRecord({
              recordType: 'INDIVIDUAL',
              categoryId,
              date,
              session: retrySession,
              clientId: dupItem.client.id,
              isPaid: isPaid === 'null' ? null : isPaid === 'true',
              note: note || null,
            })
            .then(() => ({ success: true, client: dupItem.client, session: retrySession, reason: '' }))
            .catch((err: unknown) => ({
              success: false,
              client: dupItem.client,
              session: retrySession,
              reason: err instanceof Error ? err.message : '등록에 실패했습니다.',
            }));
          });

          const retryResults = await Promise.all(retryPromises);

          // 2차 재시도의 성공건과 실패건
          const retrySucceeded = retryResults.filter((r) => r.success);
          const retryFailed = retryResults.filter((r) => !r.success) as Array<{ success: boolean; client: ClientListItem; session: number; reason: string }>;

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
              {/* 같은 사람이 여러 번 들어갈 수 있으므로 key·삭제 모두 자리(index) 기준이다. */}
              {withSessions(selectedClients).map(({ client: c, session: entrySession }, i) => (
                <span key={`${c.id}#${i}`} className="client-chip animate-slide-in">
                  <span>{c.name}</span>
                  <span className="text-[10px] text-surface-500 font-mono">({c.clientNumber})</span>
                  {entrySession !== session && (
                    // 두 번째부터는 회차가 올라간다 — 저장되는 값을 눈에 보이게 적는다.
                    <span className="ml-1 text-[10px] font-semibold text-primary-600 dark:text-primary-400">
                      {entrySession}회차
                    </span>
                  )}
                  <span
                    onClick={() => handleRemoveClient(i)}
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
              className="w-full pl-8 pr-3 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500 focus:ring-1 focus:ring-primary-500"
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
                  // 이미 고른 사람도 다시 고를 수 있다. 몇 회차로 들어가는지 미리 적어
                  // 준다 — 예전에는 그냥 비활성화돼서 왜 안 되는지 알 길이 없었다.
                  const addedCount = selectedClients.filter((sc) => sc.id === c.id).length;
                  return (
                    <div
                      key={c.id}
                      onClick={() => handleSelect(c)}
                      onMouseEnter={() => setFocusedIndex(index)}
                      className={`autocomplete-item text-xs text-surface-900 dark:text-surface-100 ${
                        index === focusedIndex ? 'autocomplete-item-active' : ''
                      }`}
                    >
                      <div className="flex-1 text-left">
                        <span className="font-semibold">{c.name}</span>
                        <span className="ml-1.5 text-[10px] text-surface-500 font-mono">({c.clientNumber})</span>
                        {addedCount > 0 && (
                          <span className="ml-2 text-[10px] text-primary-600 dark:text-primary-400 font-medium">
                            추가됨 · 누르면 {session + addedCount}회차
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-surface-500 truncate max-w-[45%] text-right">
                        {formatClientSearchHint(c, searchFields)}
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
      <EditField label="활동" colSpan>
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
