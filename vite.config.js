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
      includeAssets: ['icons/icon-512.svg', 'icons/icon-192.png', 'icons/icon-512.png'],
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
      '/api/holiday': {
        target: 'https://apis.data.go.kr',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/holiday/, '/B090041/openapi/service/SpcdeInfoService'),
      },

      // 백엔드 API (api/ 디렉토리, Cloud Run으로 배포 예정) — 개발용 프록시
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
    },
  },
  build: {
    reportCompressedSize: true,
    chunkSizeWarningLimit: 500,
    rollupOptions: {
      output: {
        manualChunks: {
          'firebase-auth': ['firebase/app', 'firebase/auth'],
          'firebase-db': ['firebase/firestore', 'firebase/storage'],
          'firebase-ext': ['firebase/functions', 'firebase/app-check'],
          'firebase-messaging': ['firebase/messaging'],
          'firebase-analytics': ['firebase/analytics'],
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          'xlsx': ['xlsx'],
          'sentry': ['@sentry/react'],
          'date-fns': ['date-fns'],
          'recharts': ['recharts'],
          'leaflet': ['leaflet'],
          'image-compression': ['browser-image-compression'],
        },
      },
    },
  },
})
