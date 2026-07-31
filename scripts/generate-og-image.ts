import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import sharp from 'sharp';

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const root = resolve(currentDirectory, '..');
const defaultSourcePath = resolve(root, 'assets/brand/og-background.png');
const defaultOverlayPath = resolve(root, 'assets/brand/og-text-overlay.svg');
const defaultOutputPath = resolve(root, 'public/og-image.png');

export interface GenerateOgImageOptions {
  sourcePath?: string;
  overlayPath?: string;
  outputPath?: string;
}

export async function generateOgImage(options: GenerateOgImageOptions = {}): Promise<void> {
  const {
    sourcePath = defaultSourcePath,
    overlayPath = defaultOverlayPath,
    outputPath = defaultOutputPath,
  } = options;
  const overlay = readFileSync(overlayPath);

  await sharp(sourcePath)
    .resize({ width: 1200, height: 630, fit: 'cover', position: 'centre' })
    .composite([{ input: overlay }])
    .png()
    .toFile(outputPath);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await generateOgImage();
}
