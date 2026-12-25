import { NormalGpu, type FilterSettings } from './gpu';
import { downloadNormal, readColorMap, readDroppedPng, readMap, type ColorMap, type SourceMap } from './png';
import type { ModelPreview } from './model-preview';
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
const colorInput = byId<HTMLInputElement>('color');
const removeColor = byId<HTMLButtonElement>('remove-color');
const cutout = byId<HTMLInputElement>('cutout');
const exportButton = byId<HTMLButtonElement>('export');
const mode = byId<HTMLSelectElement>('mode');
const strength = byId<HTMLInputElement>('strength');
const noise = byId<HTMLInputElement>('noise');
const wrapX = byId<HTMLInputElement>('wrap-x');
const wrapY = byId<HTMLInputElement>('wrap-y');
const depth = byId<HTMLSelectElement>('depth');
const normalY = byId<HTMLSelectElement>('normal-y');
const show2d = byId<HTMLButtonElement>('show-2d');
const show3d = byId<HTMLButtonElement>('show-3d');
const modelTools = byId('model-tools');
const modelDisplay = byId<HTMLSelectElement>('model-display');
const modelInput = byId<HTMLInputElement>('model');
const modelName = byId('model-name');
const resetModel = byId<HTMLButtonElement>('reset-model');

let heightMap: SourceMap | null = null;
let roughnessMap: SourceMap | null = null;
let colorMap: ColorMap | null = null;
let colorRequest = 0;
let renderer: NormalGpu | null = null;
let renderedSettings: FilterSettings | null = null;
let renderFrame = 0;
let dirty = true;
let mode3d = false;
let modelPreview: ModelPreview | null = null;
let previewRequest = 0;
let modelRequest = 0;
let selectedModel: string | null = null;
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
    yDown: normalY.value === 'down',
    depth: depth.value === '16' ? 16 : 8,
  };
}

function restoreSettings(saved: FilterSettings) {
  mode.value = String(saved.mode);
  strength.value = String(saved.strength);
  noise.value = String(saved.noiseDegrees);
  wrapX.checked = saved.wrapX;
  wrapY.checked = saved.wrapY;
  normalY.value = saved.yDown ? 'down' : 'up';
  depth.value = String(saved.depth);
}

function refreshControls() {
  byId('height-name').textContent = heightMap?.name ?? 'Choose PNG';
  byId('roughness-name').textContent = roughnessMap?.name ?? 'Choose PNG';
  removeRoughness.hidden = !roughnessMap;
  byId('color-name').textContent = colorMap?.name ?? 'Choose PNG';
  removeColor.hidden = !colorMap;
  byId('cutout-control').hidden = !colorMap?.hasTransparency;
  canvas.hidden = !heightMap && !mode3d;
  canvas.tabIndex = mode3d ? 0 : -1;
  canvas.setAttribute('aria-label', mode3d ? 'Interactive 3D normal map preview' : 'Generated normal map');
  empty.hidden = Boolean(heightMap) || mode3d;
  modelTools.hidden = !mode3d;
  modelName.textContent = selectedModel ?? 'Cube';
  resetModel.disabled = !selectedModel;
  viewport.classList.toggle('model', mode3d);
  show2d.setAttribute('aria-pressed', String(!mode3d));
  show3d.setAttribute('aria-pressed', String(mode3d));
  dimensions.textContent = heightMap
    ? `${heightMap.width} × ${heightMap.height} · ${heightMap.depth}-bit height`
    : '';
  exportButton.disabled = !renderer || !heightMap || dirty;
}

function generateNormals(gpu: NormalGpu) {
  if (!heightMap) return null;
  if (dirty || !renderedSettings) {
    const next = settings();
    gpu.generate(next);
    renderedSettings = next;
    dirty = false;
  }
  return renderedSettings;
}

function paint() {
  if (!renderer) return;
  const rendered = generateNormals(renderer);
  exportButton.disabled = !rendered;

  if (mode3d && modelPreview) {
    const width = Math.max(1, viewport.clientWidth);
    const height = Math.max(1, viewport.clientHeight);
    const ratio = Math.min(devicePixelRatio, renderer.maxSize / Math.max(width, height));
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    modelPreview.render(
      rendered ? renderer.lightingTexture(rendered.depth) : null,
      Math.max(1, Math.round(width * ratio)),
      Math.max(1, Math.round(height * ratio)),
      {
        cutout: Boolean(colorMap?.hasTransparency && cutout.checked),
        worldNormals: modelDisplay.value === 'world-normals',
        yDown: rendered?.yDown ?? false,
      },
    );
    return;
  }
  if (!heightMap || !rendered) return;

  const availableWidth = Math.max(1, viewport.clientWidth - 40);
  const availableHeight = Math.max(1, viewport.clientHeight - 40);
  const fit = Math.min(availableWidth / heightMap.width, availableHeight / heightMap.height);
  const width = Math.max(1, Math.round(heightMap.width * fit));
  const height = Math.max(1, Math.round(heightMap.height * fit));
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;

  const pixelRatio = Math.min(devicePixelRatio, renderer.maxSize / Math.max(width, height));
  renderer.show(rendered.depth, Math.max(1, Math.round(width * pixelRatio)), Math.max(1, Math.round(height * pixelRatio)));
}

function schedulePaint(regenerate = false) {
  if (regenerate) dirty = true;
  if (renderFrame) return;
  renderFrame = requestAnimationFrame(() => {
    renderFrame = 0;
    try {
      paint();
    } catch (error) {
      if (mode3d) usePreviewMode(false);
      exportButton.disabled = !heightMap || dirty;
      reportError(error);
    }
  });
}

