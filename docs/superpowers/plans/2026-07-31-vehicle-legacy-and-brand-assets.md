# 차량 운행일지 잔재 제거 및 브랜드 자산 정비 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 차량 운행일지 도메인 잔재를 제거하고 실적관리 전용 OG·favicon·Apple Touch·PWA 자산과 메타데이터를 완성한다.

**Architecture:** 활성 코드와 배포 자산을 검사하는 Node 환경 계약 테스트를 먼저 추가해 레거시 재유입을 막는다. 아이콘은 단일 SVG 원본과 결정적 생성 스크립트로 관리하고, OG 이미지는 AI가 만든 텍스트 없는 배경 위에 코드로 정확한 한국어를 합성한다. 폐기된 조직 예약 승인 필드는 새 Prisma 마이그레이션으로 제거하되 과거 마이그레이션은 보존한다.

**Tech Stack:** React 19, Vite 8, TypeScript 6, Vitest 4, Sharp, Playwright, Prisma 5, PostgreSQL, PWA Web App Manifest

## Global Constraints

- 응답·주석·커밋 메시지는 한국어를 사용한다.
- 커밋 메시지는 Conventional Commits 형식을 사용한다.
- 기존 `api/prisma/migrations/20260706170000_add_org_workflow_fields/migration.sql`은 수정하지 않는다.
- 운영 DB 마이그레이션 적용과 배포는 수행하지 않는다.
- `.claude/settings.local.json`, 루트의 미추적 보고서, 무시된 `.env*` 파일은 수정하지 않는다.
- 새 런타임·개발 의존성을 추가하지 않는다.
- Leaflet 기관 지도, Workbox PWA, 공휴일 관리, PDF 결재선은 유지한다.
- 자산 생성물은 참조 코드와 같은 커밋에 포함한다.

---

### Task 1: 브랜드·레거시 계약 테스트를 RED로 만든다

**Files:**
- Create: `src/__tests__/lib/brandAssets.test.ts`
- Create: `src/__tests__/components/SEOHead.test.tsx`

**Interfaces:**
- Consumes: 저장소의 `index.html`, `public/manifest.json`, `public/og-image.png`, SVG 및 스크립트 파일
- Produces: 배포 메타데이터·이미지 규격·레거시 문자열 부재를 검증하는 Vitest 계약

- [ ] **Step 1: 실패하는 계약 테스트를 작성한다**

```ts
// @vitest-environment node
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');

describe('브랜드 자산 계약', () => {
  it('표준 favicon과 Apple Touch 링크를 사용한다', () => {
    const html = read('index.html');
    expect(html).not.toContain('data:image/svg+xml');
    expect(html).toContain('href="/favicon.ico"');
    expect(html).toContain('href="/icons/favicon-32.png"');
    expect(html).toContain('href="/icons/icon-180.png"');
  });

  it('OG 이미지는 1200×630 PNG이고 접근성 메타를 제공한다', async () => {
    const metadata = await sharp(resolve(root, 'public/og-image.png')).metadata();
    expect(metadata).toMatchObject({ width: 1200, height: 630, format: 'png' });
    const html = read('index.html');
    expect(html).toContain('property="og:image:width" content="1200"');
    expect(html).toContain('property="og:image:height" content="630"');
    expect(html).toContain('property="og:image:alt"');
    expect(html).toContain('name="twitter:image:alt"');
  });

  it('manifest는 전용 maskable 아이콘과 현행 스크린샷을 참조한다', () => {
    const manifest = JSON.parse(read('public/manifest.json')) as {
      icons: Array<{ src: string; purpose?: string }>;
      screenshots: Array<{ src: string }>;
    };
    expect(manifest.icons).toContainEqual(expect.objectContaining({
      src: '/icons/icon-maskable-512.png',
      purpose: 'maskable',
    }));
    expect(manifest.screenshots.map(({ src }) => src)).toEqual([
      '/icons/screenshot-mobile.webp',
      '/icons/screenshot-desktop.webp',
    ]);
    expect(existsSync(resolve(root, 'public/icons/icon-maskable-512.png'))).toBe(true);
  });
});

describe('차량 도메인 제거 계약', () => {
  const activeFiles = [
    'src/hooks/useSettings.ts',
    'src/lib/api/organizations.ts',
    'src/types/organization.ts',
    'src/schemas/organization.ts',
    'api/src/routes/organizations.ts',
    'api/prisma/schema.prisma',
    'scripts/migrateOrgWorkflowToPg.ts',
    'e2e/offline-pwa.spec.ts',
  ];

  it.each(activeFiles)('%s에 차량 예약 필드가 없다', (path) => {
    expect(read(path)).not.toMatch(/requireReservationApproval|CREATE_DRIVELOG|veh-log-offline-sync|vehicleId/);
  });

  it('차량 전용 실행 스크립트와 TMAP 자산이 없다', () => {
    [
      'functions/scripts/recalculate-stats.js',
      'scripts/find-org.ts',
      'public/tmap_icon.webp',
      'public/icons/tmap_icon.webp',
    ].forEach((path) => expect(existsSync(resolve(root, path))).toBe(false));
  });

  it('PWA SVG에 차량 도형이 없다', () => {
    expect(read('public/icons/icon-512.svg')).not.toMatch(/Car body|Car base|Wheels|Headlights/i);
  });
});
```

