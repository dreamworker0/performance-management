import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { getClients } from '../../../lib/api/clients';
import { getClientStats, type ClientStatResult } from '../../../lib/api/statistics';
import { computeAge, GENDER_LABEL } from '../../../types/client';
import type { ClientListItem } from '../../../types/client';
import { getApiErrorMessage } from '../../../lib/api/errorMessage';

interface Props {
  startDate: string;
  endDate: string;
}

export default function ClientStatsTab({ startDate, endDate }: Props) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [matches, setMatches] = useState<ClientListItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [stats, setStats] = useState<ClientStatResult | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (!debouncedQuery) {
      setMatches([]);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const result = await getClients({ search: debouncedQuery });
        if (!cancelled) setMatches((result as ClientListItem[]).slice(0, 20));
      } catch (err) {
        if (!cancelled) toast.error(getApiErrorMessage(err, '이용자 검색 실패'));
      }
    })();
    return () => { cancelled = true; };
  }, [debouncedQuery]);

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
                onClick={() => setSelectedId(c.id)}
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
          {debouncedQuery && matches.length === 0 && (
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
          <div className="space-y-6 max-w-4xl">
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
                      <th className="py-2 px-3 font-semibold">사업세부분류</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.timeline.map((row, idx) => (
                      <tr key={idx} className="border-b border-gray-100 dark:border-gray-800">
                        <td className="py-1.5 px-3 text-gray-700 dark:text-gray-300 tabular-nums">{row.date}</td>
                        <td className="py-1.5 px-3 text-gray-900 dark:text-gray-100">{row.categoryName}</td>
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
