import { decode, encode, hasPngSignature } from 'fast-png';
import type { FilterSettings } from './gpu';

export type BitDepth = 8 | 16;

const settingsKeyword = 'NormalMap Settings';
const settingsVersion = 1;

export interface SourceMap {
  name: string;
  width: number;
  height: number;
  depth: BitDepth;
  samples: Uint16Array;
}

export interface ColorMap {
  name: string;
  width: number;
  height: number;
  rgba: Uint8Array;
  hasTransparency: boolean;
}

async function readPng(file: File, maxSize: number) {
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
  const colorType = header.getUint8(25);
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

  return { width, height, depth, colorType, image } as const;
}

export async function readMap(file: File, maxSize: number): Promise<SourceMap> {
  return toSourceMap(await readPng(file, maxSize), file.name);
}

export async function readDroppedPng(
  file: File,
  maxSize: number,
): Promise<{ map: SourceMap } | { settings: FilterSettings }> {
  const png = await readPng(file, maxSize);
  const metadata = png.image.text[settingsKeyword];
  return metadata === undefined
    ? { map: toSourceMap(png, file.name) }
    : { settings: readSavedSettings(metadata) };
}

function inRange(value: unknown, max: number): value is number {
  return typeof value === 'number' && value >= 0 && value <= max;
}

function readSavedSettings(metadata: string): FilterSettings {
  let payload: { version?: unknown; settings?: Partial<FilterSettings> } | null;
  try {
    payload = JSON.parse(metadata);
  } catch {
    throw new Error('This PNG contains invalid Normal Map settings.');
  }
  if (!payload || typeof payload !== 'object') {
    throw new Error('This PNG contains invalid Normal Map settings.');
  }
  if (payload.version !== settingsVersion) {
    throw new Error('This PNG uses an unsupported version of Normal Map settings.');
  }

  const saved = payload.settings;
  if (!saved || (saved.mode !== 0 && saved.mode !== 1 && saved.mode !== 2) ||
      !inRange(saved.strength, 1000) || !inRange(saved.noiseDegrees, 180) ||
      typeof saved.wrapX !== 'boolean' || typeof saved.wrapY !== 'boolean' ||
      typeof saved.yDown !== 'boolean' || (saved.depth !== 8 && saved.depth !== 16)) {
    throw new Error('This PNG contains invalid Normal Map settings.');
  }

  const { mode, strength, noiseDegrees, wrapX, wrapY, yDown, depth } = saved;
  return { mode, strength, noiseDegrees, wrapX, wrapY, yDown, depth };
}

function toSourceMap(png: Awaited<ReturnType<typeof readPng>>, name: string): SourceMap {
  const { width, height, depth, colorType, image } = png;
  const indexed = colorType === 3;
  const samples = new Uint16Array(width * height);
  const scale = depth === 8 ? 257 : 1;
  for (let pixel = 0; pixel < samples.length; pixel++) {
    const first = image.data[pixel * image.channels];
    const value = indexed ? image.palette?.[first]?.[0] : first;
    if (value === undefined) throw new Error('The PNG contains invalid pixel data.');
    samples[pixel] = value * scale;
  }

  return { name, width, height, depth, samples };
}

export async function readColorMap(file: File, maxSize: number): Promise<ColorMap> {
  const { width, height, depth, colorType, image } = await readPng(file, maxSize);
  const { data, channels, transparency } = image;
  const rgba = new Uint8Array(width * height * 4);
  const maxSample = depth === 8 ? 255 : 65535;
  const grayscale = colorType === 0 || colorType === 4;
  const embeddedAlpha = colorType === 4 || colorType === 6;
  let hasTransparency = false;

  if (data.length !== width * height * channels) {
    throw new Error('The PNG contains invalid pixel data.');
  }

  for (let index = 0; index < width * height; index++) {
    const input = index * channels;
    const output = index * 4;
    let red = data[input];
    let green = grayscale ? red : data[input + 1];
    let blue = grayscale ? red : data[input + 2];
    let alpha = embeddedAlpha ? data[input + channels - 1] : maxSample;

    if (colorType === 3) {
      const entry = image.palette?.[red];
      if (!entry) throw new Error('The PNG contains an invalid palette index.');
      [red, green, blue, alpha = 255] = entry;
    } else if (transparency && red === transparency[0] &&
               (grayscale || (green === transparency[1] && blue === transparency[2]))) {
      alpha = 0;
    }

    rgba[output] = Math.round(red * 255 / maxSample);
    rgba[output + 1] = Math.round(green * 255 / maxSample);
    rgba[output + 2] = Math.round(blue * 255 / maxSample);
    rgba[output + 3] = Math.round(alpha * 255 / maxSample);
    hasTransparency ||= rgba[output + 3] < 255;
  }

  return { name: file.name, width, height, rgba, hasTransparency };
}

export function downloadNormal(
  source: SourceMap,
  settings: FilterSettings,
  rgb: Uint8Array | Uint16Array,
) {
  const { width, height } = source;
  const png = encode({
    width,
    height,
    depth: settings.depth,
    data: rgb,
    channels: 3,
    text: { [settingsKeyword]: JSON.stringify({ version: settingsVersion, settings }) },
  });
  const url = URL.createObjectURL(new Blob([new Uint8Array(png)], { type: 'image/png' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'normal.png';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
