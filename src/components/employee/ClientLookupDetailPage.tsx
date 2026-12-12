import { useCallback, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAsyncData } from '../../hooks/useAsyncData';
import { getClient } from '../../lib/api/clients';
import { getPerformanceRecords } from '../../lib/api/performance';
import { getApiErrorMessage } from '../../lib/api/errorMessage';
import { computeAge, clientEmoji, CLIENT_STATUS_LABEL } from '../../types/client';
import type { PerformanceRecord } from '../../types/performance';
import { PhoneIcon, ChatIcon, ChevronLeftIcon } from '../icons';

const GENDER_LABEL = { male: '남', female: '여', other: '기타' } as const;

/** 전화·문자 앱에 넘길 숫자. 가려진 번호(*)나 숫자가 없으면 null — 엉뚱한 번호로 걸지 않는다. */
function dialable(phone: string | null | undefined): string | null {
    if (!phone || phone.includes('*')) return null;
    const digits = phone.replace(/[^\d+]/g, '');
    return digits.length >= 7 ? digits : null;
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
    return (
        <div className="flex gap-3 py-2.5 border-b border-surface-100 dark:border-surface-800 last:border-b-0">
            <dt className="w-20 shrink-0 text-xs text-surface-400 dark:text-surface-500 pt-0.5">{label}</dt>
            <dd className="flex-1 min-w-0 text-sm text-surface-800 dark:text-surface-200 break-words">{value || <span className="text-surface-300 dark:text-surface-600">-</span>}</dd>
        </div>
    );
}

/**
 * 휴대폰 직원 화면의 이용자 상세 — 조회 전용. 전화·문자 단추가 휴대폰 앱을 바로 연다.
 * 서버가 담당 범위 밖 이용자는 403으로 막는다(getClientDetail).
 */
export default function ClientLookupDetailPage() {
    const { id = '' } = useParams();

    // 403(담당 범위 밖)·404의 서버 문구를 그대로 보여 준다 — 빈 화면보다 이유가 낫다.
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const fetchClient = useCallback(() => getClient(id), [id]);
    const { data: client, loading, error } = useAsyncData(fetchClient, {
        skip: !id,
        onError: (err) => setErrorMessage(getApiErrorMessage(err, '이용자 정보를 불러오지 못했습니다.')),
    });

    const fetchRecent = useCallback(
        () => getPerformanceRecords({ clientId: id, limit: '10' }),
        [id],
    );
    const { data: recent, loading: recentLoading } = useAsyncData<PerformanceRecord[]>(fetchRecent, { skip: !id });

    const back = (
        <Link to="/employee/clients" className="inline-flex items-center gap-1 min-h-12 -ml-2 px-2 text-sm text-surface-500 dark:text-surface-400" onClick={(e) => {
            // 검색에서 왔으면 브라우저 뒤로 — 검색어(?q=)가 그대로 남는다.
            if (window.history.length > 1) { e.preventDefault(); window.history.back(); }
        }}>
            <ChevronLeftIcon className="w-4 h-4" /> 목록으로
        </Link>
    );

    if (loading) {
        return <div className="max-w-lg mx-auto py-16 text-center text-sm text-surface-500 dark:text-surface-400">불러오는 중…</div>;
    }
    if (error || !client) {
        return (
            <div className="max-w-lg mx-auto animate-fade-in">
                {back}
                <div className="glass-card p-8 text-center mt-2">
                    <p className="text-sm text-surface-600 dark:text-surface-300">{errorMessage ?? '이용자 정보를 불러오지 못했습니다.'}</p>
                </div>
            </div>
        );
    }

    const p = client.profile;
    const age = computeAge(p?.birthDate);
    const number = dialable(p?.phone);

    return (
        <div className="max-w-lg mx-auto animate-fade-in space-y-3">
            {back}

            <div className="glass-card p-4">
                <div className="flex items-center gap-3">
                    <span className="w-12 h-12 shrink-0 rounded-full bg-surface-100 dark:bg-surface-800 flex items-center justify-center text-2xl" aria-hidden="true">
                        {clientEmoji(p?.gender, p?.birthDate) ?? client.name.slice(0, 1)}
                    </span>
                    <div className="flex-1 min-w-0">
                        <h1 className="text-lg font-bold text-surface-900 dark:text-surface-100 truncate">{client.name}</h1>
                        <p className="text-xs text-surface-500 dark:text-surface-400 font-mono">{client.clientNumber}</p>
                    </div>
                    <span className={`shrink-0 px-2 py-0.5 rounded-full text-xs font-semibold ${client.status === 'active'
                        ? 'bg-primary-50 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300'
                        : 'bg-surface-100 text-surface-500 dark:bg-surface-800 dark:text-surface-400'}`}>
                        {CLIENT_STATUS_LABEL[client.status]}
                    </span>
                </div>

                {number ? (
                    <>
                        <p className="mt-3 text-center text-base font-semibold tabular-nums text-surface-800 dark:text-surface-100">{p?.phone}</p>
                        <div className="mt-2 grid grid-cols-2 gap-2">
                            <a href={`tel:${number}`} className="btn-primary min-h-12 flex items-center justify-center gap-2 rounded-xl text-base">
                                <PhoneIcon className="w-5 h-5" /> 전화
                            </a>
                            <a href={`sms:${number}`} className="btn-secondary min-h-12 flex items-center justify-center gap-2 rounded-xl text-base">
                                <ChatIcon className="w-5 h-5" /> 문자
                            </a>
                        </div>
                    </>
                ) : (
                    <p className="mt-3 text-center text-sm text-surface-400 dark:text-surface-500">
                        {p?.phone ? '연락처를 볼 수 없습니다.' : '등록된 연락처가 없습니다.'}
                    </p>
                )}
            </div>

            <dl className="glass-card px-4 py-1">
                <Row label="성별·나이" value={[p?.gender ? GENDER_LABEL[p.gender] : null, age !== null ? `${age}세` : null].filter(Boolean).join(' · ')} />
                <Row label="생년월일" value={p?.birthDate?.slice(0, 10)} />
                <Row label="주소" value={p?.address} />
                <Row label="행정동" value={p?.adminDistrict?.name} />
                <Row label="소득구분" value={p?.incomeBracket?.name} />
            </dl>

            <section className="glass-card p-4">
                <h2 className="text-sm font-semibold text-surface-700 dark:text-surface-300 mb-2">최근 실적</h2>
                {recentLoading ? (
                    <p className="text-xs text-surface-400">불러오는 중…</p>
                ) : !recent || recent.length === 0 ? (
                    <p className="text-xs text-surface-400 dark:text-surface-500">볼 수 있는 실적이 없습니다.</p>
                ) : (
                    <ul className="divide-y divide-surface-100 dark:divide-surface-800">
                        {recent.map((r) => (
                            <li key={r.id} className="flex items-center gap-3 py-2">
                                <span className="text-xs text-surface-400 tabular-nums shrink-0">{r.date.slice(0, 10)}</span>
                                <span className="text-sm text-surface-800 dark:text-surface-200 truncate">{r.category?.name ?? '기타 사업'}</span>
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            <p className="text-xs text-center text-surface-400 dark:text-surface-500 pb-2">정보 수정은 관리자 화면(PC)에서 합니다.</p>
        </div>
    );
}
