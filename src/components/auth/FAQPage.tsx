import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { FAQ_ITEMS } from '../../lib/faqData';
import useForceLightMode from '../../hooks/useForceLightMode';
import SEOHead from '../common/SEOHead';
import PublicNav from '../common/PublicNav';

/** #faqId 형태의 해시에서 인덱스를 추출 (0-based) */
function parseQHash(hash: string): number | null {
    if (!hash || !hash.startsWith('#')) return null;
    const id = hash.slice(1);
    const n = FAQ_ITEMS.findIndex(item => item.id === id);
    return n >= 0 ? n : null;
}

export default function FAQPage() {
    useForceLightMode();
    const location = useLocation();
    
    // 이전 해시를 추적하여 변경 시 컴포넌트 렌더 도중 상태 업데이트 (Cascading render 방지)
    const [prevHash, setPrevHash] = useState(location.hash);
    const [openIndex, setOpenIndex] = useState<number | null>(() => parseQHash(location.hash));
    const [highlightIndex, setHighlightIndex] = useState<number | null>(() => parseQHash(location.hash));
    const [search, setSearch] = useState('');
    const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
    const itemRefs = useRef<(HTMLDivElement | null)[]>([]);

    if (location.hash !== prevHash) {
        setPrevHash(location.hash);
        const idx = parseQHash(location.hash);
        if (idx !== null) {
            setOpenIndex(idx);
            setHighlightIndex(idx);
        }
    }

    const toggle = (idx: number) => setOpenIndex(prev => (prev === idx ? null : idx));

    // URL 해시에 따른 스크롤 및 하이라이트 효과 처리
    useEffect(() => {
        const idx = parseQHash(location.hash);
        if (idx !== null) {
            // 약 2.5초간 하이라이트 지속 후 제거
            const highlightTimer = setTimeout(() => {
                setHighlightIndex(null);
            }, 2500);

            // DOM 렌더 이후 스크롤 및 버튼 포커스
            setTimeout(() => {
                const el = itemRefs.current[idx];
                if (el) {
                    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    const btn = el.querySelector('button');
                    if (btn) {
                        // 스크롤은 수동 처리했으므로 preventScroll true 적용
                        btn.focus({ preventScroll: true });
                    }
                }
            }, 150);

            return () => clearTimeout(highlightTimer);
        }
    }, [location.hash]);

    // 링크 복사
    const copyLink = useCallback(async (idx: number, e: React.MouseEvent) => {
        e.stopPropagation();
        const item = FAQ_ITEMS[idx];
        const url = `${window.location.origin}/faq#${item.id}`;
        try {
            await navigator.clipboard.writeText(url);
            setCopiedIdx(idx);
            setTimeout(() => setCopiedIdx(null), 2000);
        } catch {
            // 클립보드 API 미지원 시 fallback
            const input = document.createElement('input');
            input.value = url;
            document.body.appendChild(input);
            input.select();
            document.execCommand('copy');
            document.body.removeChild(input);
            setCopiedIdx(idx);
            setTimeout(() => setCopiedIdx(null), 2000);
        }
    }, []);

    // FAQ JSON-LD 구조화 데이터 (구글 검색 결과에 Q&A 직접 노출)
    const faqJsonLd = useMemo(() => ({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: FAQ_ITEMS.map(item => ({
            '@type': 'Question',
            name: item.question,
            acceptedAnswer: {
                '@type': 'Answer',
                text: item.answer.join(' '),
            },
        })),
    }), []);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return FAQ_ITEMS.map((item, idx) => ({ item, idx }));
        return FAQ_ITEMS
            .map((item, idx) => ({ item, idx }))
            .filter(({ item }) =>
                item.question.toLowerCase().includes(q) ||
                item.answer.some(a => a.toLowerCase().includes(q)),
            );
    }, [search]);

    return (
        <div className="min-h-dvh flex flex-col bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white">
            <SEOHead
                title="자주 하는 질문"
                description="실적관리 프로그램 사용법, 실적 입력, 이용자·사업 관리 등 자주 묻는 질문과 답변입니다."
                path="/faq"
                jsonLd={faqJsonLd}
            />
            {/* 프리미엄 배경 장식 */}
            <div className="absolute inset-0 overflow-hidden pointer-events-none">
                <div className="absolute -top-40 -right-40 w-96 h-96 bg-indigo-500/10 rounded-full blur-3xl" />
                <div className="absolute top-1/3 left-1/4 w-80 h-80 bg-violet-600/10 rounded-full blur-3xl" />
                <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-slate-400/5 rounded-full blur-3xl" />
            </div>

            <PublicNav variant="overlay" />
            
            <div className="relative flex-1 py-12 px-4 z-10">
                <div className="w-full max-w-2xl mx-auto animate-fade-in">
                    <div className="bg-slate-900/60 border border-white/5 backdrop-blur-md rounded-2xl shadow-2xl p-6 md:p-8 space-y-6">
                        <div className="text-center border-b border-white/5 pb-6">
                            <h1 className="text-2xl font-bold text-white mb-1">❓ 자주 하는 질문</h1>
                            <p className="text-sm text-indigo-200/70">
                                평소에 궁금하셨던 점들을 모아두었어요.
                            </p>
                        </div>

                        {/* 검색 */}
                        <div className="relative">
                            <svg
                                className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none"
                                fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"
                            >
                                <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                            </svg>
                            <input
                                type="text"
                                value={search}
                                onChange={e => setSearch(e.target.value)}
                                placeholder="어떤 점이 궁금하신가요?"
                                className="w-full pl-10 pr-9 py-2.5 rounded-xl border border-white/10 bg-white/5 text-sm text-white placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/50 transition-all"
                            />
                            {search && (
                                <button
                                    aria-label="검색어 지우기"
                                    onClick={() => { setSearch(''); setOpenIndex(null); }}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white transition-colors"
                                >
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                                    </svg>
                                </button>
                            )}
                        </div>

                        {/* 검색 결과 요약 */}
                        {search.trim() && (
                            <p className="text-xs text-indigo-300/80 -mt-2">
                                {filtered.length > 0
                                    ? `총 ${filtered.length}개의 질문을 찾았어요.`
                                    : '앗, 일치하는 질문이 없네요. 다른 단어로 검색해 보시겠어요?'}
                            </p>
                        )}

                        {/* 아코디언 목록 */}
                        <div className="space-y-3">
                            {filtered.map(({ item, idx }) => {
                                const isOpen = openIndex === idx;
                                const isHighlighted = highlightIndex === idx;
                                const qId = item.id;

                                // 다크 테마에 어울리는 하이라이트/오픈 상태 스타일링
                                const containerClasses = isHighlighted
                                    ? 'border-indigo-400 ring-4 ring-indigo-500/30 bg-indigo-950/40 scale-[1.02] shadow-2xl relative z-10'
                                    : isOpen
                                        ? 'border-indigo-500/30 ring-2 ring-indigo-950/50 bg-white/5 relative z-0'
                                        : 'border-white/5 hover:border-indigo-500/30 bg-white/5 relative z-0';

                                return (
                                    <div
                                        key={idx}
                                        id={qId}
                                        ref={el => { itemRefs.current[idx] = el; }}
                                        className={`border rounded-xl overflow-hidden transition-all duration-700 ease-out origin-center ${containerClasses}`}
                                    >
                                        {/* 헤더 행: 토글 버튼과 복사 버튼을 형제로 분리 (중첩 인터랙티브 방지) */}
                                        <div
                                            className={`w-full flex items-center gap-3 px-4 py-3.5 transition-colors ${
                                                isHighlighted ? 'bg-transparent' : 'bg-white/5 hover:bg-white/10'
                                            }`}
                                        >
                                            <button
                                                type="button"
                                                aria-expanded={isOpen}
                                                onClick={() => toggle(idx)}
                                                className="cursor-pointer flex-1 flex items-center gap-3 text-left outline-hidden focus-visible:bg-white/10 bg-transparent"
                                            >
                                                <span className="shrink-0 w-7 h-7 rounded-lg bg-indigo-600/30 text-indigo-300 flex items-center justify-center text-xs font-bold border border-indigo-500/20">
                                                    Q{idx + 1}
                                                </span>
                                                <span className="flex-1 text-sm font-semibold text-slate-100 leading-snug">
                                                    {item.question}
                                                </span>
                                                <svg
                                                    className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
                                                    fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" aria-hidden="true"
                                                >
                                                    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
                                                </svg>
                                            </button>
                                            {/* 링크 복사 버튼 (토글과 형제) */}
                                            <button
                                                type="button"
                                                onClick={(e) => copyLink(idx, e)}
                                                className="shrink-0 w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center transition-colors group relative"
                                                title="이 질문 링크 복사"
                                                aria-label="이 질문 링크 복사"
                                            >
                                                {copiedIdx === idx ? (
                                                    <svg className="w-3.5 h-3.5 text-emerald-400" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" aria-hidden="true">
                                                        <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
                                                    </svg>
                                                ) : (
                                                    <svg className="w-3.5 h-3.5 text-slate-400 group-hover:text-indigo-300" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" aria-hidden="true">
                                                        <path strokeLinecap="round" strokeLinejoin="round" d="M13.19 8.688a4.5 4.5 0 0 1 1.242 7.244l-4.5 4.5a4.5 4.5 0 0 1-6.364-6.364l1.757-1.757m13.35-.622 1.757-1.757a4.5 4.5 0 0 0-6.364-6.364l-4.5 4.5a4.5 4.5 0 0 0 1.242 7.244" />
                                                    </svg>
                                                )}
                                            </button>
                                        </div>

                                        {/* 답변 영역 */}
                                        <div
                                            className="grid transition-all duration-200 ease-in-out"
                                            style={{ gridTemplateRows: isOpen ? '1fr' : '0fr' }}
                                        >
                                            <div className="overflow-hidden">
                                                <div className="px-4 pb-4 pt-2 space-y-1.5 border-t border-white/5 bg-slate-950/20">
                                                    {item.answer.map((line, lineIdx) => (
                                                        <p key={lineIdx} className="text-sm text-slate-300 leading-relaxed">
                                                            {line}
                                                        </p>
                                                    ))}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>

                        <div className="border-t border-white/5 pt-4 text-center">
                            <p className="text-xs text-slate-400">
                                여기에 없는 내용이 궁금하시다면 '더보기 → 건의하기'를 통해 편하게 물어보세요!
                            </p>
                        </div>
                    </div>
                </div>
            </div>

            {/* 복사 완료 토스트 */}
            {copiedIdx !== null && (
                <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 animate-fade-in">
                    <div className="bg-slate-800 border border-white/10 text-white text-sm px-4 py-2.5 rounded-xl shadow-2xl flex items-center gap-2">
                        <svg className="w-4 h-4 text-emerald-400" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
                        </svg>
                        Q{copiedIdx + 1} 링크가 복사되었어요!
                    </div>
                </div>
            )}
        </div>
    );
}