- [ ] **Step 2: 동적 SEO 메타의 실패 테스트를 작성한다**

```tsx
import { render, waitFor } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import SEOHead from '../../components/common/SEOHead';

it('OG와 Twitter가 1200×630 공유 이미지를 사용한다', async () => {
  render(
    <HelmetProvider>
      <SEOHead title="테스트" description="설명" path="/test" />
    </HelmetProvider>,
  );

  await waitFor(() => {
    expect(document.head.querySelector('meta[property="og:image"]'))
      .toHaveAttribute('content', 'https://performance-management-e52ed.web.app/og-image.png');
  });
  expect(document.head.querySelector('meta[property="og:image:width"]'))
    .toHaveAttribute('content', '1200');
  expect(document.head.querySelector('meta[property="og:image:height"]'))
    .toHaveAttribute('content', '630');
  expect(document.head.querySelector('meta[name="twitter:card"]'))
    .toHaveAttribute('content', 'summary_large_image');
  expect(document.head.querySelector('meta[name="twitter:image:alt"]'))
    .toHaveAttribute('content');
});
```

- [ ] **Step 3: 테스트가 올바른 이유로 실패하는지 확인한다**

Run: `npx vitest run src/__tests__/lib/brandAssets.test.ts src/__tests__/components/SEOHead.test.tsx`

Expected: favicon data URI, 1024×1024 OG, maskable 파일 부재, `requireReservationApproval`, 차량 스크립트, SVG 주석, SEOHead의 `/icons/icon-512.png` 때문에 FAIL.

- [ ] **Step 4: RED 테스트만 커밋한다**

```powershell
git add src/__tests__/lib/brandAssets.test.ts src/__tests__/components/SEOHead.test.tsx
# 의도적으로 실패하는 RED 테스트만 담는 커밋이므로 lint-staged의 GREEN 요구를 한 번만 우회한다.
git commit --no-verify -m "test: 브랜드 자산과 차량 잔재 계약 추가"
```

---

### Task 2: 조직 예약 승인 필드와 DB 컬럼을 제거한다

**Files:**
- Modify: `src/hooks/useSettings.ts`
- Modify: `src/lib/api/organizations.ts`
- Modify: `src/types/organization.ts`
- Modify: `src/schemas/organization.ts`
- Modify: `api/src/routes/organizations.ts`
- Modify: `api/src/__tests__/organizations.me.routes.test.ts`
- Modify: `scripts/migrateOrgWorkflowToPg.ts`
- Modify: `api/prisma/schema.prisma`
- Create: `api/prisma/migrations/20260731000000_drop_require_reservation_approval/migration.sql`

**Interfaces:**
- Consumes: 기존 `Organization`, `ApiOrganization`, `OrgUpdateInput`, `OrgUpdateSchema`
- Produces: 차량 예약 승인 필드가 없는 조직 API 계약과 Prisma 현재 스키마

