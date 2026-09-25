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
import { matchEnrollmentLines, STATUS_LABEL } from '../../hooks/utils/enrollmentBulkParse';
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

  const clients = roster?.clients;
  const enrolledIds = useMemo(() => new Set(enrollments.map((e) => e.clientId)), [enrollments]);
  const rows = useMemo(
    () => (clients ? matchEnrollmentLines(text, clients, enrolledIds) : []),
    [text, clients, enrolledIds],
  );

  const okRows = rows.filter((r) => r.status === 'ok');
  const problemRows = rows.filter((r) => r.status === 'notFound' || r.status === 'ambiguous');
  const enrolledRows = rows.filter((r) => r.status === 'enrolled');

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
    if (okRows.length === 0) return;
    setSaving(true);
    try {
      const ids = okRows.map((r) => r.client!.id);
      let added = 0;
      // 서버 상한(500행)에 걸리지 않게 잘라 보낸다.
      for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
        const res = await addEnrollments({ categoryId, clientIds: ids.slice(i, i + CHUNK_SIZE) });
        added += res.added;
      }
      toast.success(`${added}명 명단에 등록`);
      setText('');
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
          <p>1. 엑셀에서 이름 열을 복사해 아래에 붙여넣으세요. 한 줄에 한 명입니다.</p>
          <p>2. 이름만 적어도 됩니다. <strong>동명이인</strong>은 이용자번호나 생년월일을 같이 적어야 누구인지 가려집니다.</p>
          <p>3. 칸을 나눌 때는 이름 → 이용자번호 → 생년월일 순서입니다 (탭·쉼표 모두 됩니다).</p>
        </div>

        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={8}
          disabled={saving || clientsLoading}
          placeholder={'권민지\n김유빈\t KRM9-U74S\n김영자\t 1950-03-15'}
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
              등록 대상 <span className="font-semibold text-primary-600 dark:text-primary-400">{okRows.length}명</span>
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
                        {r.client
                          ? `${r.client.name}${r.client.clientNumber ? ` (${r.client.clientNumber})` : ''}`
                          : '-'}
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
                        {STATUS_LABEL[r.status]}
                        {r.status === 'ambiguous' && r.matchCount ? ` (${r.matchCount}명)` : ''}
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
            disabled={saving || okRows.length === 0}
            className="px-4 py-2 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 disabled:bg-surface-300 dark:disabled:bg-surface-700 disabled:text-surface-500 text-white"
          >
            {saving ? '등록 중…' : okRows.length > 0 ? `${okRows.length}명 등록` : '등록'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
