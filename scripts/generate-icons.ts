import sharp from 'sharp';
import { readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { buildIco } from './lib/ico';

const __dirname = dirname(fileURLToPath(import.meta.url));
const svgPath = join(__dirname, '..', 'public', 'icons', 'icon-512.svg');
const outDir = join(__dirname, '..', 'public', 'icons');
const svg = readFileSync(svgPath);
const pngOptions = { compressionLevel: 9, adaptiveFiltering: false } as const;
const safariPinnedTabSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">
  <rect x="3.5" y="3.25" width="9" height="9.5" rx="2" fill="#000"/>
  <rect x="6.125" y="2.375" width="3.75" height="1.75" rx="0.875" fill="#000"/>
  <circle cx="6.125" cy="7.0625" r="1.1875" fill="#000"/>
  <path d="M4.4375 9.875c0.25-1.5 1.125-2.25 1.6875-2.25s1.4375 0.75 1.6875 2.25" fill="#000"/>
  <rect x="8.6875" y="8.6875" width="0.875" height="1.9375" rx="0.3125" fill="#000"/>
  <rect x="10.0625" y="7.4375" width="0.875" height="3.1875" rx="0.3125" fill="#000"/>
  <rect x="11.4375" y="6.0625" width="0.875" height="4.5625" rx="0.3125" fill="#000"/>
</svg>
`;

async function createPng(size: number, filename: string): Promise<Buffer> {
  const png = await sharp(svg).resize(size, size).png(pngOptions).toBuffer();
  const outputPath = join(outDir, filename);
  writeFileSync(outputPath, png);
  console.log(`✅ ${outputPath}`);
  return png;
}

const png16 = await createPng(16, 'favicon-16.png');
const png32 = await createPng(32, 'favicon-32.png');
const png48 = await createPng(48, 'favicon-48.png');
await createPng(180, 'icon-180.png');
await createPng(192, 'icon-192.png');
await createPng(512, 'icon-512.png');
const faviconPath = join(__dirname, '..', 'public', 'favicon.ico');
writeFileSync(faviconPath, buildIco([
  { size: 16, png: png16 },
  { size: 32, png: png32 },
  { size: 48, png: png48 },
]));
console.log(`✅ ${faviconPath}`);

const safariPinnedTabPath = join(outDir, 'safari-pinned-tab.svg');
writeFileSync(safariPinnedTabPath, safariPinnedTabSvg);
console.log(`✅ ${safariPinnedTabPath}`);

const maskableBackground = Buffer.from(`
  <svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    <defs>
      <linearGradient id="brand-bg" x1="64" y1="48" x2="448" y2="464">
        <stop stop-color="#312e81"/>
        <stop offset="1" stop-color="#7c3aed"/>
      </linearGradient>
    </defs>
    <rect width="512" height="512" fill="url(#brand-bg)"/>
  </svg>
`);
const resizedMark = await sharp(svg).resize(384, 384).png(pngOptions).toBuffer();
const maskablePath = join(outDir, 'icon-maskable-512.png');
await sharp(maskableBackground)
  .composite([{ input: resizedMark, left: 64, top: 64 }])
  .png(pngOptions)
  .toFile(maskablePath);
console.log(`✅ ${maskablePath}`);