- [ ] **Step 1: API 라우트 테스트에서 레거시 필드를 제거한 계약을 작성한다**

`api/src/__tests__/organizations.me.routes.test.ts`의 Firestore 전용 필드 테스트 입력과 기대값에서 `requireReservationApproval`을 제거한다. 테스트 제목은 `Firestore 전용 필드(adminEmail·approvalLine 등)는 PG에 넣지 않고 미러에만 보낸다`를 유지한다.

- [ ] **Step 2: API 테스트를 실행해 현 코드가 기존 필드를 계속 허용함을 확인한다**

Run: `npm --prefix api test -- --run src/__tests__/organizations.me.routes.test.ts`

Expected: 기존 라우트 자체는 아직 레거시 필드를 포함하므로 계약 테스트 Task 1은 계속 FAIL. API 라우트 회귀 테스트는 현재 동작 기준 PASS.

- [ ] **Step 3: 프런트엔드 타입과 저장 payload에서 필드를 제거한다**

정확히 다음 선언과 할당을 삭제한다.

```ts
// 삭제 대상
requireReservationApproval: boolean;
requireReservationApproval: false,
requireReservationApproval: orgData.requireReservationApproval ?? false,
requireReservationApproval: targetData.requireReservationApproval,
requireReservationApproval?: boolean | null;
requireReservationApproval?: boolean;
```

- [ ] **Step 4: API 입력 스키마와 Firestore 미러에서 필드를 제거한다**

`api/src/routes/organizations.ts`에서 Zod 필드, 구조 분해 변수, mirror 할당을 삭제하고 구조 분해를 다음 형태로 유지한다.

```ts
const { adminEmail, approvalLine, hideApprovalLine, ...pgData } = data;
```

- [ ] **Step 5: Prisma 현재 스키마와 백필 스크립트에서 필드를 제거한다**

`api/prisma/schema.prisma`의 `requireReservationApproval Boolean?`과 `scripts/migrateOrgWorkflowToPg.ts`의 workflowFields 할당만 삭제한다.

- [ ] **Step 6: 새 비파괴 이력 마이그레이션을 작성한다**

```sql
-- 폐기된 차량 예약 승인 설정 제거.
-- 과거 add_org_workflow_fields 마이그레이션은 적용 이력 보존을 위해 수정하지 않는다.
ALTER TABLE "organizations"
  DROP COLUMN IF EXISTS "requireReservationApproval";
```

- [ ] **Step 7: 관련 테스트와 타입 검사를 실행한다**

Run:

```powershell
npx vitest run src/__tests__/lib/brandAssets.test.ts
npm --prefix api test -- --run src/__tests__/organizations.me.routes.test.ts
npm run type-check
npm --prefix api run build
```

Expected: 계약 테스트는 자산·스크립트 항목만 FAIL하고 `requireReservationApproval` 항목은 PASS. API 테스트, 루트 타입 검사, API 빌드는 PASS.

- [ ] **Step 8: 필드 제거를 커밋한다**

```powershell
git add src/hooks/useSettings.ts src/lib/api/organizations.ts src/types/organization.ts src/schemas/organization.ts api/src/routes/organizations.ts api/src/__tests__/organizations.me.routes.test.ts scripts/migrateOrgWorkflowToPg.ts api/prisma/schema.prisma api/prisma/migrations/20260731000000_drop_require_reservation_approval/migration.sql
git commit -m "refactor: 차량 예약 승인 필드 제거"
```

---

### Task 3: 차량 실행 코드·미사용 코드·의존성을 제거한다

**Files:**
- Delete: `functions/scripts/recalculate-stats.js`
- Delete conditionally: `scripts/restoreArchivedLogs.ts`
- Delete: `scripts/find-org.ts`
- Delete: `src/lib/holiday.ts`
- Modify: `src/lib/dateUtils.ts`
- Modify: `e2e/offline-pwa.spec.ts`
- Delete: `public/tmap_icon.webp`
- Delete: `public/icons/tmap_icon.webp`
- Modify: `package.json`
- Modify: `package-lock.json`

**Interfaces:**
- Consumes: GCS `archives/driveLogs` 읽기 전용 확인 결과
- Produces: 차량 실행 경로와 미사용 `fake-indexeddb`가 없는 저장소

