import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import sharp from 'sharp';

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const root = resolve(currentDirectory, '..');
const source = resolve(root, 'assets/brand/og-background.png');
const output = resolve(root, 'public/og-image.png');

const title = '사회복지 실적관리 프로그램';
const subtitle = '이용자·사업·실적·통계를 한곳에서';
const caption = 'SOCIAL IMPACT MANAGEMENT';

const overlay = Buffer.from(`
  <svg width="1200" height="630" viewBox="0 0 1200 630" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="text-contrast" x1="0" y1="0" x2="0.72" y2="0">
        <stop offset="0%" stop-color="#1e1b4b" stop-opacity="0.94" />
        <stop offset="52%" stop-color="#312e81" stop-opacity="0.78" />
        <stop offset="100%" stop-color="#312e81" stop-opacity="0" />
      </linearGradient>
    </defs>
    <rect width="1200" height="630" fill="url(#text-contrast)" />
    <text x="88" y="184" fill="#5eead4" font-family="Malgun Gothic, Arial, sans-serif" font-size="18" font-weight="700" letter-spacing="3">${caption}</text>
    <text x="88" y="286" fill="#ffffff" stroke="#312e81" stroke-width="2" paint-order="stroke" font-family="Malgun Gothic, Arial, sans-serif" font-size="58" font-weight="700">${title}</text>
    <text x="88" y="350" fill="#ddd6fe" font-family="Malgun Gothic, Arial, sans-serif" font-size="30" font-weight="500">${subtitle}</text>
  </svg>
`);

await sharp(source)
  .resize({ width: 1200, height: 630, fit: 'cover', position: 'centre' })
  .composite([{ input: overlay }])
  .png()
  .toFile(output);
