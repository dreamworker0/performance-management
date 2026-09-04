// @vitest-environment node
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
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
    const overlayPath = resolve(root, 'assets/brand/og-text-overlay.svg');
    const licensePath = resolve(root, 'assets/brand/fonts/OFL.txt');
    expect(existsSync(overlayPath)).toBe(true);
    expect(readFileSync(licensePath, 'utf8')).toContain('SIL OPEN FONT LICENSE Version 1.1');
    const overlay = readFileSync(overlayPath, 'utf8');
    expect(overlay).toContain('<path');
    expect(overlay).not.toContain('<text');

    const packageJson = JSON.parse(read('package.json')) as {
      devDependencies?: Record<string, string>;
    };
    expect(packageJson.devDependencies).not.toHaveProperty('opentype.js');
    expect(packageJson.devDependencies).not.toHaveProperty('@types/opentype.js');
    const packageLock = read('package-lock.json');
    expect(packageLock).not.toContain('node_modules/opentype.js');
    expect(packageLock).not.toContain('node_modules/@types/opentype.js');

    const generatorModule = await import('../../../scripts/generate-og-image');
    const generateOgImage = (
      generatorModule as {
        generateOgImage?: (options: {
          overlayPath?: string;
          outputPath: string;
        }) => Promise<void>;
      }
    ).generateOgImage;
    expect(generateOgImage).toBeTypeOf('function');

    const temporaryDirectory = mkdtempSync(join(tmpdir(), 'og-image-test-'));
    const firstOutput = join(temporaryDirectory, 'first.png');
    const secondOutput = join(temporaryDirectory, 'second.png');

    try {
      await generateOgImage!({ outputPath: firstOutput });
      await generateOgImage!({ outputPath: secondOutput });

      const firstHash = createHash('sha256').update(readFileSync(firstOutput)).digest('hex');
      const secondHash = createHash('sha256').update(readFileSync(secondOutput)).digest('hex');
      const committedHash = createHash('sha256')
        .update(readFileSync(resolve(root, 'public/og-image.png')))
        .digest('hex');
      expect(secondHash).toBe(firstHash);
      expect(firstHash).toBe(committedHash);
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }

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
      screenshots: Array<{ src: string; label: string }>;
    };
    expect(manifest.icons).toContainEqual(expect.objectContaining({
      src: '/icons/icon-maskable-512.png',
      purpose: 'maskable',
    }));
    expect(manifest.screenshots.map(({ src }) => src)).toEqual([
      '/icons/screenshot-mobile.webp',
      '/icons/screenshot-desktop.webp',
    ]);
    expect(manifest.screenshots.map(({ label }) => label)).toEqual([
      '사회복지 실적관리 프로그램 공개 랜딩 페이지 (모바일)',
      '사회복지 실적관리 프로그램 공개 랜딩 페이지 (데스크톱)',
    ]);
    expect(existsSync(resolve(root, 'public/icons/icon-maskable-512.png'))).toBe(true);
  });

  it('Safari pinned-tab은 16×16 단색 마크를 제공한다', () => {
    const pinnedTab = read('public/icons/safari-pinned-tab.svg');

    expect(pinnedTab).toContain('viewBox="0 0 16 16"');
    expect(pinnedTab).toMatch(/fill="#000"/);
    expect(pinnedTab).not.toMatch(/fill="(?!#000")/);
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
    'scripts/archive/migrateOrgWorkflowToPg.ts',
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
