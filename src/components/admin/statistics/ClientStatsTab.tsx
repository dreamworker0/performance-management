import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { getClientStats, type ClientStatResult } from '../../../lib/api/statistics';
import { computeAge, GENDER_LABEL } from '../../../types/client';
import { getApiErrorMessage } from '../../../lib/api/errorMessage';
import { useClientSearch } from '../../../hooks/useClientSearch';

interface Props {
  startDate: string;
  endDate: string;
  /**
   * 고른 이용자를 위쪽 화면에 알린다.
   *
   * 머리글의 "실적 엑셀 내보내기"가 이 탭에서도 기간 전체를 통째로 내려받고 있었다.
   * 한 사람을 보고 있는데 기관 전체가 나오는 것은 놀랄 일이고, 개인정보 측면에서도
   * 필요 이상으로 많이 나간다.
   */
  onSelectedClientChange?: (client: { id: string; name: string } | null) => void;
}

export default function ClientStatsTab({ startDate, endDate, onSelectedClientChange }: Props) {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [stats, setStats] = useState<ClientStatResult | null>(null);
  const [loading, setLoading] = useState(false);

  // 디바운스·취소·상한은 useClientSearch가 맡는다.
  const { results: matches, searching } = useClientSearch(query, {
    onError: (err) => toast.error(getApiErrorMessage(err, '이용자 검색 실패')),
  });

  // 이 탭을 떠나면 선택을 지운다 — 다른 탭의 내보내기까지 한 사람으로 좁혀지면 안 된다.
  useEffect(() => () => onSelectedClientChange?.(null), [onSelectedClientChange]);

  useEffect(() => {
    if (!selectedId) {
      setStats(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    getClientStats(selectedId, { from: startDate, to: endDate })
      .then((res) => { if (!cancelled) setStats(res); })
      .catch((err) => { if (!cancelled) toast.error(getApiErrorMessage(err, '이용자 통계를 불러오지 못했습니다.')); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [selectedId, startDate, endDate]);

  const age = useMemo(() => computeAge(stats?.client.profile?.birthDate ?? null), [stats]);

  return (
    <div className="flex flex-1 overflow-hidden">
      <aside className="w-72 border-r border-gray-200 dark:border-gray-700 overflow-y-auto p-3 bg-gray-50 dark:bg-gray-900">
        <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">이용자 검색</h2>
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="이름 또는 이용자번호"
          className="w-full rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1.5 text-sm text-gray-900 dark:text-gray-100"
        />
        <ul className="mt-2 space-y-0.5">
          {matches.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => {
                  setSelectedId(c.id);
                  onSelectedClientChange?.({ id: c.id, name: c.name });
                }}
                className={`w-full text-left px-2 py-1.5 rounded text-sm
                  ${selectedId === c.id
                    ? 'bg-blue-100 dark:bg-blue-900 text-blue-900 dark:text-blue-100'
                    : 'hover:bg-gray-200 dark:hover:bg-gray-800 text-gray-800 dark:text-gray-200'}`}
              >
                <div className="font-medium">{c.name}</div>
                <div className="text-[11px] text-surface-500 dark:text-surface-400">{c.clientNumber}</div>
              </button>
            </li>
          ))}
          {query.trim() && !searching && matches.length === 0 && (
            <li className="text-xs text-surface-500 dark:text-surface-400 px-2 py-2">검색 결과가 없습니다.</li>
          )}
        </ul>
      </aside>

      <main className="flex-1 overflow-auto p-6">
        {!selectedId ? (
          <div className="text-surface-500 dark:text-surface-400 text-center mt-16">왼쪽에서 이용자를 검색·선택하세요.</div>
        ) : loading ? (
          <div className="text-surface-500 dark:text-surface-400">불러오는 중...</div>
        ) : !stats ? null : (
          <div className="space-y-6 max-w-4xl print-area">
            {/* 인쇄 전용 스타일 — 출석부 매트릭스(EnrollmentMatrixPanel)와 같은 방식.
                왼쪽 검색 목록·버튼은 빼고 고른 이용자의 현황만 종이에 남긴다. */}
            <style dangerouslySetInnerHTML={{ __html: `
              @media print {
                aside, nav, header, .no-print, button, select, input { display: none !important; }
                body, html, main, #root { background: white !important; color: black !important;
                  margin: 0 !important; padding: 0 !important; height: auto !important; overflow: visible !important; }
                .print-area { max-width: none !important; }
                table { width: 100% !important; border-collapse: collapse !important; font-size: 11px !important; }
                th, td { border: 1px solid #111 !important; color: black !important;
                  background: transparent !important; padding: 4px 6px !important; }
                thead { display: table-header-group !important; }
                tr { page-break-inside: avoid !important; }
                section { page-break-inside: auto !important; }
              }
            ` }} />

            <div className="flex items-center justify-between no-print">
              <p className="text-xs text-surface-500 dark:text-surface-400">
                조회 기간 {startDate} ~ {endDate}
              </p>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 text-xs px-3 py-2 font-medium rounded bg-surface-100 text-surface-700 hover:bg-surface-200 dark:bg-surface-800 dark:text-surface-300 dark:hover:bg-surface-700 border border-surface-300 dark:border-surface-600"
              >
                <svg className="w-3.5 h-3.5 text-surface-500 dark:text-surface-400" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6.72 13.821V21h10.56v-7.179m-10.56 0A1.97 1.97 0 0 1 5 11.85V8a1.97 1.97 0 0 1 1.97-1.97h10.06c1.087 0 1.97.882 1.97 1.97v3.85c0 1.087-.882 1.97-1.97 1.97m-10.56 0h10.56M16.5 7.5h.008v.008H16.5V7.5Zm-3-3.75h-3A1.5 1.5 0 0 0 9 5.25v1.5h6v-1.5a1.5 1.5 0 0 0-1.5-1.5Z" />
                </svg>
                서비스 현황 인쇄
              </button>
            </div>

            {/* 이용자 카드 */}
            <section className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
              <h3 className="text-base font-bold text-gray-900 dark:text-gray-100 mb-3">이용자 카드</h3>
              <dl className="grid grid-cols-2 md:grid-cols-3 gap-x-4 gap-y-2 text-sm">
                <Info label="이름" value={stats.client.name} />
                <Info label="이용자번호" value={stats.client.clientNumber} />
                <Info label="성별" value={stats.client.profile?.gender ? GENDER_LABEL[stats.client.profile.gender] : '-'} />
                <Info label="생년월일" value={stats.client.profile?.birthDate ?? '-'} />
                <Info label="나이" value={age !== null ? `${age}세` : '-'} />
                <Info label="연락처" value={stats.client.profile?.phone ?? '-'} />
                <Info label="주소" value={stats.client.profile?.address ?? '-'} className="md:col-span-2" />
                <Info label="행정동" value={stats.client.profile?.adminDistrict?.name ?? '-'} />
                <Info label="소득구분" value={stats.client.profile?.incomeBracket?.name ?? '-'} />
              </dl>
            </section>

            {/* 프로그램별 참여 횟수 */}
            <section>
              <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">프로그램별 참여 횟수</h3>
              {stats.byCategory.length === 0 ? (
                <p className="text-sm text-surface-500 dark:text-surface-400">기간 내 참여 기록이 없습니다.</p>
              ) : (
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-gray-200 dark:border-gray-700 text-left">
                      <th className="py-2 px-3 font-semibold">사업세부분류</th>
                      <th className="py-2 px-3 font-semibold text-right">횟수</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.byCategory.map((row) => (
                      <tr key={row.categoryId} className="border-b border-gray-100 dark:border-gray-800">
                        <td className="py-1.5 px-3 text-gray-900 dark:text-gray-100">{row.name}</td>
                        <td className="py-1.5 px-3 text-right tabular-nums">{row.sessions}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            {/* 날짜별 참여 프로그램 */}
            <section>
              <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">날짜별 참여 프로그램</h3>
              {stats.timeline.length === 0 ? (
                <p className="text-sm text-surface-500 dark:text-surface-400">기간 내 참여 기록이 없습니다.</p>
              ) : (
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-gray-200 dark:border-gray-700 text-left">
                      <th className="py-2 px-3 font-semibold w-32">날짜</th>
                      <th className="py-2 px-3 font-semibold w-64">사업세부분류</th>
                      <th className="py-2 px-3 font-semibold">메모</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.timeline.map((row, idx) => (
                      <tr key={idx} className="border-b border-gray-100 dark:border-gray-800">
                        <td className="py-1.5 px-3 text-gray-700 dark:text-gray-300 tabular-nums">{row.date}</td>
                        <td className="py-1.5 px-3 text-gray-900 dark:text-gray-100">{row.categoryName}</td>
                        <td className="py-1.5 px-3 text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-words">
                          {row.note || <span className="text-surface-400">-</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

function Info({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-xs text-surface-500 dark:text-surface-400 dark:text-gray-400">{label}</dt>
      <dd className="text-sm text-gray-900 dark:text-gray-100">{value}</dd>
    </div>
  );
}
