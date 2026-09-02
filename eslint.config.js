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
    files: ['src/components/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.name='fetch']",
          message:
            '[GUARD-3] 컴포넌트에서 fetch() 직접 호출 금지 (CLAUDE.md 절대 규칙 #6). ' +
            'src/lib/api/ 의 apiFetch 래퍼를 사용하세요.',
        },
        {
          selector: "CallExpression[callee.object.name='axios']",
          message:
            '[GUARD-3] 컴포넌트에서 axios() 직접 호출 금지 (CLAUDE.md 절대 규칙 #6). ' +
            'src/lib/api/ 의 apiFetch 래퍼를 사용하세요.',
        },
      ],
    },
  },
  // @eslint/js 10이 recommended에 추가한 규칙. 취지는 옳지만 지금은 만족시킬 수 없다:
  // 규칙이 요구하는 `new Error(msg, { cause })`의 ErrorOptions 타입은 lib ES2022부터
  // 제공되는데 tsconfig.json은 target ES2020이고 lib를 따로 지정하지 않는다.
  // tsconfig의 target/lib를 올릴 때 이 블록을 지우고 다시 켤 것.
  // 플랫 config는 뒤 블록이 이기므로 recommended를 펼치는 블록들보다 뒤에 있어야 한다.
  {
    rules: {
      'preserve-caught-error': 'off',
    },
  },
])
