import { NormalGpu, type FilterSettings } from './gpu';
import { downloadNormal, readMap, type BitDepth, type SourceMap } from './png';
import './style.css';

function byId<T extends HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}

const canvas = byId<HTMLCanvasElement>('preview');
const viewport = byId('viewport');
const empty = byId('empty');
const status = byId('status');
const dimensions = byId('dimensions');
const heightInput = byId<HTMLInputElement>('height');
const roughnessInput = byId<HTMLInputElement>('roughness');
const removeRoughness = byId<HTMLButtonElement>('remove-roughness');
const exportButton = byId<HTMLButtonElement>('export');
const mode = byId<HTMLSelectElement>('mode');
const strength = byId<HTMLInputElement>('strength');
const noise = byId<HTMLInputElement>('noise');
const wrapX = byId<HTMLInputElement>('wrap-x');
const wrapY = byId<HTMLInputElement>('wrap-y');
const depth = byId<HTMLSelectElement>('depth');

let heightMap: SourceMap | null = null;
let roughnessMap: SourceMap | null = null;
let renderer: NormalGpu | null = null;
let renderedDepth: BitDepth = 8;
let renderFrame = 0;
let dirty = true;
const revisions = { height: 0, roughness: 0 };

function updateStatus(message: string, error = false) {
  status.textContent = message;
  status.classList.toggle('error', error);
}

function reportError(error: unknown) {
  updateStatus(error instanceof Error ? error.message : 'An unexpected error occurred.', true);
}

function settings(): FilterSettings {
  return {
    mode: Number(mode.value),
    strength: Math.min(1000, Math.max(0, strength.valueAsNumber || 0)),
    noiseDegrees: Math.min(180, Math.max(0, noise.valueAsNumber || 0)),
    wrapX: wrapX.checked,
    wrapY: wrapY.checked,
    depth: depth.value === '16' ? 16 : 8,
  };
}

function refreshControls() {
  byId('height-name').textContent = heightMap?.name ?? 'Choose PNG';
  byId('roughness-name').textContent = roughnessMap?.name ?? 'Choose PNG';
  removeRoughness.hidden = !roughnessMap;
  canvas.hidden = !heightMap;
  empty.hidden = Boolean(heightMap);
  dimensions.textContent = heightMap
    ? `${heightMap.width} × ${heightMap.height} · ${heightMap.depth}-bit height`
    : '';
  exportButton.disabled = !renderer || !heightMap || dirty;
}

function paint() {
  if (!renderer || !heightMap) return;

  if (dirty) {
    const next = settings();
    renderer.generate(next);
    renderedDepth = next.depth;
    dirty = false;
  }

  const availableWidth = Math.max(1, viewport.clientWidth - 40);
  const availableHeight = Math.max(1, viewport.clientHeight - 40);
  const fit = Math.min(availableWidth / heightMap.width, availableHeight / heightMap.height);
  const width = Math.max(1, Math.round(heightMap.width * fit));
  const height = Math.max(1, Math.round(heightMap.height * fit));
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;

  const pixelRatio = Math.min(devicePixelRatio, renderer.maxSize / Math.max(width, height));
  renderer.show(renderedDepth, Math.max(1, Math.round(width * pixelRatio)), Math.max(1, Math.round(height * pixelRatio)));
  exportButton.disabled = false;
}

function schedulePaint(regenerate = false) {
  if (regenerate) dirty = true;
  if (renderFrame) return;
  renderFrame = requestAnimationFrame(() => {
    renderFrame = 0;
    try {
      paint();
    } catch (error) {
      exportButton.disabled = true;
      reportError(error);
    }
  });
}

function sameSize(a: SourceMap, b: SourceMap) {
  return a.width === b.width && a.height === b.height;
}

async function loadMap(kind: keyof typeof revisions, file: File) {
  if (!renderer) {
    updateStatus('WebGL2 is unavailable. Reload the page once your GPU is available.', true);
    return;
  }
  const currentRenderer = renderer;
  const revision = ++revisions[kind];
  const label = kind === 'height' ? 'height' : 'roughness';
  updateStatus(`Reading ${label} PNG…`);

  try {
    const map = await readMap(file, currentRenderer.maxSize);
    if (revision !== revisions[kind] || renderer !== currentRenderer) return;

    if (kind === 'height') {
      renderer.setHeight(map);
      heightMap = map;
      if (roughnessMap && !sameSize(roughnessMap, map)) {
        renderer.setRoughness(null);
        roughnessMap = null;
        updateStatus('Height loaded. The previous roughness map was removed because its dimensions differ.');
      } else {
        updateStatus('Height map loaded.');
      }
    } else {
      if (heightMap && !sameSize(heightMap, map)) {
        throw new Error(`Roughness must match the height map’s ${heightMap.width} × ${heightMap.height} dimensions.`);
      }
      renderer.setRoughness(map);
      roughnessMap = map;
      updateStatus(heightMap ? 'Roughness map loaded.' : 'Roughness loaded. Choose a matching height map.');
    }
    schedulePaint(true);
    refreshControls();
  } catch (error) {
    if (revision === revisions[kind] && renderer === currentRenderer) reportError(error);
  }
}

function wireFile(input: HTMLInputElement, kind: keyof typeof revisions) {
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = '';
    if (file) void loadMap(kind, file);
  });
}

function initializeGpu() {
  try {
    const next = new NormalGpu(canvas);
    if (heightMap) next.setHeight(heightMap);
    if (roughnessMap) next.setRoughness(roughnessMap);
    renderer = next;
    schedulePaint(true);
    return true;
  } catch (error) {
    reportError(error);
    return false;
  }
}

wireFile(heightInput, 'height');
wireFile(roughnessInput, 'roughness');
byId('browse').addEventListener('click', () => heightInput.click());

removeRoughness.addEventListener('click', () => {
  revisions.roughness++;
  renderer?.setRoughness(null);
  roughnessMap = null;
  schedulePaint(true);
  refreshControls();
  updateStatus('Roughness map removed.');
});

for (const control of [mode, strength, noise, wrapX, wrapY, depth]) {
  control.addEventListener('input', () => schedulePaint(true));
}
for (const input of [strength, noise]) {
  input.addEventListener('change', () => {
    input.value = String(input === strength ? settings().strength : settings().noiseDegrees);
    schedulePaint(true);
  });
}

viewport.addEventListener('dragover', (event) => {
  if (!event.dataTransfer?.types.includes('Files')) return;
  event.preventDefault();
  viewport.classList.add('dragging');
});
viewport.addEventListener('dragleave', (event) => {
  if (!(event.relatedTarget instanceof Node) || !viewport.contains(event.relatedTarget)) {
    viewport.classList.remove('dragging');
  }
});
viewport.addEventListener('drop', (event) => {
  event.preventDefault();
  viewport.classList.remove('dragging');
  const file = event.dataTransfer?.files[0];
  if (file) void loadMap('height', file);
});

exportButton.addEventListener('click', () => {
  if (!renderer || !heightMap) return;
  try {
    paint();
    downloadNormal(heightMap, renderedDepth, renderer.readRgb(renderedDepth));
    updateStatus(`${renderedDepth}-bit PNG ready.`);
  } catch (error) {
    reportError(error);
  }
});

canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  renderer = null;
  exportButton.disabled = true;
  updateStatus('The GPU connection was lost. Waiting for it to recover…', true);
});
canvas.addEventListener('webglcontextrestored', () => {
  if (initializeGpu()) updateStatus('GPU connection restored.');
});

new ResizeObserver(() => schedulePaint()).observe(viewport);
window.addEventListener('resize', () => schedulePaint());
initializeGpu();
