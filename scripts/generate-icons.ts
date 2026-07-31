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
