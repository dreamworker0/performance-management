import { useEffect, useState } from 'react';
import { Toaster } from 'react-hot-toast';

/**
 * react-hot-toast 렌더러.
 *
 * ⚠️ 이 컴포넌트가 마운트되지 않으면 앱 전체의 toast.* 호출이 화면에 아무것도 띄우지 않는다.
 * 조용히 실패하기 때문에 눈치채기 어렵다 — 실제로 저장소 이력 내내 <Toaster />가 한 번도
 * 없었고, 그동안 250건 넘는 사용자 메시지(그중 179건이 에러·입력 검증)가 전부 삼켜졌다.
 * 필수 항목을 비운 채 저장을 눌러도 화면이 가만히 있는 상태였다.
 *
 * 두 엔트리에 모두 마운트해야 한다:
 *   - appEntry.tsx  (인증 사용자 — 관리자·직원 화면)
 *   - lightEntry.tsx (비인증 — 랜딩·로그인·신청·약관·FAQ 등 7개 공개 화면도 toast를 쓴다)
 * 마운트 여부는 계약 테스트가 지킨다 (src/__tests__/components/AppToaster.test.tsx).
 *
 * 접근성은 라이브러리가 처리한다 — Toaster 컨테이너에 role="status"·aria-live="polite"가 붙는다.
 */

/**
 * 지금 화면에 적용된 테마를 읽는다.
 *
 * useThemeStore를 보지 않고 <html>의 dark 클래스를 직접 관찰하는 이유:
 * 일부 공개 화면은 useForceLightMode로 저장된 선호와 무관하게 라이트를 강제한다.
 * 클래스가 "실제로 보이는 것"의 단일 진실이라 그쪽을 따른다.
 */
function useIsDarkMode(): boolean {
    const [isDark, setIsDark] = useState(
        () => typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
    );

    useEffect(() => {
        const root = document.documentElement;
        const sync = () => setIsDark(root.classList.contains('dark'));
        sync();

        const observer = new MutationObserver(sync);
        observer.observe(root, { attributes: true, attributeFilter: ['class'] });
        return () => observer.disconnect();
    }, []);

    return isDark;
}

export default function AppToaster() {
    const isDark = useIsDarkMode();

    // 색은 index.css의 surface/semantic 토큰과 같은 값을 쓴다.
    // className이 아니라 style로 주는 이유 — 라이브러리가 기본 배경·글자색을 인라인으로 넣어
    // 클래스로는 덮이지 않는다.
    const base = isDark
        ? { background: '#1e293b', color: '#f1f5f9', border: '1px solid #334155' }   // surface-800 / 100 / 700
        : { background: '#ffffff', color: '#0f172a', border: '1px solid #e2e8f0' };  // white / surface-900 / 200

    return (
        <Toaster
            position="top-right"
            gutter={8}
            // 자체 토스트(ToastProvider)와 같은 자리에 뜨도록 맞춘다 — 두 시스템이 공존하는
            // 동안 알림이 서로 다른 모서리에서 나타나면 어색하다. PWA라 노치 영역도 피한다.
            containerStyle={{
                top: 'calc(1rem + env(safe-area-inset-top, 0px))',
                right: '1rem',
            }}
            toastOptions={{
                duration: 4000,
                style: {
                    ...base,
                    maxWidth: '24rem',
                    fontSize: '0.875rem',
                    fontWeight: 500,
                    borderRadius: '0.5rem',
                    boxShadow: isDark
                        ? '0 10px 15px -3px rgb(0 0 0 / 0.4)'
                        : '0 10px 15px -3px rgb(0 0 0 / 0.1)',
                },
                // 에러는 사용자가 놓치면 안 되므로 더 오래 띄운다.
                error: { duration: 6000, iconTheme: { primary: '#ef4444', secondary: '#ffffff' } },
                success: { iconTheme: { primary: '#22c55e', secondary: '#ffffff' } },
            }}
        />
    );
}