- [ ] **Step 1: 복원 스크립트 삭제 전 원격 아카이브 존재 여부를 확인한다**

Run:

```powershell
gcloud storage ls "gs://performance-management-e52ed.firebasestorage.app/archives/driveLogs/**"
```

Expected:

- 객체 미발견: `scripts/restoreArchivedLogs.ts` 삭제 진행.
- 객체 발견: 파일명·개수만 기록하고 삭제를 보류한 뒤 사용자에게 보고.
- 인증·권한·네트워크 실패: 데이터 부재로 간주하지 않고 삭제를 보류.

- [ ] **Step 2: 삭제 확정 파일을 제거한다**

`functions/scripts/recalculate-stats.js`, `scripts/find-org.ts`, `src/lib/holiday.ts`, TMAP WebP 2개를 삭제한다. Step 1이 객체 미발견일 때만 `scripts/restoreArchivedLogs.ts`도 삭제한다.

- [ ] **Step 3: 비활성 차량 E2E 블록과 미사용 날짜 함수만 제거한다**

`e2e/offline-pwa.spec.ts:50-128`의 두 번째 `test.fixme` 블록을 제거하고 서비스 워커·manifest 테스트는 유지한다. `src/lib/dateUtils.ts`에서는 다음 세 export만 제거한다.

```ts
formatTimestamp
formatTimestampShort
formatTimestampTime
```

- [ ] **Step 4: 직접 사용되지 않는 의존성을 lockfile과 함께 제거한다**

Run: `npm uninstall -D fake-indexeddb`

Expected: `package.json`과 `package-lock.json`에서 직접 의존성만 제거되고 install 종료 코드는 0.

- [ ] **Step 5: 관련 테스트를 실행한다**

Run:

```powershell
npx vitest run src/__tests__/lib/brandAssets.test.ts src/__tests__/lib/dateUtils.test.ts
npx playwright test e2e/offline-pwa.spec.ts
```

Expected: 계약 테스트는 브랜드 자산 항목만 FAIL. 날짜 유틸 테스트와 남은 PWA E2E는 PASS. 원격 확인 때문에 restore 스크립트를 보류했다면 해당 계약 1건은 예상대로 FAIL하고 보류 사유를 기록.

- [ ] **Step 6: 레거시 코드 제거를 커밋한다**

```powershell
git add functions/scripts/recalculate-stats.js scripts/find-org.ts scripts/restoreArchivedLogs.ts src/lib/holiday.ts src/lib/dateUtils.ts e2e/offline-pwa.spec.ts public/tmap_icon.webp public/icons/tmap_icon.webp package.json package-lock.json
git commit -m "refactor: 차량 운행일지 실행 코드와 자산 제거"
```

restore 스크립트를 보류했다면 해당 경로는 `git add`에서 제외한다.

---

### Task 4: ICO 생성 유틸을 TDD로 추가한다

**Files:**
- Create: `scripts/lib/ico.ts`
- Create: `src/__tests__/lib/ico.test.ts`

**Interfaces:**
- Produces: `buildIco(images: Array<{ size: number; png: Buffer }>): Buffer`
- Consumes: Sharp가 생성한 정사각형 PNG Buffer

- [ ] **Step 1: ICO 바이너리 계약 테스트를 작성한다**

```ts
// @vitest-environment node
import { Buffer } from 'node:buffer';
import sharp from 'sharp';
import { buildIco } from '../../../scripts/lib/ico';

it('PNG 여러 크기를 ICO 디렉터리와 payload로 묶는다', async () => {
  const png16 = await sharp({
    create: { width: 16, height: 16, channels: 4, background: '#4f46e5' },
  }).png().toBuffer();
  const png32 = await sharp({
    create: { width: 32, height: 32, channels: 4, background: '#4f46e5' },
  }).png().toBuffer();

  const ico = buildIco([{ size: 16, png: png16 }, { size: 32, png: png32 }]);

  expect(ico.readUInt16LE(0)).toBe(0);
  expect(ico.readUInt16LE(2)).toBe(1);
  expect(ico.readUInt16LE(4)).toBe(2);
  expect(ico.readUInt32LE(6 + 8)).toBe(png16.length);
  expect(ico.subarray(ico.length - png32.length)).toEqual(png32);
});
```

