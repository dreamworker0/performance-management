/**
 * Firestore 함수 통합 re-export
 *
 * 모든 Firestore 관련 함수를 컬렉션별 모듈에서 가져와 통합 export합니다.
 * 기존 `import { ... } from '../lib/firestore'` 구문이 그대로 동작합니다.
 */

// 사용자 (Users) — Firestore users 컬렉션 제거됨(2026-07-06).
// 정본은 PostgreSQL: 모든 사용자 조회·수정은 src/lib/api/users.ts를 사용한다.

// 기관 (Organizations) — Firestore 직접 접근 제거됨(2026-07-06 워크플로 PG 이관).
// 정본은 PostgreSQL: 모든 기관 조회·수정은 src/lib/api/organizations.ts를 사용한다.
// Firestore organizations 문서는 서버(API)가 유지하는 미러 — 클라이언트는 읽지 않는다.

// 알림 (Notifications)은 2026-10-16 PG로 옮겼다 — src/lib/api/notifications.ts (Firestore 종결 A4).
// 이제 화면이 Firestore 에서 읽는 도메인은 없다. 이 디렉토리와 lib/firebase.ts 의 Firestore 초기화는
// 다음 단계(A5)에서 걷어낸다 — 그때까지 빈 모듈로 남긴다.

// 기관 휴일·전국 공휴일은 2026-10-16 PG로 옮겼다 — src/lib/api/holidays.ts



// 사전등록 직원은 2026-10-14 PG로 옮겼다 — src/lib/api/users.ts (getPreRegisteredEmployees 등)

export {};
