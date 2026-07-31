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
  expect(ico.readUInt32LE(6 + 12)).toBe(38);
  expect(ico.readUInt32LE(22 + 12)).toBe(38 + png16.length);
  expect(ico.subarray(ico.length - png32.length)).toEqual(png32);
});

it('256px PNG의 너비와 높이를 0으로 인코딩한다', async () => {
  const png256 = await sharp({
    create: { width: 256, height: 256, channels: 4, background: '#4f46e5' },
  }).png().toBuffer();

  const ico = buildIco([{ size: 256, png: png256 }]);

  expect(ico.readUInt8(6)).toBe(0);
  expect(ico.readUInt8(7)).toBe(0);
});

it('이미지가 없으면 오류를 낸다', () => {
  expect(() => buildIco([])).toThrow();
});

it('정수 1~256 범위 밖의 크기면 오류를 낸다', async () => {
  const png16 = await sharp({
    create: { width: 16, height: 16, channels: 4, background: '#4f46e5' },
  }).png().toBuffer();

  for (const size of [0, 1.5, 257]) {
    expect(() => buildIco([{ size, png: png16 }])).toThrow();
  }
});

it('Buffer가 아닌 PNG payload면 오류를 낸다', () => {
  expect(() => buildIco([{ size: 16, png: 'png' as unknown as Buffer }])).toThrow();
});

it('PNG signature가 아니면 오류를 낸다', () => {
  expect(() => buildIco([{ size: 16, png: Buffer.alloc(24) }])).toThrow();
});

it('PNG 실제 크기가 선언 크기와 다르면 오류를 낸다', async () => {
  const png16 = await sharp({
    create: { width: 16, height: 16, channels: 4, background: '#4f46e5' },
  }).png().toBuffer();

  expect(() => buildIco([{ size: 32, png: png16 }])).toThrow();
});
