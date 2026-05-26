# 역할 기반 접근 권한 (RBAC) 검증 원칙

사회복지관 실적관리 PWA(`performance-management`)는 다기관(multi-tenant) SaaS다. 한 기관(`organizationId`) 내부에 5단계 역할이 공존하며, 백엔드는 두 곳(Cloud Run API + Cloud Functions)에서 각각 토큰을 재검증한다.

## 역할 5단계

| 역할 | 설명 | 주요 권한 |
|---|---|---|
| `superAdmin` | 시스템 운영자 (Anthropic 측) | 전기관 CRUD, 가입 신청 승인 |
| `admin` | 기관 관리자 | 자기관 전체 CRUD, 마스터 데이터 |
| `teamLeader` | 팀장 (M5 활성) | 자기 팀 데이터 CRUD, 결재 단계 |
| `employee` | 일반 직원 | 본인 작성분만 U·D, 전기관 R |
| `instructor` | 외부 강사 | 담당 사업(`assignedUserIds`/`assignedTeamIds`)만 입력 |

## 핵심 규칙

### 1. 클라이언트(React) 노출 분리

- `useAuth` 훅에서 `role`을 읽어 **조건부 렌더링** (`{role === 'admin' && <AdminButton />}`)으로 UI를 분기
- `/admin/*` 라우트는 `admin`/`teamLeader`/`superAdmin`만, `/employee/*`는 5역할 전부 허용 — [App.tsx](../../src/App.tsx)의 `AuthGuard` 참조
- **직원 개인별 메뉴 권한 (2026-05-26 추가)**: `User.adminPagePermissions Json?` — 10개 페이지(dashboard·employees·clients·partners·categories·records·bulk-records·enrollments·progress·master)에 대해 `none`/`read`/`write` 3단계. `AdminLayout` 사이드바·`useAuth`가 이 맵으로 메뉴를 자동 필터링한다. employee/instructor 전용

### 2. 백엔드 권한 재검증 필수 (D11)

**프론트에서 버튼을 가렸다고 안전한 것이 아니다.** 누군가 API/콘솔에서 우회 호출할 수 있다.

#### Cloud Run API (`api/src/middleware/auth.ts`)
```typescript
import { requireRole, scopeCategoriesForRole } from './middleware/auth';

router.post('/api/categories', requireRole('admin', 'teamLeader'), async (req, res) => {
  // req.organizationId, req.uid, req.role 주입됨
});

// instructor 스코프: 담당 사업만 조회 가능
const allowedCategoryIds = await scopeCategoriesForRole(req.organizationId, req.role, req.uid);
```

#### Cloud Functions
```typescript
if (request.auth?.token.role !== 'superAdmin') {
  throw new HttpsError('permission-denied', '시스템 관리자만 사용할 수 있습니다.');
}
```

### 3. instructor 사업 스코프 (2026-05-26 재설계)

`scopeCategoriesForRole` 헬퍼가 leaf 카테고리 입력 권한을 판정한다:

```
허용 = assignedUserIds.has(uid)
     OR (user.teamId IN assignedTeamIds)
     OR (assignedUserIds == [] AND assignedTeamIds == [])  // 무지정 = 전원 허용
```

- 1차안(2026-05-25)의 `Category.allowNonAssigneeInput` 토글은 **2026-05-26 폐기**. 대신 둘 다 빈 배열이면 자동으로 전원 허용
- `CategoryTreeManager` leaf 편집 UI에서 담당 개인·담당 팀을 multi-select로 지정

### 4. `organizationId` 격리 (D10)

모든 Prisma 쿼리·Firestore 쿼리에 `organizationId` 조건 포함. 예외는 `superAdmin` 전용 엔드포인트뿐.

```typescript
// Prisma
const records = await prisma.performanceRecord.findMany({
  where: { organizationId: req.organizationId, ...filters },
});

// Firestore (레거시 도메인)
const q = query(collection(db, 'applications'), where('organizationId', '==', orgId));
```

### 5. 방어적 코딩

- 권한 없는 사용자가 직접 URL로 진입 시 무한 루프 방지 — `useNavigate('/')` + `react-hot-toast`로 안내
- 라우터 가드(`AuthGuard`)는 `role` 미로드 상태에서 깜빡임 없이 처리

### 6. `canEditRecord` 게이트 (M3 활성)

`PerformanceRecord` 수정·삭제는 `canEditRecord(record, req)` 헬퍼를 통과해야 한다:

- `admin`/`teamLeader` — 항상 통과(팀장은 자기 팀원 작성분)
- `employee`/`instructor` — `record.createdBy === req.uid`인 경우만 통과

라우트가 직접 if문으로 검사하지 말고 헬퍼만 사용.
