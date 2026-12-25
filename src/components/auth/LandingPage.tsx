/**
 * LandingPage — 서비스 소개 (비로그인 첫 화면)
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import useForceLightMode from '../../hooks/useForceLightMode';
import SEOHead from '../common/SEOHead';
import PublicNav from '../common/PublicNav';
import PublicFeedbackModal from '../common/PublicFeedbackModal';

interface Feature {
    icon: string;
    title: string;
    desc: string;
}

const FEATURES: Feature[] = [
    {
        icon: '🤖',
        title: '스마트 실적 입력',
        desc: 'PC와 모바일 어디서든 터치 몇 번으로 손쉽게 사업 실적을 등록하세요. 현장 활동 후 복귀 중에도 간편하게.',
    },
    {
        icon: '👥',
        title: '이용자 및 대상자 관리',
        desc: '대상자 프로필, 상담 기록, 프로그램 참여 이력을 통합 관리하여 복지 서비스 제공의 연속성을 완벽히 보장합니다.',
    },
    {
        icon: '📋',
        title: '사업 구조 및 출석부 관리',
        desc: '관·항·목 사업 구조를 한눈에 파악하고, 사업별 등록 명단과 출석부까지 한 곳에서 관리하세요. 출석 체크만으로 실적이 일괄 등록됩니다.',
    },
    {
        icon: '📊',
        title: '통계 보고서 자동 출력',
        desc: '사회복지시설평가 및 보건복지부 제출 기준에 최적화된 고급 통계 분석 리포트를 PDF와 Excel로 즉시 다운로드하세요.',
    },
    {
        icon: '🔒',
        title: '철저한 보안 및 데이터 격리',
        desc: '구글 클라우드 기반의 강력한 암호화로 기관 간 데이터를 완벽히 격리하며, 매일 밤 소중한 자료를 안전하게 백업합니다.',
    },
    {
        icon: '📱',
        title: '현장 친화적 오프라인 지원',
        desc: '지하 주차장이나 인터넷이 불안정한 외딴 지역에서도 걱정 마세요. 새 실적과 출석을 기기에 임시 보관했다가, 인터넷이 연결되면 서버로 보낼 수 있습니다.',
    },
];

interface Step {
    num: string;
    title: string;
    desc: string;
}

const STEPS: Step[] = [
    {
        num: '1',
        title: '도입 신청',
        desc: '간단한 기관 정보와 증빙서류 사본 한 장이면 AI가 즉시 심사 및 승인하여 30일 무료 체험을 시작합니다.',
    },
    {
        num: '2',
        title: '직원 초대',
        desc: '생성된 고유 코드가 담긴 카톡/이메일 링크로 부서원들을 초대하세요. 구글 계정 연동으로 1초 만에 합류.',
    },
    {
        num: '3',
        title: '스마트 실적 관리',
        desc: '사업 실적을 모바일로 빠르게 등록하고, 연말 감사와 평가에 필요한 맞춤형 보고서를 자동으로 생성해 보세요.',
    },
];

interface SubFeature {
    icon: string;
    label: string;
}

const SUB_FEATURES: SubFeature[] = [
    { icon: '⭐', label: '실시간 보고서 자동 완성' },
    { icon: '📆', label: '출석부 일괄 실적 등록' },
    { icon: '🔔', label: '업무 알림' },
    { icon: '📴', label: '오프라인 지원' },
    { icon: '🌙', label: '다크 모드 제공' },
    { icon: '🔠', label: '시인성 높은 큰 글씨' },
    { icon: '🔒', label: '기관별 독립 테넌트' },
    { icon: '💾', label: '매일 밤 구글 클라우드 자동 백업' },
    { icon: '📖', label: '체계적인 매뉴얼 및 가이드' },
    { icon: '💬', label: '일대일 도입 상담 지원' },
];

interface PricePlan {
    name: string;
    price: string;
    period: string;
    desc: string;
    features: string[];
    isPopular?: boolean;
    btnText: string;
}

const PRICE_PLANS: PricePlan[] = [
    {
        name: 'Starter (베이직)',
        price: '29,000원',
        period: '/월',
        desc: '기본적인 실적 입력 및 통계가 필요한 소규모 사회복지 시설에 적합합니다.',
        features: [
            '등록 직원 수 최대 5명',
            '프로그램 실적 무제한 입력',
            '기본 Excel 실적 보고서 출력',
            '구글 클라우드 백업 데이터 보존',
            '모바일 PWA 앱 완벽 지원',
        ],
        btnText: '무료 체험 신청',
    },
    {
        name: 'Professional (프로)',
        price: '59,000원',
        period: '/월',
        desc: '효율적인 다수 직원 협업과 시설 평가 대비 보고서 자동화가 필요한 복지관에 추천합니다.',
        features: [
            '등록 직원 수 무제한',
            '프로그램 실적 무제한 입력',
            'PDF/Excel 보고서 즉시 다운로드',
            '고급 통계 분석 리포트',
            'AI 비영리 증빙 서류 자동 분석',
            '우선 순위 1:1 고객 문의 지원',
        ],
        isPopular: true,
        btnText: '인기 플랜 무료 체험',
    },
    {
        name: 'Enterprise (엔터프라이즈)',
        price: '도입 문의',
        period: '',
        desc: '여러 산하 복지 시설을 통합 관리하고 커스텀 데이터 마이그레이션이 필요한 대형 복지 법인 전용 플랜입니다.',
        features: [
            '다수 산하 시설 통합 모니터링',
            '기존 데이터 이관(마이그레이션) 지원',
            '기관 전용 도메인 및 클라우드 인프라 구축',
            '업무 프로세스 맞춤형 기능 커스텀 개발',
            'SLA 기준 전담 기술 책임자 배정',
        ],
        btnText: '솔루션 도입 상담',
    },
];

export default function LandingPage() {
    const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);
    useForceLightMode();
    const navigate = useNavigate();

    return (
        <div className="min-h-dvh flex flex-col bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white font-sans">
            <SEOHead
                title="사회복지 실적관리 프로그램 - 스마트 비영리 솔루션"
                description="프로그램(사업) 관리, 이용자 관리, 실적 등록, 통계 및 보고서 출력까지. 사회복지관·비영리단체를 위한 스마트 실적관리 프로그램."
                path="/"
                isHome
            />
            {/* 프리미엄 배경 장식 */}
            <div className="absolute inset-0 overflow-hidden pointer-events-none">
                <div className="absolute -top-40 -right-40 w-96 h-96 bg-indigo-500/10 rounded-full blur-3xl" />
                <div className="absolute top-1/3 left-1/4 w-80 h-80 bg-violet-600/10 rounded-full blur-3xl" />
                <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-slate-400/5 rounded-full blur-3xl" />
            </div>

            {/* ─── 상단 네비게이션 ─── */}
            <PublicNav variant="overlay" />

            {/* ─── 히어로 ─── */}
            <header className="relative flex-1 flex flex-col items-center justify-center text-center px-4 py-20 sm:py-28 max-w-4xl mx-auto">
                <div className="w-20 h-20 mx-auto mb-8 bg-white/10 dark:bg-surface-800/10 backdrop-blur-md rounded-2xl flex items-center justify-center border border-white/20 animate-scale-in" aria-hidden="true">
                    <svg className="w-10 h-10 text-indigo-300" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5A3.375 3.375 0 0 0 10.125 2.25H3.75A1.5 1.5 0 0 0 2.25 3.75v16.5A1.5 1.5 0 0 0 3.75 22h16.5a1.5 1.5 0 0 0 1.5-1.5V14.25Z" />
                        <path strokeLinecap="round" strokeLinejoin="round" d="m9.75 14.25 2.25 2.25 5.25-5.25" />
                    </svg>
                </div>

                <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight mb-4 animate-fade-in text-white leading-tight">
                    사회복지 실적관리 프로그램
                </h1>
                <p className="text-indigo-200 text-lg sm:text-xl font-medium max-w-xl mb-4 animate-fade-in">
                    사회복지시설·비영리단체 전용 스마트 솔루션
                </p>
                <p className="text-slate-400 text-sm sm:text-base max-w-2xl mb-10 animate-fade-in leading-relaxed">
                    번거로운 수작업 엑셀 입력과 관리 감사 대비 스트레스는 이제 그만.<br />
                    사업 실적 등록부터 대상자 관리, 통계 보고서 자동 출력까지 하나로 해결하세요.
                </p>

                <div className="flex flex-col sm:flex-row gap-4 w-full max-w-md animate-fade-in">
                    <button
                        onClick={() => navigate('/apply')}
                        className="flex-1 btn py-3.5 bg-indigo-600 dark:bg-indigo-700 text-white font-bold hover:bg-indigo-500 rounded-xl shadow-lg hover:shadow-indigo-500/20 transition-all duration-200 active:scale-[0.98]"
                    >
                        도입 신청 (30일 무료 체험)
                    </button>
                    <button
                        onClick={() => navigate('/login')}
                        className="flex-1 btn py-3.5 bg-white/10 backdrop-blur-sm text-white border border-white/15 hover:bg-white/20 rounded-xl transition-all duration-200 active:scale-[0.98]"
                    >
                        직원 로그인
                    </button>
                </div>

                <div className="mt-6 flex flex-col items-center gap-2">
                    <div className="flex flex-wrap items-center justify-center gap-3 text-xs">
                        <span className="text-indigo-300/80">✨ 신규 가입 시 30일간 전 기능 무료 체험</span>
                        <span className="text-slate-600 hidden sm:inline">|</span>
                        <button
                            onClick={() => navigate('/faq#how-to-install-app')}
                            className="text-indigo-300/90 hover:text-indigo-200 underline underline-offset-4 font-semibold flex items-center gap-0.5"
                        >
                            📲 모바일 앱/PC 프로그램 설치하기
                        </button>
                    </div>
                    <button 
                        onClick={() => setIsFeedbackModalOpen(true)}
                        className="text-slate-400 hover:text-white text-sm underline underline-offset-4 transition-colors duration-150 mt-1"
                    >
                        도입 및 견적 문의하기
                    </button>
                </div>
            </header>

            {/* ─── 3단계로 시작하세요 ─── */}
            <section className="relative bg-slate-900/60 backdrop-blur-sm border-y border-white/5 px-4 py-16 sm:py-20">
                <div className="max-w-4xl mx-auto">
                    <h2 className="text-2xl sm:text-3xl font-bold text-center mb-12">단 3단계면 편리한 관리가 시작됩니다</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-8">
                        {STEPS.map((s) => (
                            <div key={s.num} className="text-center bg-white/5 border border-white/5 rounded-2xl p-6 transition-all duration-200 hover:-translate-y-1">
                                <div className="w-12 h-12 mx-auto mb-4 bg-indigo-600/30 text-indigo-300 rounded-full flex items-center justify-center text-xl font-extrabold border border-indigo-500/20">
                                    {s.num}
                                </div>
                                <h3 className="text-lg font-bold mb-3">{s.title}</h3>
                                <p className="text-slate-400 text-sm leading-relaxed">{s.desc}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* ─── 사용법 영상 ─── */}
            <section className="relative bg-slate-950/40 px-4 py-16 sm:py-20">
                <div className="max-w-3xl mx-auto text-center">
                    <h2 className="text-2xl sm:text-3xl font-bold mb-3">📺 1분 만에 훑어보는 주요 기능</h2>
                    <p className="text-slate-400 text-sm sm:text-base mb-8 max-w-md mx-auto">
                        동영상을 통해 얼마나 쉽고 직관적으로 설계되었는지 직접 확인해 보세요.
                    </p>
                    <div className="relative w-full overflow-hidden rounded-2xl border border-white/10 shadow-2xl" style={{ paddingBottom: '56.25%' }}>
                        <iframe
                            className="absolute top-0 left-0 w-full h-full"
                            src="https://www.youtube.com/embed/XdT5Wm_pd3s?rel=0&modestbranding=1"
                            title="실적관리 프로그램 소개"
                            loading="lazy"
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                            referrerPolicy="strict-origin-when-cross-origin"
                            allowFullScreen
                        />
                    </div>
                </div>
            </section>

            {/* ─── 주요 기능 ─── */}
            <section className="relative bg-white dark:bg-surface-900 text-surface-900 dark:text-surface-100 border-t border-surface-200 dark:border-surface-800 px-4 py-20 sm:py-24">
                <div className="max-w-4xl mx-auto">
                    <h2 className="text-2xl sm:text-3xl font-extrabold text-center mb-4 text-slate-900 dark:text-white">실무자의 생산성을 극대화하는 혁신 기능</h2>
                    <p className="text-center text-slate-500 dark:text-slate-400 text-sm sm:text-base mb-12 max-w-md mx-auto">
                        사회복지 현장에 맞춘 설계로 가치 있는 서비스 제공에만 온전히 집중하세요.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                        {FEATURES.map((f) => (
                            <div
                                key={f.title}
                                className="bg-slate-50 dark:bg-surface-800 border border-slate-100 dark:border-surface-700 rounded-2xl p-6 text-center hover:shadow-xl transition-all duration-200 hover:-translate-y-1"
                            >
                                <div className="text-4xl mb-4">{f.icon}</div>
                                <h3 className="text-lg font-bold mb-2 text-slate-800 dark:text-white">{f.title}</h3>
                                <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">{f.desc}</p>
                            </div>
                        ))}
                    </div>

                    {/* 부가 기능 칩 */}
                    <div className="flex flex-wrap justify-center gap-3 mt-12">
                        {SUB_FEATURES.map((s) => (
                            <span
                                key={s.label}
                                className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 rounded-full text-xs font-semibold border border-indigo-100/40 dark:border-indigo-900/30"
                            >
                                {s.icon} {s.label}
                            </span>
                        ))}
                    </div>
                </div>
            </section>

            {/* ─── 요금 정책 (PRICING) ─── */}
            <section className="relative bg-slate-950 border-t border-white/5 px-4 py-20 sm:py-24 text-white">
                <div className="max-w-5xl mx-auto">
                    <h2 className="text-2xl sm:text-3xl font-extrabold text-center mb-4">기관 사정에 꼭 맞춘 합리적인 요금 플랜</h2>
                    <p className="text-center text-slate-400 text-sm sm:text-base mb-14 max-w-md mx-auto">
                        30일 무료 체험 이후 소속 기관의 성격과 규모에 맞는 요금제를 선택해 보세요.
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                        {PRICE_PLANS.map((plan) => (
                            <div
                                key={plan.name}
                                className={`relative rounded-3xl p-8 border flex flex-col justify-between transition-all duration-200 ${
                                    plan.isPopular
                                        ? 'bg-slate-900 border-indigo-500 shadow-indigo-500/10 shadow-2xl scale-[1.03] z-10'
                                        : 'bg-slate-900/50 border-white/10'
                                }`}
                            >
                                {plan.isPopular && (
                                    <span className="absolute -top-4 left-1/2 -translate-x-1/2 px-4 py-1 bg-indigo-600 text-white rounded-full text-xs font-bold uppercase tracking-wider">
                                        가장 추천
                                    </span>
                                )}
                                <div>
                                    <h3 className="text-lg font-bold text-slate-200 mb-2">{plan.name}</h3>
                                    <p className="text-xs text-slate-400 mb-6 leading-relaxed min-h-[36px]">{plan.desc}</p>
                                    <div className="flex items-baseline mb-6 border-b border-white/5 pb-6">
                                        <span className="text-3xl font-extrabold">{plan.price}</span>
                                        <span className="text-sm text-slate-400 ml-1">{plan.period}</span>
                                    </div>
                                    <ul className="space-y-3 mb-8 text-sm text-slate-300">
                                        {plan.features.map((f, idx) => (
                                            <li key={idx} className="flex items-center gap-2">
                                                <svg className="w-4 h-4 text-indigo-400 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                                                    <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
                                                </svg>
                                                <span>{f}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                                <button
                                    onClick={() => navigate(plan.name.includes('Enterprise') ? '/apply' : '/apply')}
                                    className={`w-full py-3 rounded-xl font-bold text-sm transition-colors duration-150 ${
                                        plan.isPopular
                                            ? 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg'
                                            : 'bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10'
                                    }`}
                                >
                                    {plan.btnText}
                                </button>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* ─── 대상 안내 ─── */}
            <section className="relative bg-slate-900 border-t border-white/5 px-4 py-16 sm:py-20">
                <div className="max-w-2xl mx-auto text-center">
                    <h2 className="text-xl sm:text-2xl font-bold mb-4">누가 신청하고 사용할 수 있나요?</h2>
                    <p className="text-slate-400 text-sm sm:text-base leading-relaxed mb-8">
                        사회복지시설(종합사회복지관, 지역아동센터, 노인복지관 등) 및<br />
                        <strong>고유번호증 또는 사업자등록증을 보유한 모든 비영리단체</strong>라면 편리하게 가입하여 사용하실 수 있습니다.
                    </p>
                    <div className="inline-flex items-center gap-2 bg-indigo-950/60 border border-indigo-900/40 text-indigo-300 rounded-2xl px-5 py-3 text-xs sm:text-sm">
                        <span>💡</span>
                        <span>체험 신청 시 기관 고유번호증 또는 사업자등록증 업로드가 필요합니다.</span>
                    </div>
                </div>
            </section>

            {/* ─── CTA ─── */}
            <section className="relative bg-gradient-to-br from-indigo-900 to-violet-950 text-white px-4 py-16 sm:py-20 text-center">
                <h2 className="text-2xl sm:text-3xl font-extrabold mb-3">지금 바로 스마트한 실적 관리를 시작해 보세요</h2>
                <p className="text-indigo-200 text-sm sm:text-base mb-8 max-w-md mx-auto">신청 즉시 30일간 무료 체험 권한이 부여되며, 영업일 기준 1일 내 정식 검증이 완료됩니다.</p>
                <button
                    onClick={() => navigate('/apply')}
                    className="btn px-8 py-3.5 bg-white text-indigo-900 font-extrabold hover:bg-indigo-50 rounded-xl shadow-2xl transition-all duration-200 hover:scale-[1.02]"
                >
                    30일 무료 체험 시작하기
                </button>
            </section>

            {/* ─── 푸터 ─── */}
            <footer className="relative bg-slate-950 text-slate-400 border-t border-white/5 text-center text-xs px-4 py-8 space-y-3" role="contentinfo">
                <nav className="space-x-3" aria-label="법적 고지">
                    <a href="/terms" className="hover:text-slate-300 underline underline-offset-2 transition-colors duration-150">이용약관</a>
                    <span className="text-slate-800" aria-hidden="true">|</span>
                    <a href="/privacy" className="hover:text-slate-300 underline underline-offset-2 transition-colors duration-150">개인정보 처리방침</a>
                </nav>
                <p>© 2026 사회복지 실적관리 프로그램. All rights reserved.</p>
            </footer>
            {/* 피드백(문의하기) 모달 */}
            <PublicFeedbackModal 
                isOpen={isFeedbackModalOpen} 
                onClose={() => setIsFeedbackModalOpen(false)} 
            />
        </div>
    );
}