function usePreviewMode(use3d: boolean) {
  mode3d = use3d;
  modelPreview?.setActive(use3d);
  refreshControls();
  schedulePaint();
}

async function open3d() {
  if (!renderer) return;
  const gpu = renderer;
  const request = ++previewRequest;
  try {
    if (!modelPreview) {
      const { ModelPreview } = await import('./model-preview');
      if (request !== previewRequest || renderer !== gpu) return;
      modelPreview = new ModelPreview(canvas, gpu.gl, () => {
        if (mode3d) schedulePaint();
      });
      if (colorMap) modelPreview.setColor(colorMap);
    }
    usePreviewMode(true);
  } catch (error) {
    reportError(error);
  }
}

async function loadModel(file: File) {
  if (!modelPreview) return;
  const preview = modelPreview;
  const request = ++modelRequest;
  updateStatus('Reading GLB model…');
  let model;
  try {
    const { readModel, disposeGeometry } = await import('./model-preview');
    model = await readModel(file);
    if (request !== modelRequest) {
      disposeGeometry(model);
      return;
    }

    const result = preview.setModel(model);
    selectedModel = file.name;
    refreshControls();
    schedulePaint();
    if (!result.mapped) {
      updateStatus('Model loaded. It has no UV coordinates for preview textures.', true);
    } else if (result.missingUvs) {
      updateStatus('Model loaded. Meshes without UV coordinates use the plain material.');
    } else {
      updateStatus('Model loaded.');
    }
  } catch (error) {
    if (model) {
      const { disposeGeometry } = await import('./model-preview');
      disposeGeometry(model);
    }
    if (request === modelRequest) reportError(error);
  }
}

function sameSize(a: SourceMap, b: SourceMap) {
  return a.width === b.width && a.height === b.height;
}

async function loadMap(kind: keyof typeof revisions, file: File, fromPreview = false) {
  if (!renderer) {
    updateStatus('WebGL2 is unavailable. Reload the page once your GPU is available.', true);
    return;
  }
  const currentRenderer = renderer;
  const revision = ++revisions[kind];
  const label = kind === 'height' ? 'height' : 'roughness';
  updateStatus(fromPreview ? 'Reading PNG…' : `Reading ${label} PNG…`);

  try {
    const input = fromPreview
      ? await readDroppedPng(file, currentRenderer.maxSize)
      : { map: await readMap(file, currentRenderer.maxSize) };
    if (revision !== revisions[kind] || renderer !== currentRenderer) return;

    if ('settings' in input) {
      restoreSettings(input.settings);
      schedulePaint(true);
      updateStatus(heightMap ? 'Normal Map settings restored.' : 'Normal Map settings restored. Choose a height PNG to generate normals.');
      return;
    }

    const { map } = input;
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

async function loadColor(file: File) {
  if (!renderer) {
    updateStatus('WebGL2 is unavailable. Reload the page once your GPU is available.', true);
    return;
  }
  const request = ++colorRequest;
  updateStatus('Reading color PNG…');

  try {
    const map = await readColorMap(file, renderer.maxSize);
    if (request !== colorRequest) return;
    modelPreview?.setColor(map);
    colorMap = map;
    refreshControls();
    if (mode3d) schedulePaint();
    updateStatus('Color map loaded for the 3D preview.');
  } catch (error) {
    if (request === colorRequest) reportError(error);
  }
}

function wireFile(input: HTMLInputElement, load: (file: File) => Promise<void>) {
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = '';
    if (file) void load(file);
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

wireFile(heightInput, (file) => loadMap('height', file));
wireFile(roughnessInput, (file) => loadMap('roughness', file));
wireFile(colorInput, loadColor);
byId('browse').addEventListener('click', () => heightInput.click());

show2d.addEventListener('click', () => {
  previewRequest++;
  usePreviewMode(false);
});
show3d.addEventListener('click', () => void open3d());
modelInput.addEventListener('change', () => {
  const file = modelInput.files?.[0];
  modelInput.value = '';
  if (file) void loadModel(file);
});
resetModel.addEventListener('click', () => {
  modelRequest++;
  modelPreview?.setModel(null);
  selectedModel = null;
  refreshControls();
  schedulePaint();
  updateStatus('Cube restored.');
});

removeRoughness.addEventListener('click', () => {
  revisions.roughness++;
  renderer?.setRoughness(null);
  roughnessMap = null;
  schedulePaint(true);
  refreshControls();
  updateStatus('Roughness map removed.');
});

removeColor.addEventListener('click', () => {
  colorRequest++;
  modelPreview?.setColor(null);
  colorMap = null;
  refreshControls();
  if (mode3d) schedulePaint();
  updateStatus('Color map removed.');
});
cutout.addEventListener('change', () => schedulePaint());
modelDisplay.addEventListener('change', () => schedulePaint());

for (const control of [mode, strength, noise, wrapX, wrapY, depth, normalY]) {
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
  if (!file) return;
  if (mode3d && /\.glb$/i.test(file.name)) void loadModel(file);
  else void loadMap('height', file, true);
});

exportButton.addEventListener('click', () => {
  if (!renderer || !heightMap) return;
  try {
    const rendered = generateNormals(renderer);
    if (!rendered) return;
    downloadNormal(heightMap, rendered, renderer.readRgb(rendered.depth));
    updateStatus(`${rendered.depth}-bit PNG ready.`);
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