- [ ] **Step 2: 테스트가 모듈 부재로 실패하는지 확인한다**

Run: `npx vitest run src/__tests__/lib/ico.test.ts`

Expected: `scripts/lib/ico` 모듈을 찾을 수 없어 FAIL.

- [ ] **Step 3: 최소 ICO 작성기를 구현한다**

```ts
export interface IcoImage {
  size: number;
  png: Buffer;
}

export function buildIco(images: IcoImage[]): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);

  const entries = Buffer.alloc(images.length * 16);
  let offset = 6 + entries.length;
  images.forEach(({ size, png }, index) => {
    const entry = index * 16;
    entries.writeUInt8(size >= 256 ? 0 : size, entry);
    entries.writeUInt8(size >= 256 ? 0 : size, entry + 1);
    entries.writeUInt8(0, entry + 2);
    entries.writeUInt8(0, entry + 3);
    entries.writeUInt16LE(1, entry + 4);
    entries.writeUInt16LE(32, entry + 6);
    entries.writeUInt32LE(png.length, entry + 8);
    entries.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });

  return Buffer.concat([header, entries, ...images.map(({ png }) => png)]);
}
```

- [ ] **Step 4: 테스트를 통과시킨다**

Run: `npx vitest run src/__tests__/lib/ico.test.ts`

Expected: 1 test PASS.

- [ ] **Step 5: ICO 유틸을 커밋한다**

```powershell
git add scripts/lib/ico.ts src/__tests__/lib/ico.test.ts
git commit -m "feat: 멀티사이즈 파비콘 생성 유틸 추가"
```

---

### Task 5: 실적관리 아이콘 세트와 메타데이터를 구성한다

**Files:**
- Modify: `public/icons/icon-512.svg`
- Modify: `scripts/generate-icons.ts`
- Create: `public/favicon.ico`
- Create: `public/icons/favicon-16.png`
- Create: `public/icons/favicon-32.png`
- Modify: `public/icons/icon-180.png`
- Modify: `public/icons/icon-192.png`
- Modify: `public/icons/icon-512.png`
- Create: `public/icons/icon-maskable-512.png`
- Create: `public/icons/safari-pinned-tab.svg`
- Modify: `public/manifest.json`
- Modify: `vite.config.js`
- Modify: `index.html`

**Interfaces:**
- Consumes: `buildIco`, 단일 `icon-512.svg`
- Produces: 브라우저·iOS·PWA용 결정적 아이콘 세트와 참조

- [ ] **Step 1: 차량 SVG를 실적관리 벡터 마크로 교체한다**

SVG는 512×512 viewBox, 인디고→바이올렛 배경, 중앙 80% 안의 흰색 라운드 클립보드, 청록 사람 실루엣, 우상향 3개 막대로 구성한다. 접근성 생성 원본이므로 주석과 ID에는 `performance`, `person`, `growth`만 사용하고 차량 용어를 사용하지 않는다.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="brand-bg" x1="64" y1="48" x2="448" y2="464">
      <stop stop-color="#312e81"/>
      <stop offset="1" stop-color="#7c3aed"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#brand-bg)"/>
  <rect x="112" y="104" width="288" height="304" rx="64" fill="#fff" fill-opacity=".96"/>
  <rect x="196" y="76" width="120" height="56" rx="28" fill="#c4b5fd"/>
  <circle cx="196" cy="226" r="38" fill="#14b8a6"/>
  <path d="M142 316c8-48 36-72 54-72s46 24 54 72" fill="#14b8a6"/>
  <rect x="278" y="278" width="28" height="62" rx="10" fill="#a78bfa"/>
  <rect x="322" y="238" width="28" height="102" rx="10" fill="#7c3aed"/>
  <rect x="366" y="194" width="28" height="146" rx="10" fill="#4f46e5"/>
