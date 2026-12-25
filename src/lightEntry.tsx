/**
 * lightEntry — 비인증 사용자용 경량 엔트리포인트
 *
 * main.tsx에서 Firebase Auth 상태 확인 후 비인증 사용자일 때 동적 import됨.
 * AuthProvider, Firestore 리스너, Sentry 등 무거운 모듈을 제외하고
 * LandingPage, LoginPage와 약관·FAQ 등 공개 화면만 포함. 기관 신청(/apply)은 로그인 뒤에 연다.
 *
 * 로그인 성공 시 window.location.reload()로 전체 앱(appEntry)으로 전환.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from './lib/firebaseAuth';
import { consumePostLoginPath } from './lib/postLoginRedirect';

import { lazyWithRetry } from './lib/lazyWithRetry';
import { Suspense } from 'react';

const LandingPage = lazyWithRetry(() => import('./components/auth/LandingPage'));
const LoginPage = lazyWithRetry(() => import('./components/auth/LoginPage'));
// 신청 API는 로그인 토큰을 요구한다 — 비로그인 /apply는 신청서 대신 로그인으로 보낸다.
const ApplyLoginRedirect = lazyWithRetry(() => import('./components/auth/ApplyLoginRedirect'));
const TermsPage = lazyWithRetry(() => import('./components/auth/TermsPage'));
const PrivacyPage = lazyWithRetry(() => import('./components/auth/PrivacyPage'));
const Privacy20260728 = lazyWithRetry(() => import('./components/auth/privacyArchive/Privacy20260728'));
const Privacy20261012 = lazyWithRetry(() => import('./components/auth/privacyArchive/Privacy20261012'));
const ReleaseNotesPage = lazyWithRetry(() => import('./components/auth/ReleaseNotesPage'));
const FAQPage = lazyWithRetry(() => import('./components/auth/FAQPage'));
// 토스트 렌더러는 지연 로드하지 않는다 — 렌더 전에 발생한 toast 호출을 놓친다.
import AppToaster from './components/common/AppToaster';
// 공통 ErrorBoundary는 Sentry를 끌어온다 — 경량 엔트리에는 보고 없는 경계를 쓴다.
import LightErrorBoundary from './components/common/LightErrorBoundary';

const InstallPrompt = lazyWithRetry(() => import('./components/common/InstallPrompt'));
const IOSInstallPrompt = lazyWithRetry(() => import('./components/common/IOSInstallPrompt'));

export function renderLightApp() {
    const rootEl = document.getElementById('root')!;

    const lightRoot = createRoot(rootEl);

    // 로그인 성공 감지 → 전체 앱으로 전환
    const unsubscribe = onAuthStateChanged(auth, (user) => {
        if (user && !user.isAnonymous) {
            unsubscribe();
            // 신청서를 열다 로그인하러 왔다면 그 신청서로 돌아간다(기본은 /login → /invite).
            const next = consumePostLoginPath(window.location.pathname);
            if (next) window.history.replaceState({}, '', next);
            // 전체 앱으로 전환 (appEntry 로드)
            import('./appEntry').then(({ renderFullApp }) => {
                // React 공식 unmount로 안전하게 DOM 정리 (innerHTML 직접 조작 금지)
                lightRoot.unmount();
                renderFullApp();
            });
        }
    });

    lightRoot.render(
        <StrictMode>
            <BrowserRouter>
                <LightErrorBoundary>
                <div className="flex flex-col min-h-dvh">
                    <AppToaster />
                    <Suspense fallback={null}>
                        <IOSInstallPrompt />
                    </Suspense>
                    <Suspense fallback={<div className="flex items-center justify-center min-h-dvh"><div className="w-8 h-8 spinner" /></div>}>
                        <Routes>
                            <Route path="/" element={<LandingPage />} />
                            <Route path="/login" element={<LoginPage />} />
                            <Route path="/apply" element={<ApplyLoginRedirect />} />
                            <Route path="/terms" element={<TermsPage />} />
                            <Route path="/privacy" element={<PrivacyPage />} />
                            <Route path="/privacy/2026-07-28" element={<Privacy20260728 />} />
                            <Route path="/privacy/2026-10-12" element={<Privacy20261012 />} />
                            <Route path="/release-notes" element={<ReleaseNotesPage />} />
                            <Route path="/faq" element={<FAQPage />} />
                            <Route path="*" element={<Navigate to="/" replace />} />
                        </Routes>
                    </Suspense>
                    <Suspense fallback={null}>
                        <InstallPrompt />
                    </Suspense>
                </div>
                </LightErrorBoundary>
            </BrowserRouter>
        </StrictMode>,
    );
}
