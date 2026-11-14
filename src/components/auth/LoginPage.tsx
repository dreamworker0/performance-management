import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { signInWithGoogle } from '../../lib/auth';
import { forgetPostLoginPath } from '../../lib/postLoginRedirect';
import useForceLightMode from '../../hooks/useForceLightMode';
import SEOHead from '../common/SEOHead';

export default function LoginPage() {
    useForceLightMode();
    const navigate = useNavigate();
    // 기관 사용 신청을 누르고 왔다면(ApplyLoginRedirect) 로그인이 먼저인 이유를 알려 준다.
    const fromApply = (useLocation().state as { from?: string } | null)?.from === 'apply';
    // 신청에서 넘어오지 않았다면 남아 있던 복귀 경로를 버린다 — 직원 로그인이 신청서로 새지 않게.
    useEffect(() => {
        if (!fromApply) forgetPostLoginPath();
    }, [fromApply]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    const handleGoogleLogin = async () => {
        setLoading(true);
        setError('');
        try {
            await signInWithGoogle();
            // App.jsx에서 역할에 따라 자동 라우팅됨
        } catch (err: unknown) {
            const firebaseErr = err as { code?: string; message?: string };
            if (firebaseErr.code === 'auth/user-disabled') {
                setError('계정이 비활성화되었습니다. 기관 관리자에게 문의하세요.');
            } else if (
                firebaseErr.code === 'auth/invalid-credential' || 
                firebaseErr.message?.toLowerCase().includes('malformed response')
            ) {
                setError('시크릿 모드 또는 광고 차단기(AdBlock) 등으로 인해 Google 인증 세션이 차단되었습니다. 일반 크롬 창에서 시도하거나 브라우저 설정에서 "서드파티 쿠키 허용"을 켜주세요.');
            } else {
                setError('로그인에 실패했습니다. 다시 시도해주세요.');
            }
            console.error('Google 로그인 실패:', firebaseErr.code, firebaseErr.message, err);
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="min-h-dvh flex flex-col items-center justify-center bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 px-4">
            <SEOHead
                title="로그인"
                description="Google 계정으로 사회복지 실적관리 프로그램에 로그인하세요."
                path="/login"
            />
            {/* 배경 장식 */}
            <div className="absolute inset-0 overflow-hidden pointer-events-none">
                <div className="absolute -top-40 -right-40 w-96 h-96 bg-indigo-500/10 rounded-full blur-3xl" />
                <div className="absolute top-1/3 left-1/4 w-80 h-80 bg-violet-600/10 rounded-full blur-3xl" />
                <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-slate-400/5 rounded-full blur-3xl" />
            </div>

            <div className="relative w-full max-w-sm animate-scale-in">
                {/* 첫 페이지로 돌아가기 */}
                <button
                    onClick={() => navigate('/')}
                    className="flex items-center gap-1.5 text-indigo-300/80 hover:text-indigo-200 text-sm mb-4 transition-colors group"
                >
                    <svg className="w-4 h-4 transition-transform group-hover:-translate-x-0.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
                    </svg>
                    첫 페이지로
                </button>

                {/* 로고 / 아이콘 영역 */}
                <div className="text-center mb-8">
                    <div className="w-20 h-20 mx-auto mb-4 bg-white/10 dark:bg-surface-800/10 backdrop-blur-md rounded-2xl flex items-center justify-center border border-white/20">
                        <svg className="w-10 h-10 text-indigo-300" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5A3.375 3.375 0 0 0 10.125 2.25H3.75A1.5 1.5 0 0 0 2.25 3.75v16.5A1.5 1.5 0 0 0 3.75 22h16.5a1.5 1.5 0 0 0 1.5-1.5V14.25Z" />
                            <path strokeLinecap="round" strokeLinejoin="round" d="m9.75 14.25 2.25 2.25 5.25-5.25" />
                        </svg>
                    </div>
                    <h1 className="text-3xl font-bold text-white mb-2">실적관리 프로그램</h1>
                    <p className="text-indigo-200 text-sm">사회복지관·비영리단체를 위한 스마트 실적 관리</p>
                </div>

                {/* 로그인 카드 */}
                <div className="bg-slate-900/60 border border-white/5 backdrop-blur-md rounded-2xl shadow-2xl p-6 space-y-6">
                    <div className="text-center">
                        <h2 className="text-lg font-semibold text-white mb-1">시작하기</h2>
                        <p className="text-sm text-indigo-200/70">Google 계정으로 로그인하세요</p>
                    </div>

                    {fromApply && (
                        <p className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-indigo-100">
                            기관 사용 신청서는 로그인한 뒤 작성할 수 있습니다. 로그인하면 신청서로 바로 이동합니다.
                        </p>
                    )}

                    {error && (
                        <div role="alert" className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/40 rounded-xl px-4 py-3 text-sm text-red-600 dark:text-red-400 animate-slide-down">
                            {error}
                        </div>
                    )}

                    <button
                        onClick={handleGoogleLogin}
                        disabled={loading}
                        className="w-full flex items-center justify-center gap-3 px-4 py-3 bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-600 rounded-xl font-medium text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:bg-surface-800 hover:shadow-md transition-all duration-200 disabled:opacity-50 active:scale-[0.98]"
                    >
                        {loading ? (
                            <div className="w-5 h-5 spinner" />
                        ) : (
                            <svg className="w-5 h-5" viewBox="0 0 24 24">
                                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" />
                                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                            </svg>
                        )}
                        {loading ? '로그인 중...' : 'Google로 로그인'}
                    </button>
                </div>

                <p className="text-center text-slate-400 text-xs mt-6 space-x-2">
                    <a href="/terms" className="hover:text-white underline underline-offset-2 transition-colors">이용약관</a>
                    <span className="text-slate-700">|</span>
                    <a href="/privacy" className="hover:text-white underline underline-offset-2 transition-colors">개인정보 처리방침</a>
                    <span className="text-slate-700">|</span>
                    <a href="/release-notes" className="hover:text-white underline underline-offset-2 transition-colors">업데이트 소식</a>
                    <span className="text-slate-700">|</span>
                    <a href="/faq" className="hover:text-white underline underline-offset-2 transition-colors">자주 하는 질문</a>
                </p>

                <p className="text-center text-slate-400 text-xs mt-2">
                    © 2026 사회복지 실적관리 프로그램. All rights reserved.
                </p>
            </div>
        </div>
    );
}