</svg>
```

- [ ] **Step 2: 아이콘 생성 스크립트를 확장한다**

`sharp(svg)`로 16·32·48·180·192·512 PNG를 생성하고 `buildIco`로 16·32·48 PNG를 묶는다. maskable 파일은 512×512 브랜드 배경 위에 원본 마크를 384×384로 중앙 합성한다. `safari-pinned-tab.svg`는 단색 `#000` 마크만 저장한다.

- [ ] **Step 3: 아이콘을 생성한다**

Run: `npx tsx scripts/generate-icons.ts`

Expected: favicon.ico와 7개 아이콘 파일이 생성되고 각 경로가 로그에 출력됨.

- [ ] **Step 4: HTML·manifest·Vite 참조를 갱신한다**

`index.html`의 data URI favicon을 다음으로 교체한다.

```html
<link rel="icon" href="/favicon.ico" sizes="any" />
<link rel="icon" type="image/png" sizes="32x32" href="/icons/favicon-32.png" />
<link rel="icon" type="image/png" sizes="16x16" href="/icons/favicon-16.png" />
<link rel="apple-touch-icon" sizes="180x180" href="/icons/icon-180.png" />
<link rel="mask-icon" href="/icons/safari-pinned-tab.svg" color="#4f46e5" />
```

manifest의 maskable 항목은 `/icons/icon-maskable-512.png`만 참조한다. `vite.config.js`의 `includeAssets`에는 favicon, Apple Touch, SVG, maskable 파일을 명시한다.

- [ ] **Step 5: 관련 계약 테스트를 실행한다**

Run: `npx vitest run src/__tests__/lib/brandAssets.test.ts src/__tests__/lib/ico.test.ts`

Expected: favicon·manifest·SVG 계약은 PASS하고 OG 크기만 FAIL.

- [ ] **Step 6: 아이콘과 메타 변경을 커밋한다**

```powershell
git add public/favicon.ico public/icons scripts/generate-icons.ts scripts/lib/ico.ts public/manifest.json vite.config.js index.html
git commit -m "feat: 실적관리 파비콘과 PWA 아이콘 구성"
```

---

### Task 6: 1200×630 OG 이미지를 생성하고 SEO 메타를 통일한다

**Files:**
- Create: `assets/brand/og-background.png`
- Create: `scripts/generate-og-image.ts`
- Modify: `public/og-image.png`
- Modify: `index.html`
- Modify: `src/components/common/SEOHead.tsx`

**Interfaces:**
- Consumes: 텍스트 없는 1200×630 AI 배경
- Produces: 정확한 한국어가 합성된 `public/og-image.png`와 일관된 정적·동적 SEO 메타

- [ ] **Step 1: imagegen으로 텍스트 없는 배경을 생성한다**

Prompt:

```text
Use case: ads-marketing
Asset type: Open Graph background for a Korean social-welfare performance management web app
Primary request: create a premium wide 3D editorial illustration about people, records, program management, analytics, and social impact
Scene/backdrop: deep indigo-to-violet atmospheric gradient
Subject: friendly abstract dashboard cards, a person/profile symbol, a clipboard, and rising charts grouped on the right half
Style/medium: polished soft 3D clay illustration matching a modern SaaS brand
Composition/framing: exact 1200×630 landscape composition; keep the left 46% calm, dark, and uncluttered for later text overlay
Lighting/mood: trustworthy, warm, modern, optimistic
Color palette: deep indigo, violet, teal accents, restrained coral highlights
Constraints: no text, no letters, no numbers, no logos, no watermark; no car, truck, road, map-pin-centered composition, steering wheel, mileage gauge, or vehicle imagery
```

생성 결과를 육안 검토한 뒤 선택한 파일을 `assets/brand/og-background.png`로 저장한다. 생성 원본 비율이 다르면 합성 스크립트에서 `fit: 'cover'`, `position: 'centre'`로 1200×630에 정규화한다.

- [ ] **Step 2: 정확한 한국어 합성 스크립트를 작성한다**

Sharp SVG 오버레이는 1200×630, 좌측 x=88 기준으로 다음 텍스트를 그린다.

```ts
const title = '사회복지 실적관리 프로그램';
const subtitle = '이용자·사업·실적·통계를 한곳에서';
```

