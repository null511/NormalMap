import { decode, encode, hasPngSignature } from 'fast-png';

export type BitDepth = 8 | 16;

export interface SourceMap {
  name: string;
  width: number;
  height: number;
  depth: BitDepth;
  samples: Uint16Array;
}

export async function readMap(file: File, maxSize: number): Promise<SourceMap> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length < 33 || !hasPngSignature(bytes)) {
    throw new Error('Choose a valid PNG file.');
  }

  const header = new DataView(bytes.buffer);
  if (header.getUint32(8) !== 13 || header.getUint32(12) !== 0x49484452) {
    throw new Error('The PNG header is invalid.');
  }

  const width = header.getUint32(16);
  const height = header.getUint32(20);
  const depth = header.getUint8(24);
  const indexed = header.getUint8(25) === 3;
  if (depth !== 8 && depth !== 16) {
    throw new Error('Choose an 8-bit or 16-bit PNG.');
  }
  if (!width || !height || width > maxSize || height > maxSize) {
    throw new Error(`Image dimensions must be between 1 and ${maxSize} pixels per side on this device.`);
  }

  let image;
  try {
    image = decode(bytes, { checkCrc: true });
  } catch {
    throw new Error('The PNG could not be decoded. Check that the file is complete.');
  }

  const samples = new Uint16Array(width * height);
  const scale = depth === 8 ? 257 : 1;
  for (let pixel = 0; pixel < samples.length; pixel++) {
    const first = image.data[pixel * image.channels];
    const value = indexed ? image.palette?.[first]?.[0] : first;
    if (value === undefined) throw new Error('The PNG contains invalid pixel data.');
    samples[pixel] = value * scale;
  }

  return { name: file.name, width, height, depth, samples };
}

export function downloadNormal(
  source: SourceMap,
  depth: BitDepth,
  rgb: Uint8Array | Uint16Array,
) {
  const { width, height, name } = source;
  const png = encode({ width, height, depth, data: rgb, channels: 3 });
  const url = URL.createObjectURL(new Blob([new Uint8Array(png)], { type: 'image/png' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name.replace(/\.png$/i, '')}_normal.png`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
