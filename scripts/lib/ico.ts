export interface IcoImage {
  size: number;
  png: Buffer;
}

export function buildIco(images: IcoImage[]): Buffer {
  if (!Array.isArray(images) || images.length === 0) {
    throw new Error('ICO에는 최소 하나의 이미지가 필요합니다.');
  }

  images.forEach(({ size, png }) => {
    if (!Number.isInteger(size) || size < 1 || size > 256) {
      throw new Error('ICO 이미지 크기는 정수 1~256이어야 합니다.');
    }

    if (!Buffer.isBuffer(png)) {
      throw new Error('ICO 이미지는 Buffer PNG payload여야 합니다.');
    }

    const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const hasIhdr = png.length >= 24
      && png.readUInt32BE(8) === 13
      && png.subarray(12, 16).toString('ascii') === 'IHDR';
    if (!png.subarray(0, 8).equals(pngSignature) || !hasIhdr) {
      throw new Error('ICO 이미지는 유효한 PNG IHDR payload여야 합니다.');
    }

    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    if (width !== size || height !== size) {
      throw new Error('PNG 실제 크기가 ICO 선언 크기와 일치해야 합니다.');
    }
  });

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);

  const entries = Buffer.alloc(images.length * 16);
  let offset = 6 + entries.length;
  images.forEach(({ size, png }, index) => {
    const entry = index * 16;
    entries.writeUInt8(size === 256 ? 0 : size, entry);
    entries.writeUInt8(size === 256 ? 0 : size, entry + 1);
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