제목은 58px/700 흰색, 설명은 30px/500 `#ddd6fe`, 상단 브랜드 캡션 `SOCIAL IMPACT MANAGEMENT`는 18px letter-spacing 3의 `#5eead4`를 사용한다. 배경 위에는 왼쪽에서 투명으로 사라지는 인디고 반투명 그라디언트를 먼저 합성해 대비를 확보한다.

- [ ] **Step 3: OG 이미지를 생성하고 육안 검토한다**

Run: `npx tsx scripts/generate-og-image.ts`

Expected: `public/og-image.png`가 1200×630 PNG로 생성됨. 이미지 뷰어에서 한국어 잘림, 가짜 텍스트, 차량 요소가 없어야 함.

- [ ] **Step 4: 정적·동적 SEO 메타를 같은 이미지로 통일한다**

`SEOHead.tsx`의 기본 이미지를 `${BASE_URL}/og-image.png`로 변경하고 OG 크기·타입·alt 및 Twitter Card 태그를 추가한다. `index.html`도 동일한 URL과 다음 alt를 사용한다.

```text
사회복지 실적관리 프로그램 — 이용자·사업·실적·통합 통계
```

- [ ] **Step 5: 계약 및 컴포넌트 테스트를 실행한다**

Run:

```powershell
npx vitest run src/__tests__/lib/brandAssets.test.ts
npx vitest run src/__tests__/components/SEOHead.test.tsx
```

Expected: 브랜드 계약과 SEOHead 동적 메타 테스트 PASS.

- [ ] **Step 6: OG 자산을 커밋한다**

```powershell
git add assets/brand/og-background.png scripts/generate-og-image.ts public/og-image.png index.html src/components/common/SEOHead.tsx
git commit -m "feat: 실적관리 Open Graph 이미지와 메타 구성"
```

---

### Task 7: 현행 PWA 스크린샷과 운영 문서를 정리한다

**Files:**
- Modify: `scripts/generate-screenshots.ts`
- Modify: `public/icons/screenshot-mobile.webp`
- Modify: `public/icons/screenshot-desktop.webp`
- Modify: `CONTRIBUTING.md`
- Modify: `docs/API_FALLBACK.md`
- Modify: `OPERATIONS_SCHEDULE.md`
- Delete: `docs/ARCHIVE_POLICY.md`
- Modify: `docs/FIRESTORE_COST_ANALYSIS.md`
- Modify: `docs/MONITORING_GUIDE.md`

**Interfaces:**
- Consumes: 현재 공개 랜딩페이지, `firestore.indexes.json`, `functions/src/index.ts`
- Produces: 차량 화면이 없는 PWA 설치 스크린샷과 현재 구현에 맞는 운영 문서

- [ ] **Step 1: 스크린샷 스크립트 사용법을 실제 명령으로 고친다**

주석의 사용법을 `npx tsx scripts/generate-screenshots.ts`로 변경하고 출력 크기 390×844, 1280×800을 유지한다.

- [ ] **Step 2: 개발 서버를 실행하고 현행 스크린샷을 생성한다**

Run in terminal A: `npm run dev:frontend -- --host 127.0.0.1 --port 5173`

Run in terminal B: `npx tsx scripts/generate-screenshots.ts`

Expected: 두 WebP가 갱신되고 육안 검토에서 실적관리 랜딩페이지, 현재 문구, 차량 요소 부재가 확인됨.

- [ ] **Step 3: 짧은 문서 잔재를 현행 예시로 교체한다**

- CONTRIBUTING 컴포넌트 예시: `PerformanceForm.tsx`
- CONTRIBUTING 훅 예시: `usePerformanceForm.ts`
- 커밋 예시: `feat: 출석부 일괄 입력 기능 추가`
- 테스트 예시: `test: 실적 등록 E2E 테스트 추가`
- API_FALLBACK 핵심 기능: `실적 입력·조회·통계`
- OPERATIONS_SCHEDULE API 점검: `공휴일·Gemini·알림톡 API`

- [ ] **Step 4: 잘못된 아카이브 정책 문서를 삭제하고 비용 문서를 재작성한다**

