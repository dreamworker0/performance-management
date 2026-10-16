import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { fileURLToPath } from 'url'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

// https://vite.dev/config/
export default defineConfig({
  resolve: {
    alias: {
      '@': __dirname + 'src',
      'xlsx': 'xlsx/dist/xlsx.mini.min.js',
    },
  },
  plugins: [
    tailwindcss(),
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'favicon.ico',
        'icons/favicon-16.png',
        'icons/favicon-32.png',
        'icons/icon-180.png',
        'icons/icon-512.svg',
        'icons/safari-pinned-tab.svg',
        'icons/icon-maskable-512.png',
      ],
      manifest: false, // public/manifest.json 직접 사용
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,webp}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        rollupFormat: 'es',
      },
    }),
  ],
  server: {
    // Firebase signInWithPopup 가 팝업의 window.closed 를 폴링하는데,
    // COOP 기본값이 same-origin 으로 동작하면 차단되어 콘솔 경고가 발생한다.
    // 팝업 통신은 허용하면서 다른 origin의 직접 참조는 막는 표준 설정.
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    },
    proxy: {
      // 공휴일도 로컬 API(/api/holidays)로 간다 — 예전 '/api/holiday' → data.go.kr 직통 프록시는
      // 2026-10-16 지웠다. 접두어 매칭이라 남겨 두면 '/api/holidays' 까지 data.go.kr 로 새 나간다.
      // 백엔드 API (api/ 디렉토리, Cloud Run으로 배포 예정) — 개발용 프록시
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
    },
  },
  build: {
    reportCompressedSize: true,
    // 상위 4청크(firebase-db·recharts·react-vendor·xlsx)가 500KB를 상시 넘겨 경고가
    // 매 빌드마다 떴다. 늘 떠 있는 경고는 아무도 읽지 않아 진짜 회귀를 놓치게 만든다.
    // 실제 번들 예산은 scripts/check-bundle-size.ts가 초기 페이로드 기준으로 지킨다 —
    // 이 값은 그 게이트가 아니라 빌드 로그의 잡음 기준선일 뿐이다.
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        // vite 8(Rolldown)은 객체 형태 manualChunks를 지원하지 않아 함수 형태로 변환.
        // node_modules 경로 기준으로 벤더를 청크에 매핑한다.
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('/firebase/app') || id.includes('/firebase/auth') || id.includes('/@firebase/auth') || id.includes('/@firebase/app')) return 'firebase-auth';
          // 2026-10-16 Firestore 종결 A5 이후 이 청크에는 storage 만 남는다(gzip 약 153KB → 8KB).
          // firestore 경로는 다시 들어와도 같은 청크로 묶이도록 남겨 둔다 — 들이는 것 자체는 ESLint GUARD-4 가 막는다.
          if (id.includes('/firebase/firestore') || id.includes('/firebase/storage') || id.includes('/@firebase/firestore') || id.includes('/@firebase/storage')) return 'firebase-db';
          if (id.includes('/firebase/functions') || id.includes('/firebase/app-check') || id.includes('/@firebase/functions') || id.includes('/@firebase/app-check')) return 'firebase-ext';
          if (id.includes('/firebase/messaging') || id.includes('/@firebase/messaging')) return 'firebase-messaging';
          // firebase/analytics는 manualChunks로 고정하지 않는다 — 전용 청크로 묶으면
          // 그 청크가 엔트리의 정적 그래프에 걸려 index.html의 modulepreload에 올라간다.
          // lib/firebase.ts가 동적 import로 미뤄 둔 의도가 무력화되고, 첫 페인트에
          // analytics(gzip 약 15KB)를 그대로 받아 오게 된다. 자동 분할에 맡긴다.
          // @sentry 를 react 규칙보다 **먼저** 본다.
          // '/react/' 는 node_modules/@sentry/react/ 경로에도 걸린다. 순서가 뒤였을 때
          // @sentry/react 가 react-vendor 로 들어갔고, react-vendor 는 엔트리가 정적으로
          // 의존하는 청크라 첫 화면 modulepreload 에 올라온다 — 늦게 초기화하려고
          // appEntry 에서 동적 import 해 둔 Sentry 가 부팅에 실려 오고 있었다.
          if (id.includes('/@sentry')) return 'sentry';
          // react 계열은 node_modules 직하 경로로 좁혀 잡는다. '/react/' 같은 느슨한
          // 조각은 스코프 패키지(@sentry/react·@testing-library/react…)를 함께 삼킨다.
          if (
            id.includes('node_modules/react/')
            || id.includes('node_modules/react-dom/')
            || id.includes('node_modules/scheduler/')
            || id.includes('node_modules/react-router/')
            || id.includes('node_modules/react-router-dom/')
          ) return 'react-vendor';
          if (id.includes('/xlsx/')) return 'xlsx';
          if (id.includes('/date-fns/')) return 'date-fns';
          if (id.includes('/recharts/') || id.includes('/d3-') || id.includes('/victory-vendor/')) return 'recharts';
          if (id.includes('/leaflet/')) return 'leaflet';
          if (id.includes('/browser-image-compression/')) return 'image-compression';
        },
      },
    },
  },
})
