# [GUARD-3] fetch() / axios() 직접 호출 감지

> **미러 대상**: `.claude/hooks/` fetch() 직접 호출 감지 hook  
> **자동화 수준**: ESLint `no-restricted-syntax` (하드웨어 가드) + 에이전트 자율 점검 (소프트웨어 가드)

---

## 규칙 요약

`src/components/` 내 모든 파일에서 `fetch()` 또는 `axios()`를 **직접 호출하면 ESLint 오류**가 발생한다.  
반드시 `src/lib/api/` 의 `apiFetch` 래퍼를 통해서만 HTTP 요청해야 한다.

---

## ESLint 감지 설정 (eslint.config.js)

```javascript
// src/components/**/*.{ts,tsx} 에 적용
{
  files: ['src/components/**/*.{ts,tsx}'],
  rules: {
    'no-restricted-syntax': [
      'error',
      {
        selector: "CallExpression[callee.name='fetch']",
        message: '[GUARD-3] 컴포넌트에서 fetch() 직접 호출 금지 (CLAUDE.md 절대 규칙 #6). src/lib/api/ 의 apiFetch 래퍼를 사용하세요.',
      },
      {
        selector: "CallExpression[callee.object.name='axios']",
        message: '[GUARD-3] 컴포넌트에서 axios() 직접 호출 금지 (CLAUDE.md 절대 규칙 #6). src/lib/api/ 의 apiFetch 래퍼를 사용하세요.',
      },
    ],
  },
},
```

> ✅ 이 설정은 `eslint.config.js`에 이미 적용되어 있다.  
> `npm run lint` 또는 ESLint IDE 확장에서 실시간으로 차단된다.

---

## 금지/허용 패턴

```typescript
// ❌ 금지 — 컴포넌트에서 fetch() 직접 호출
// src/components/admin/SomeComponent.tsx
const res = await fetch('/api/performance-records', { method: 'GET' })

// ❌ 금지 — 컴포넌트에서 axios() 직접 호출
const res = await axios.get('/api/performance-records')

// ✅ 허용 — src/lib/api/{domain}.ts 모듈 정의
// src/lib/api/performance.ts
export async function getPerformanceRecords(params: ...) {
  return apiFetch('/api/performance-records', { ... })
}

// ✅ 허용 — 컴포넌트는 모듈 함수만 호출
// src/components/admin/SomeComponent.tsx
import { getPerformanceRecords } from '@/lib/api/performance'
const data = await getPerformanceRecords(params)

// ✅ 허용 — src/lib/api/ 내부에서 apiFetch 사용
// src/lib/api/index.ts 또는 src/lib/api/client.ts
export async function apiFetch(url: string, options?: RequestInit) {
  return fetch(url, options) // lib/api/ 내부는 허용
}
```

---

## 감지 범위

| 경로 | fetch() 직접 호출 | 비고 |
|---|:---:|---|
| `src/components/**` | ❌ 금지 (ESLint 오류) | GUARD-3 적용 |
| `src/hooks/**` | ⚠️ 권고 (에이전트 점검) | ESLint 미적용, 에이전트 자율 점검 |
| `src/lib/api/**` | ✅ 허용 | apiFetch 구현 위치 |
| `src/lib/firestore/**` | ✅ 허용 | Firestore SDK 직접 사용 허용 |
| `api/src/**` | ✅ 허용 | Cloud Run 백엔드 코드 |
| `functions/src/**` | ✅ 허용 | Cloud Functions 코드 |

---

## `src/hooks/` 에 대한 에이전트 자율 점검

ESLint 가드는 `src/components/`에만 적용되지만,  
`src/hooks/` 내에서도 `fetch()` 직접 호출은 권장하지 않는다.  
에이전트는 훅 코드를 작성하거나 수정할 때 `apiFetch` 래퍼 사용 여부를 확인한다.

```
hooks/ 내 fetch() 직접 호출 발견 시:
→ "src/lib/api/{domain}.ts 에 함수를 추출하고 훅은 그 함수를 호출하는 구조를 권장합니다."
→ 사용자가 현재 방식 유지를 원하면 허용 (ESLint 오류는 아님)
```

---

## 관련 규칙

- CLAUDE.md 절대 규칙 #6: API 클라이언트는 `src/lib/api/`만 사용
- `.agent/agents.md` D9: 컴포넌트 내부에서 직접 Firestore/API 호출 금지
- `src/lib/api/index.ts`: apiFetch 래퍼 및 도메인별 함수 export 진입점
