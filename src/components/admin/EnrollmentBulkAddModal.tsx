/**
 * 명단 일괄 등록 — 이름 목록을 붙여넣어 출석부 명단에 한 번에 올린다.
 *
 * "+ 이용자 추가"는 한 명씩 검색해 체크하는 방식이다. 새 학기 명단처럼 수십 명을
 * 한 번에 올릴 때는 그 반복이 그대로 시간이 됐다 — 엑셀에 이미 있는 명단을
 * 그대로 붙여넣게 한다.
 *
 * 붙여넣은 줄을 이용자와 맞추는 규칙(실적 일괄 등록과 같은 순서):
 *   ① 이용자번호가 적혀 있으면 그것만으로 찾는다 — 가장 확실하다
 *   ② 없으면 이름으로 찾고, 동명이인이면 생년월일로 좁힌다
 *   ③ 그래도 여럿이면 오류로 남긴다. 누구인지 모르는 채 올리지 않는다
 */
import { useCallback, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import Modal from '../common/Modal';
import { getClientsRosterLite } from '../../lib/api/clients';
import { addEnrollments } from '../../lib/api/performance';
import { getApiErrorMessage } from '../../lib/api/errorMessage';
import { useAsyncData } from '../../hooks/useAsyncData';
import { useUnsavedGuard, confirmDiscardInput } from '../../hooks/useUnsavedGuard';
import { matchEnrollmentLines, STATUS_LABEL, type RosterMatchClient } from '../../hooks/utils/enrollmentBulkParse';
import { useMyOrganization } from '../../hooks/useMyOrganization';
import { formatClientSearchHint, normalizeClientSearchFields } from '../../lib/clientSearchFields';
import type { Enrollment } from '../../types/performance';

/** 서버 스키마 상한(enrollments 라우트 BulkCreateSchema)보다 낮게 잡아 여유를 둔다. */
const CHUNK_SIZE = 400;

export default function EnrollmentBulkAddModal({
  open,
  categoryId,
  categoryName,
  enrollments,
  onClose,
  onSaved,
}: {
  open: boolean;
  categoryId: string;
  categoryName?: string;
  enrollments: Enrollment[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);

  // 이름으로 맞추려면 명부가 있어야 한다. 활성 이용자를 한 번만 받아 로컬에서 맞춘다
  // (이름마다 검색 요청을 보내면 수십 건이 줄줄이 나간다).
  // 연락처 없는 전용 목록을 쓴다 — 공용 목록은 연락처를 복호화한다.
  const loadClients = useCallback(() => getClientsRosterLite({ status: 'active' }), []);
  const { data: roster, loading: clientsLoading, error } = useAsyncData(loadClients, {
    skip: !open,
    onError: (err) => toast.error(getApiErrorMessage(err, '이용자 목록을 불러오지 못했습니다.')),
  });

  // 맞춰진 사람이 맞는지 가늠하도록 기관의 "검색 결과 표시 항목"을 함께 보여준다.
  // 명단용 목록에는 연락처가 없어 그 항목은 비고, 보여줄 값이 없으면 생년월일로 대신한다.
  const { organization } = useMyOrganization();
  const searchFields = normalizeClientSearchFields(organization?.clientSearchFields);
  const hintOf = (c: RosterMatchClient) =>
    formatClientSearchHint(c, searchFields) || c.profile?.birthDate?.slice(0, 10) || '';

  const clients = roster?.clients;
  const enrolledIds = useMemo(() => new Set(enrollments.map((e) => e.clientId)), [enrollments]);
  const rows = useMemo(
    () => (clients ? matchEnrollmentLines(text, clients, enrolledIds) : []),
    [text, clients, enrolledIds],
  );

  // 동명이인 줄에서 고른 사람 — 줄 키 → 이용자 id.
  //
  // 예전에는 줄 번호로 기억하고 글을 고칠 때마다 통째로 비웠다. 그래서 동명이인을 고른 뒤
  // 다음 사람을 이어 적으면 고른 것이 풀렸다(2026-10-10 현장 제보). 이제는 **줄 내용**으로
  // 기억한다 — 손대지 않은 줄은 위아래에 줄이 늘어도 선택이 따라가고, 고친 줄은 키가 달라져
  // 선택이 저절로 떨어진다. 같은 내용이 여러 줄이면 몇 번째인지로 구별한다.
  const [picks, setPicks] = useState<Record<string, string>>({});
  const pickKeyOf = useMemo(() => {
    const keys = new Map<number, string>();
    const seenRaw = new Map<string, number>();
    for (const r of rows) {
      const n = seenRaw.get(r.raw) ?? 0;
      seenRaw.set(r.raw, n + 1);
      keys.set(r.lineNo, `${r.raw}#${n}`);
    }
    return keys;
  }, [rows]);
  // 지금 후보에 없는 사람은 고른 것으로 치지 않는다(줄은 같아도 명부가 바뀌었을 수 있다).
  const pickOf = useCallback((r: (typeof rows)[number]): string | undefined => {
    const id = picks[pickKeyOf.get(r.lineNo) ?? ''];
    return id && r.candidates?.some((c) => c.id === id) ? id : undefined;
  }, [picks, pickKeyOf]);

  const okRows = rows.filter((r) => r.status === 'ok');
  const enrolledRows = rows.filter((r) => r.status === 'enrolled');

  // 등록할 이용자 id — 바로 맞춰진 줄 + 동명이인 중 고른 줄. 같은 사람은 한 번만 올린다.
  const registerIds = useMemo(() => {
    const ids: string[] = okRows.map((r) => r.client!.id);
    const seen = new Set([...ids, ...enrolledIds]);
    for (const r of rows) {
      const id = r.status === 'ambiguous' ? pickOf(r) : undefined;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
    return ids;
  }, [rows, okRows, pickOf, enrolledIds]);
  const problemRows = rows.filter(
    (r) => r.status === 'notFound' || (r.status === 'ambiguous' && !pickOf(r)),
  );

  // 붙여넣은 명단이 배경 클릭·메뉴 이동으로 조용히 사라지지 않게 한다.
  const hasInput = text.trim().length > 0;
  useUnsavedGuard(open && hasInput, '명단 일괄 등록');

  function close() {
    if (saving) return;
    if (!hasInput) {
      onClose();
      return;
    }
    void confirmDiscardInput('명단 일괄 등록').then((ok) => {
      if (!ok) return;
      setText('');
      onClose();
    });
  }

  async function submit() {
    if (registerIds.length === 0) return;
    setSaving(true);
    try {
      const ids = registerIds;
      let added = 0;
      // 서버 상한(500행)에 걸리지 않게 잘라 보낸다.
      for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
        const res = await addEnrollments({ categoryId, clientIds: ids.slice(i, i + CHUNK_SIZE) });
        added += res.added;
      }
      toast.success(`${added}명 명단에 등록`);
      setText('');
      setPicks({});
      await onSaved();
      onClose();
    } catch (err) {
      toast.error(getApiErrorMessage(err, '명단 등록에 실패했습니다.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      disableClose={saving}
      size="2xl"
      title={`명단 일괄 등록${categoryName ? ` · ${categoryName}` : ''}`}
    >
      <div className="p-5 space-y-3">
        <div className="rounded-lg bg-primary-50 dark:bg-primary-950/40 border border-primary-100 dark:border-primary-900 p-3 text-xs text-primary-900 dark:text-primary-200 space-y-1">
          <p>1. 아래 칸에 <strong>한 줄에 한 명씩 이름</strong>을 적거나, 엑셀의 이름 열을 복사해 붙여넣으세요.</p>
          <p>2. 이름만 적어도 됩니다. <strong>동명이인</strong>이 있으면 아래 표에서 누구인지 고를 수 있습니다.</p>
          <p>3. 처음부터 누구인지 정해 두려면 이름 뒤에 쉼표(,)를 찍고 이용자번호나 생년월일을 이어 적으세요.</p>
          {/* 칸이 하나뿐이라 어디에 무엇을 적는지 헷갈린다는 의견 — 적는 모양을 그대로 보여준다 */}
          <div className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 rounded bg-white/70 dark:bg-surface-900/50 px-2 py-1.5 font-mono">
            <span>홍길동</span><span className="font-sans text-primary-700 dark:text-primary-300">이름만</span>
            <span>홍길동, A1B2-C3D4</span><span className="font-sans text-primary-700 dark:text-primary-300">이름, 이용자번호</span>
            <span>홍길동, 1950-01-01</span><span className="font-sans text-primary-700 dark:text-primary-300">이름, 생년월일</span>
          </div>
        </div>

        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={8}
          disabled={saving || clientsLoading}
          placeholder={'홍길동\n김철수, A1B2-C3D4\n이영희, 1950-01-01'}
          aria-label="명단 붙여넣기"
          className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 font-mono"
        />

        {clientsLoading && <p className="text-xs text-surface-500">이용자 명부를 불러오는 중…</p>}
        {error && <p className="text-xs text-red-600 dark:text-red-400">이용자 목록을 불러오지 못해 맞출 수 없습니다.</p>}
        {roster?.truncated && (
          <p className="text-xs text-amber-700 dark:text-amber-400">
            이용자가 많아 일부만 불러왔습니다({roster.clients.length.toLocaleString()} / {roster.total.toLocaleString()}명).
            &quot;찾을 수 없음&quot;으로 나온 사람은 이용자번호를 같이 적거나 명단 화면에서 검색해 추가해 주세요.
          </p>
        )}

        {rows.length > 0 && (
          <>
            <p className="text-sm text-surface-700 dark:text-surface-300">
              등록 대상 <span className="font-semibold text-primary-600 dark:text-primary-400">{registerIds.length}명</span>
              {enrolledRows.length > 0 && <span className="text-surface-500"> · 이미 등록 {enrolledRows.length}명</span>}
              {problemRows.length > 0 && (
                <span className="text-red-600 dark:text-red-400"> · 확인 필요 {problemRows.length}줄</span>
              )}
            </p>

            <div className="max-h-56 overflow-y-auto border border-surface-200 dark:border-surface-700 rounded">
              <table className="w-full text-xs">
                <thead className="bg-surface-50 dark:bg-surface-800/50 text-surface-600 dark:text-surface-400 sticky top-0">
                  <tr>
                    <th className="px-2 py-1.5 text-left w-10">줄</th>
                    <th className="px-2 py-1.5 text-left">적은 내용</th>
                    <th className="px-2 py-1.5 text-left">맞춰진 이용자</th>
                    <th className="px-2 py-1.5 text-left w-48">상태</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-100 dark:divide-surface-800">
                  {rows.map((r) => (
                    <tr key={r.lineNo}>
                      <td className="px-2 py-1 text-surface-500 tabular-nums">{r.lineNo}</td>
                      <td className="px-2 py-1 text-surface-700 dark:text-surface-300 truncate max-w-[160px]">{r.raw}</td>
                      <td className="px-2 py-1 text-surface-900 dark:text-surface-100">
                        {r.client ? (
                          <>
                            {`${r.client.name}${r.client.clientNumber ? ` (${r.client.clientNumber})` : ''}`}
                            {hintOf(r.client) && (
                              <span className="block text-[11px] text-surface-500 dark:text-surface-400">{hintOf(r.client)}</span>
                            )}
                          </>
                        ) : '-'}
                      </td>
                      <td
                        className={`px-2 py-1 ${
                          r.status === 'ok'
                            ? 'text-green-600 dark:text-green-400'
                            : r.status === 'enrolled'
                              ? 'text-surface-500'
                              : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {r.status === 'ambiguous' && pickOf(r) ? (
                          <span className="text-green-600 dark:text-green-400">등록 대상 (직접 고름)</span>
                        ) : (
                          <>
                            {r.birthMismatch ? '생년월일이 맞는 사람 없음 — 아래에서 골라 주세요' : STATUS_LABEL[r.status]}
                            {r.status === 'ambiguous' && r.matchCount ? ` (${r.matchCount}명)` : ''}
                          </>
                        )}
                        {r.status === 'ambiguous' && r.candidates && (
                          <select
                            value={pickOf(r) ?? ''}
                            onChange={(e) => setPicks((prev) => ({ ...prev, [pickKeyOf.get(r.lineNo) ?? '']: e.target.value }))}
                            aria-label={`${r.lineNo}번째 줄 ${r.name} — 누구인지 고르기`}
                            className="mt-1 block w-full min-h-[32px] px-1.5 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-xs text-surface-900 dark:text-surface-100"
                          >
                            <option value="">누구인지 고르세요</option>
                            {r.candidates.map((c) => (
                              <option key={c.id} value={c.id}>
                                {`${c.name}${c.clientNumber ? ` (${c.clientNumber})` : ''} · ${hintOf(c) || '정보 없음'}`}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={close}
            disabled={saving}
            className="px-4 py-2 text-sm font-medium rounded border border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-800 disabled:opacity-50"
          >
            취소
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={saving || registerIds.length === 0}
            className="px-4 py-2 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 disabled:bg-surface-300 dark:disabled:bg-surface-700 disabled:text-surface-500 text-white"
          >
            {saving ? '등록 중…' : registerIds.length > 0 ? `${registerIds.length}명 등록` : '등록'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
