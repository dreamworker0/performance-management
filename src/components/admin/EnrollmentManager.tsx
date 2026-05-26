import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { getCategories } from '../../lib/api/categories';
import { getClients } from '../../lib/api/clients';
import { getEnrollments, addEnrollments, deleteEnrollment, getAttendanceMatrix } from '../../lib/api/performance';
import type { CategoryNode } from '../../types/category';
import type { ClientListItem } from '../../types/client';
import { GENDER_LABEL, computeAge } from '../../types/client';
import type { Enrollment, AttendanceMatrix } from '../../types/performance';
import { useConfirm } from '../../hooks/useConfirm';


export default function EnrollmentManager() {
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [categoryId, setCategoryId] = useState('');
  const [tab, setTab] = useState<'enrollment' | 'matrix'>('enrollment');

  useEffect(() => {
    getCategories(undefined, true).then((rows) => {
      const leafs = rows.filter((c) => c.isLeaf && c.isActive && !c.isInternal && c.level === 5);
      setCategories(leafs);
      if (leafs.length > 0) setCategoryId(leafs[0].id);
    }).catch(() => toast.error('사업 목록을 불러오지 못했습니다.'));
  }, []);

  return (
    <div className="p-4 space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-surface-900 dark:text-surface-100">출석부 관리</h1>
        <p className="text-sm text-surface-600 dark:text-surface-400 mt-1">
          사업별 이용자 명단을 등록·관리하고, 월별 출석 매트릭스를 확인합니다.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className="px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm min-w-[280px]"
        >
          {categories.length === 0 && <option value="">활성 사업이 없습니다</option>}
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <div className="flex gap-1 bg-surface-100 dark:bg-surface-800 p-1 rounded">
          <button onClick={() => setTab('enrollment')} className={`px-3 py-1.5 text-xs font-medium rounded ${tab === 'enrollment' ? 'bg-white dark:bg-surface-700 text-surface-900 dark:text-surface-100 shadow-sm' : 'text-surface-600 dark:text-surface-400'}`}>
            명단 등록
          </button>
          <button onClick={() => setTab('matrix')} className={`px-3 py-1.5 text-xs font-medium rounded ${tab === 'matrix' ? 'bg-white dark:bg-surface-700 text-surface-900 dark:text-surface-100 shadow-sm' : 'text-surface-600 dark:text-surface-400'}`}>
            매트릭스 출력
          </button>
        </div>
      </div>

      {categoryId && tab === 'enrollment' && <EnrollmentPanel key={`enr-${categoryId}`} categoryId={categoryId} />}
      {categoryId && tab === 'matrix' && <MatrixPanel key={`mtx-${categoryId}`} categoryId={categoryId} />}
    </div>
  );
}

