import { Link, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useClientSearch } from '../../hooks/useClientSearch';
import { computeAge, clientEmoji } from '../../types/client';
import { getApiErrorMessage } from '../../lib/api/errorMessage';
import { SearchIcon } from '../icons';

const GENDER_LABEL = { male: '남', female: '여', other: '기타' } as const;

/**
 * 휴대폰 직원 화면의 "이용자 찾기" — 밖에서 전화·문자를 하려고 이용자를 찾는 곳(2026-12 요청).
 *
 * 조회만 한다. 등록·수정은 관리자 화면(PC)에서 한다.
 * 검색어는 주소(?q=)에 둔다 — 상세를 보고 뒤로 왔을 때 같은 결과가 다시 보이게.
 * 목록의 연락처는 서버가 가려서 보낸다(관리자 제외). 전체 번호는 한 사람을 연 상세에서만 보인다.
 */
export default function ClientLookupPage() {
    const [params, setParams] = useSearchParams();
    const term = params.get('q') ?? '';
    const { results, searching } = useClientSearch(term, {
        limit: 30,
        onError: (err) => toast.error(getApiErrorMessage(err, '이용자를 찾지 못했습니다.')),
    });

    const setTerm = (value: string) => {
        const next = new URLSearchParams(params);
        if (value) next.set('q', value); else next.delete('q');
        setParams(next, { replace: true });
    };

    return (
        <div className="max-w-lg mx-auto animate-fade-in">
            <h1 className="text-lg font-bold text-surface-900 dark:text-surface-100 mb-3">이용자 찾기</h1>

            <div className="relative mb-3">
                <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-surface-400 pointer-events-none" />
                <input
                    type="search"
                    aria-label="이용자 검색"
                    value={term}
                    onChange={(e) => setTerm(e.target.value)}
                    placeholder="이름, 이용자번호, 연락처 뒷자리"
                    enterKeyHint="search"
                    className="w-full min-h-12 pl-10 pr-3 rounded-xl bg-surface-100 dark:bg-surface-800 text-base text-surface-900 dark:text-surface-100 placeholder-surface-400 border border-surface-200 dark:border-surface-700 focus:outline-hidden focus:ring-2 focus:ring-primary-500/30 focus:border-primary-500"
                />
            </div>

            {!term.trim() ? (
                <div className="glass-card p-8 text-center">
                    <div className="text-4xl mb-3">🔎</div>
                    <p className="text-sm text-surface-500 dark:text-surface-400">이름이나 이용자번호를 입력하세요. 연락처 뒷자리 4개로도 찾을 수 있어요.</p>
                    <p className="text-xs text-surface-400 dark:text-surface-500 mt-1">이용자를 누르면 연락처를 보고 바로 전화·문자할 수 있습니다.</p>
                </div>
            ) : searching && results.length === 0 ? (
                <p className="text-sm text-surface-500 dark:text-surface-400 py-8 text-center" aria-live="polite">찾는 중…</p>
            ) : results.length === 0 ? (
                <div className="glass-card p-8 text-center">
                    <p className="text-sm text-surface-500 dark:text-surface-400">찾는 이용자가 없습니다.</p>
                    <p className="text-xs text-surface-400 dark:text-surface-500 mt-1">이용 중인 이용자만 찾습니다.</p>
                </div>
            ) : (
                <ul className="space-y-2" aria-live="polite">
                    {results.map((c) => {
                        const age = computeAge(c.profile?.birthDate);
                        const gender = c.profile?.gender ? GENDER_LABEL[c.profile.gender] : null;
                        const meta = [gender, age !== null ? `${age}세` : null].filter(Boolean).join(' · ');
                        return (
                            <li key={c.id}>
                                <Link
                                    to={`/employee/clients/${c.id}`}
                                    className="glass-card flex items-center gap-3 p-4 min-h-16 active:scale-[0.99] transition-transform"
                                >
                                    <span className="w-10 h-10 shrink-0 rounded-full bg-surface-100 dark:bg-surface-800 flex items-center justify-center text-xl" aria-hidden="true">
                                        {clientEmoji(c.profile?.gender, c.profile?.birthDate) ?? c.name.slice(0, 1)}
                                    </span>
                                    <span className="flex-1 min-w-0">
                                        <span className="block font-semibold text-surface-900 dark:text-surface-100 truncate">{c.name}</span>
                                        <span className="block text-xs text-surface-500 dark:text-surface-400 truncate">
                                            <span className="font-mono">{c.clientNumber}</span>
                                            {meta && ` · ${meta}`}
                                        </span>
                                        {c.profile?.phone && (
                                            <span className="block text-xs text-surface-400 dark:text-surface-500 font-mono">{c.profile.phone}</span>
                                        )}
                                    </span>
                                    <span className="text-surface-300 dark:text-surface-600 shrink-0" aria-hidden="true">›</span>
                                </Link>
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
}