`docs/ARCHIVE_POLICY.md`는 삭제한다. `docs/FIRESTORE_COST_ANALYSIS.md`는 현재 6개 인덱스(`notifications` 2, `organizations` 3, `mealServiceLogs` 1)와 현재 배치(`backupFirestore`, `dailyNightlyBatch`, `syncHolidaysScheduled`)만 기술한다. 존재하지 않는 인덱스·함수 최적화 권고를 쓰지 않는다.

- [ ] **Step 5: 모니터링 문서를 현재 함수 export 기준으로 갱신한다**

`functions/src/index.ts`에 실제로 export된 함수만 예시로 사용하고 `reservationTriggers`, `archiveDriveLogs`, `cleanupRateLimits`, `holidayProxy`, `sendNotification`을 제거한다. 로그 예시는 `backupFirestore`, `dailyNightlyBatch`, `syncHolidaysScheduled`로 교체한다.

- [ ] **Step 6: 스크린샷과 문서 변경을 커밋한다**

```powershell
git add scripts/generate-screenshots.ts public/icons/screenshot-mobile.webp public/icons/screenshot-desktop.webp CONTRIBUTING.md docs/API_FALLBACK.md OPERATIONS_SCHEDULE.md docs/ARCHIVE_POLICY.md docs/FIRESTORE_COST_ANALYSIS.md docs/MONITORING_GUIDE.md
git commit -m "docs: 차량 잔재 운영 문서와 PWA 화면 현행화"
```

---

### Task 8: 전체 검증과 잔재 재검색을 수행한다

**Files:**
- Modify only if verification finds an in-scope defect

**Interfaces:**
- Consumes: Tasks 1–7의 전체 변경
- Produces: 검증 로그와 차량 도메인 부재 증거

- [ ] **Step 1: 활성 코드·배포 자산을 다시 검색한다**

Run:

```powershell
rg -n -i --hidden -g '!node_modules/**' -g '!dist/**' -g '!coverage/**' -g '!.git/**' -g '!CHANGELOG.md' -g '!docs/plans/**' -g '!docs/superpowers/**' '차량|운행.?일지|driveLogs|fuelLogs|vehicles|maintenanceRecords|CREATE_DRIVELOG|veh-log|TMAP|requireReservationApproval' src api functions scripts e2e public index.html vite.config.js package.json CONTRIBUTING.md OPERATIONS_SCHEDULE.md docs
```

Expected: 유지하기로 한 역사 문서 외 활성 범위에서 일치 없음. `restoreArchivedLogs.ts`를 원격 보존 때문에 유지했다면 그 파일만 일치하며 보류 사유가 기록돼 있어야 함.

- [ ] **Step 2: 프로젝트 자동 교정 루프를 실행한다**

Run:

```powershell
npm run lint
npm run type-check
npm run build
npm test
npm --prefix api run build
npm --prefix api test
```

Expected: 모든 명령 종료 코드 0, 테스트 실패 0.

- [ ] **Step 3: 생성 자산을 최종 육안 검토한다**

다음 파일을 원본 크기로 확인한다.

- `public/og-image.png`
- `public/icons/icon-192.png`
- `public/icons/icon-512.png`
- `public/icons/icon-maskable-512.png`
- `public/icons/screenshot-mobile.webp`
- `public/icons/screenshot-desktop.webp`

Expected: 한글 잘림 없음, 자동차·트럭·TMAP 없음, 아이콘 안전 여백 확보, 스크린샷에 개인정보 없음.

- [ ] **Step 4: 변경 범위와 사용자 파일 보존을 확인한다**

Run:

```powershell
git status --short
git diff --check
git diff --stat
```

Expected: `.claude/settings.local.json`과 기존 미추적 보고서는 원래 상태 그대로이며 작업 범위 파일만 변경·커밋됨.

- [ ] **Step 5: 최종 검증 결과를 보고한다**

보고에는 다음을 포함한다.

- 제거한 차량 실행 경로와 DB 필드
- 생성한 OG·favicon·PWA 자산 경로
- 원격 GCS 아카이브 확인 결과
- 실행한 검증 명령과 통과한 테스트 수
- 운영 DB 마이그레이션과 배포를 수행하지 않았다는 사실
