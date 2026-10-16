import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  // .claude/worktrees·.worktrees는 저장소 안에 놓인 git worktree다. git은 무시하지만
  // eslint는 gitignore를 보지 않아, 빼지 않으면 남의 워크트리 소스까지 검사한다.
  globalIgnores(['dist', 'coverage', 'functions', 'scratch', 'api/dist', 'api/coverage', '.claude/worktrees', '.worktrees']),

  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    rules: {
      // varsIgnorePattern은 "전부 대문자" 상수만 봐준다.
      // 과거 '^[A-Z_]'는 PascalCase 전체(타입·컴포넌트 import 대부분)를 예외로 만들어
      // 미사용 검사가 사실상 꺼져 있었다. 의도적 미사용은 밑줄 접두사(_x)로 표시한다.
      'no-unused-vars': ['error', { varsIgnorePattern: '^(_|[A-Z][A-Z0-9_]*$)' }],
      'no-restricted-globals': ['error',
        { name: 'confirm', message: 'window.confirm 금지 → useConfirm() 훅을 사용하세요.' },
        { name: 'alert', message: 'window.alert 금지 → useToast() 훅을 사용하세요.' },
        { name: 'prompt', message: 'window.prompt 금지 → useConfirm() 또는 커스텀 입력 UI를 사용하세요.' },
      ],
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/preserve-manual-memoization': 'off',
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^(_|[A-Z][A-Z0-9_]*$)', argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-empty-object-type': 'off',
      'no-unused-vars': 'off',
      'no-restricted-globals': ['error',
        { name: 'confirm', message: 'window.confirm 금지 → useConfirm() 훅을 사용하세요.' },
        { name: 'alert', message: 'window.alert 금지 → useToast() 훅을 사용하세요.' },
        { name: 'prompt', message: 'window.prompt 금지 → useConfirm() 또는 커스텀 입력 UI를 사용하세요.' },
      ],
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/preserve-manual-memoization': 'off',
    },
  },
  {
    files: ['scripts/**/*.js', '*.config.js', '*.config.ts'],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    files: ['**/*.test.{js,jsx,ts,tsx}', '**/__tests__/**/*.{js,jsx,ts,tsx}'],
    languageOptions: {
      globals: {
        vi: 'readonly',
        describe: 'readonly',
        it: 'readonly',
        expect: 'readonly',
        beforeEach: 'readonly',
        afterEach: 'readonly',
        beforeAll: 'readonly',
        afterAll: 'readonly',
      },
    },
  },
  // ─────────────────────────────────────────────────────────────────────
  // [GUARD-3] fetch() 직접 호출 금지 — CLAUDE.md 절대 규칙 #6
  // src/components/ 안에서 fetch() 또는 axios() 직접 호출 시 에러.
  // src/lib/api/ 의 apiFetch 래퍼를 통해서만 HTTP 요청할 것.
  // ─────────────────────────────────────────────────────────────────────
  {
    // src/** 전체로 넓힌다. 컴포넌트만 막아 두는 동안 lib/holidayApi.ts가 fetch를 직접
    // 부르고 Firestore도 직접 읽는 상태로 오래 남아 있었다 — 규칙이 닿지 않는 곳이었다.
    // src/lib/api/** 는 예외다. HTTP를 실제로 수행하는 자리이므로 여기서 fetch를 부른다.
    files: ['src/**/*.{ts,tsx}'],
    ignores: [
      // HTTP를 실제로 수행하는 자리.
      'src/lib/api/**/*.{ts,tsx}',
      // public/data/ 의 정적 JSON을 읽는다 — 백엔드 API가 아니라 번들에 딸린 자산이라
      // apiFetch(/api 프리픽스·인증 헤더·캐시 정책)를 태울 대상이 아니다.
      'src/lib/manualSections.ts',
      'src/lib/releaseNotes.ts',
    ],
    rules: {
      // no-restricted-syntax가 아니라 no-restricted-globals를 쓰는 이유:
      // 전자는 AST 이름만 보므로 `const fetch = async () => {...}; fetch();` 처럼
      // 지역 함수를 fetch라고 이름 붙인 코드까지 잡는다(useSettings.ts에서 실제로 그랬다).
      // 후자는 스코프를 보고 진짜 전역 참조일 때만 잡는다.
      'no-restricted-globals': [
        'error',
        {
          name: 'fetch',
          message:
            '[GUARD-3] fetch() 직접 호출 금지 (CLAUDE.md 절대 규칙 #6). ' +
            'src/lib/api/ 의 apiFetch 래퍼를 사용하세요.',
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.object.name='axios']",
          message:
            '[GUARD-3] axios() 직접 호출 금지 (CLAUDE.md 절대 규칙 #6). ' +
            'src/lib/api/ 의 apiFetch 래퍼를 사용하세요.',
        },
      ],
    },
  },
  // ─────────────────────────────────────────────────────────────────────
  // [GUARD-4] 프론트 전체에서 Firestore import 금지 — CLAUDE.md 절대 규칙 #7
  // 2026-10-16 Firestore 종결 A5 로 화면은 Firestore 를 더는 읽지 않는다(SDK·lib/firestore 삭제).
  // 다시 들이면 로그인 사용자가 매 세션 받던 firebase-db 청크(gzip 약 146KB)가 되살아난다.
  // 서버 미러(organizations 등)는 API·Functions 가 admin SDK 로 다룬다.
  // ─────────────────────────────────────────────────────────────────────
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/__tests__/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'firebase/firestore',
              message:
                '[GUARD-4] 프론트에서 firebase/firestore import 금지 (CLAUDE.md 절대 규칙 #7, ' +
                '2026-10-16 Firestore 종결 A5). 데이터는 src/lib/api/ 의 Cloud Run API 를 쓰세요.',
            },
          ],
        },
      ],
    },
  },
])