function EnrollmentPanel({ categoryId }: { categoryId: string }) {
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [allClients, setAllClients] = useState<ClientListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const { confirm } = useConfirm();

  // Enter 입력 시 검색된 결과 중 첫 번째 이용자를 자동 체크(선택)하고 검색어 리셋
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const firstAvailable = available.find((c) => !selectedIds.has(c.id));
      if (firstAvailable) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.add(firstAvailable.id);
          return next;
        });
        setSearch(''); // 연속 추가가 편리하도록 검색창 리셋
      }
    }
  };


  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [e, c] = await Promise.all([
        getEnrollments(categoryId),
        getClients({ status: 'active' }),
      ]);
      setEnrollments(e);
      // getClients는 페이지네이션 옵션 없을 때 ClientListItem[]를 반환한다.
      setAllClients(c as ClientListItem[]);
    } catch {
      toast.error('명단을 불러오지 못했습니다.');
    } finally { setLoading(false); }
  }, [categoryId]);

  useEffect(() => { load(); }, [load]);

  const enrolledIds = useMemo(() => new Set(enrollments.map((e) => e.clientId)), [enrollments]);
  const available = useMemo(() => {
    const s = search.toLowerCase();
    return allClients.filter((c) => !enrolledIds.has(c.id) && (!s || c.name.toLowerCase().includes(s) || c.clientNumber.toLowerCase().includes(s)));
  }, [allClients, enrolledIds, search]);

  async function handleAdd() {
    if (selectedIds.size === 0) { toast.error('추가할 이용자를 선택해주세요.'); return; }
    try {
      const result = await addEnrollments({ categoryId, clientIds: Array.from(selectedIds) });
      toast.success(`${result.added}명 추가`);
      setSelectedIds(new Set());
      setShowAdd(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '추가에 실패했습니다.');
    }
  }

  async function handleRemove(e: Enrollment) {
    const ok = await confirm({
      message: `"${e.client.name}"을(를) 명단에서 제거하시겠습니까?`,
      confirmColor: 'danger',
    });
    if (!ok) return;
    try {
      await deleteEnrollment(e.id);
      toast.success('제거되었습니다.');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '제거에 실패했습니다.');
    }
  }


  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-surface-700 dark:text-surface-300">등록된 명단: {enrollments.length}명</p>
        <button onClick={() => setShowAdd(true)} className="px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded">
          + 이용자 추가
        </button>
      </div>

      {loading ? <p className="text-sm text-surface-500">불러오는 중...</p> : enrollments.length === 0 ? (
        <p className="text-sm text-surface-500">등록된 이용자가 없습니다.</p>
      ) : (
        <div className="border border-surface-200 dark:border-surface-700 rounded overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-surface-50 dark:bg-surface-800/50 text-xs text-surface-600 dark:text-surface-400">
              <tr>
                <th className="px-4 py-2 text-left">이름</th>
                <th className="px-4 py-2 text-left">이용자번호</th>
                <th className="px-4 py-2 text-left">성별</th>
                <th className="px-4 py-2 text-left">나이</th>
                <th className="px-4 py-2 text-left">등록자</th>
                <th className="px-4 py-2 text-right">관리</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-200 dark:divide-surface-700">
              {enrollments.map((e) => (
                <tr key={e.id} className="hover:bg-surface-50 dark:hover:bg-surface-800/50">
                  <td className="px-4 py-2 text-surface-900 dark:text-surface-100">{e.client.name}</td>
                  <td className="px-4 py-2 font-mono text-xs">{e.client.clientNumber}</td>
                  <td className="px-4 py-2 text-surface-900 dark:text-surface-100">
                    {e.client.profile?.gender ? GENDER_LABEL[e.client.profile.gender as keyof typeof GENDER_LABEL] : '-'}
                  </td>
                  <td className="px-4 py-2 text-surface-900 dark:text-surface-100">
                    {e.client.profile?.birthDate ? `${computeAge(e.client.profile.birthDate)}세` : '-'}
                  </td>
                  <td className="px-4 py-2 text-surface-500">{e.registeredBy.name}</td>
                  <td className="px-4 py-2 text-right">
                    <button onClick={() => handleRemove(e)} className="text-xs px-2 py-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded">제거</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showAdd && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setShowAdd(false)}>
          <div className="bg-white dark:bg-surface-900 rounded-lg shadow-xl w-full max-w-lg p-6 space-y-3" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100">명단에 이용자 추가</h2>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="이름 또는 번호 검색 후 Enter로 연속 선택..."
              autoFocus
              className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm"
            />
            <div className="border border-surface-200 dark:border-surface-700 rounded max-h-64 overflow-y-auto">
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
                    <label key={c.id} className="flex items-center gap-2 px-3 py-2 hover:bg-surface-50 dark:hover:bg-surface-800/50 cursor-pointer border-b border-surface-100 dark:border-surface-700 last:border-0">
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
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setShowAdd(false)} className="px-4 py-2 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-sm font-medium rounded">취소</button>
              <button onClick={handleAdd} disabled={selectedIds.size === 0} className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-medium rounded">
                {selectedIds.size}명 추가
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function MatrixPanel({ categoryId }: { categoryId: string }) {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [matrix, setMatrix] = useState<AttendanceMatrix | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const m = await getAttendanceMatrix(categoryId, year, month);
      setMatrix(m);
    } catch {
      toast.error('매트릭스를 불러오지 못했습니다.');
    } finally { setLoading(false); }
  }, [categoryId, year, month]);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <input type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} className="w-24 px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm" />
        <span className="text-sm">년</span>
        <input type="number" min={1} max={12} value={month} onChange={(e) => setMonth(Math.min(12, Math.max(1, Number(e.target.value))))} className="w-20 px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm" />
        <span className="text-sm">월</span>
      </div>

      {loading ? <p className="text-sm text-surface-500">불러오는 중...</p> : !matrix ? null : matrix.rows.length === 0 ? (
        <p className="text-sm text-surface-500">명단이 없습니다.</p>
      ) : (
        <div className="overflow-x-auto border border-surface-200 dark:border-surface-700 rounded">
          <table className="text-xs">
            <thead className="bg-surface-50 dark:bg-surface-800/50 sticky top-0">
              <tr>
                <th className="px-2 py-1 text-left sticky left-0 bg-surface-50 dark:bg-surface-800/50 z-10 border-r border-surface-200 dark:border-surface-700">이름</th>
                {Array.from({ length: matrix.daysInMonth }, (_, i) => i + 1).map((d) => (
                  <th key={d} className="px-1 py-1 text-center min-w-[24px]">{d}</th>
                ))}
                <th className="px-2 py-1 text-center font-semibold border-l border-surface-200 dark:border-surface-700">합계</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-100 dark:divide-surface-700">
              {matrix.rows.map((r) => (
                <tr key={r.client.id}>
                  <td className="px-2 py-1 sticky left-0 bg-white dark:bg-surface-900 z-10 border-r border-surface-200 dark:border-surface-700 whitespace-nowrap">{r.client.name}</td>
                  {r.cells.map((c, i) => (
                    <td key={i} className="px-1 py-1 text-center">
                      {c === 1 ? (
                        <span className="inline-block w-5 h-5 leading-5 bg-primary-100 dark:bg-primary-900/40 text-primary-700 dark:text-primary-300 rounded font-semibold">O</span>
                      ) : (
                        <span className="text-surface-300 dark:text-surface-700">/</span>
                      )}
                    </td>
                  ))}
                  <td className="px-2 py-1 text-center font-semibold border-l border-surface-200 dark:border-surface-700">{r.rowTotal}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-surface-50 dark:bg-surface-800/50 font-semibold">
              <tr>
                <td className="px-2 py-1 sticky left-0 bg-surface-50 dark:bg-surface-800/50 z-10 border-r border-surface-200 dark:border-surface-700">합계</td>
                {matrix.colTotals.map((t, i) => (
                  <td key={i} className="px-1 py-1 text-center">{t || ''}</td>
                ))}
                <td className="px-2 py-1 text-center border-l border-surface-200 dark:border-surface-700">{matrix.grandTotal}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
