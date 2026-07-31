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
