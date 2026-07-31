import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import opentype, { type Font, type Path } from 'opentype.js';
import sharp from 'sharp';

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const root = resolve(currentDirectory, '..');
const defaultSourcePath = resolve(root, 'assets/brand/og-background.png');
const defaultOutputPath = resolve(root, 'public/og-image.png');
const defaultMediumFontPath = resolve(root, 'assets/brand/fonts/NotoSansKR-OgSubset-500.ttf');
const defaultBoldFontPath = resolve(root, 'assets/brand/fonts/NotoSansKR-OgSubset-700.ttf');

const title = '사회복지 실적관리 프로그램';
const subtitle = '이용자·사업·실적·통계를 한곳에서';
const caption = 'SOCIAL IMPACT MANAGEMENT';

export interface GenerateOgImageOptions {
  sourcePath?: string;
  outputPath?: string;
  mediumFontPath?: string;
  boldFontPath?: string;
}

function requireGlyphs(font: Font, text: string, fontPath: string): void {
  const missingCharacters = [...new Set([...text].filter(character => (
    character !== ' ' && font.charToGlyphIndex(character) === 0
  )))];

  if (missingCharacters.length > 0) {
    throw new Error(`${fontPath}에 필요한 글리프가 없습니다: ${missingCharacters.join(', ')}`);
  }
}

function renderPath(
  font: Font,
  text: string,
  x: number,
  y: number,
  fontSize: number,
  letterSpacing = 0,
): Path {
  if (letterSpacing === 0) {
    return font.getPath(text, x, y, fontSize, { kerning: true });
  }

  const path = new opentype.Path();
  let cursor = x;

  for (const character of text) {
    path.extend(font.getPath(character, cursor, y, fontSize));
    cursor += font.getAdvanceWidth(character, fontSize) + letterSpacing;
  }

  return path;
}

function buildOverlay(mediumFont: Font, boldFont: Font): Buffer {
  requireGlyphs(boldFont, `${caption}${title}`, defaultBoldFontPath);
  requireGlyphs(mediumFont, subtitle, defaultMediumFontPath);

  const captionPath = renderPath(boldFont, caption, 88, 184, 18, 3).toPathData(2);
  const titlePath = renderPath(boldFont, title, 88, 286, 58).toPathData(2);
  const subtitlePath = renderPath(mediumFont, subtitle, 88, 350, 30).toPathData(2);

  return Buffer.from(`
  <svg width="1200" height="630" viewBox="0 0 1200 630" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="text-contrast" x1="0" y1="0" x2="0.72" y2="0">
        <stop offset="0%" stop-color="#1e1b4b" stop-opacity="0.94" />
        <stop offset="52%" stop-color="#312e81" stop-opacity="0.78" />
        <stop offset="100%" stop-color="#312e81" stop-opacity="0" />
      </linearGradient>
    </defs>
    <rect width="1200" height="630" fill="url(#text-contrast)" />
    <path d="${captionPath}" fill="#5eead4" />
    <path d="${titlePath}" fill="#ffffff" stroke="#312e81" stroke-width="2" paint-order="stroke" />
    <path d="${subtitlePath}" fill="#ddd6fe" />
  </svg>
`);
}

export async function generateOgImage(options: GenerateOgImageOptions = {}): Promise<void> {
  const {
    sourcePath = defaultSourcePath,
    outputPath = defaultOutputPath,
    mediumFontPath = defaultMediumFontPath,
    boldFontPath = defaultBoldFontPath,
  } = options;
  const mediumFont = opentype.loadSync(mediumFontPath);
  const boldFont = opentype.loadSync(boldFontPath);
  const overlay = buildOverlay(mediumFont, boldFont);

  await sharp(sourcePath)
    .resize({ width: 1200, height: 630, fit: 'cover', position: 'centre' })
    .composite([{ input: overlay }])
    .png()
    .toFile(outputPath);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await generateOgImage();
}
