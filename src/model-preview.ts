import {
  Box3,
  BoxGeometry,
  BufferGeometry,
  Color,
  DataTexture,
  DirectionalLight,
  DoubleSide,
  ExternalTexture,
  Group,
  HemisphereLight,
  Light,
  LoadingManager,
  Material,
  Mesh,
  MeshStandardMaterial,
  NearestFilter,
  Object3D,
  PerspectiveCamera,
  Scene,
  Sphere,
  SRGBColorSpace,
  Vector2,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { ColorMap } from './png';

type ModelMesh = Mesh<BufferGeometry, Material | Material[]>;

function isMesh(object: Object3D): object is ModelMesh {
  return (object as Mesh).isMesh === true;
}

export function disposeGeometry(model: Object3D) {
  const geometries = new Set<BufferGeometry>();
  model.traverse((object) => {
    if ('geometry' in object && object.geometry instanceof BufferGeometry) {
      geometries.add(object.geometry);
    }
  });
  for (const geometry of geometries) geometry.dispose();
}

export class ModelPreview {
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(36, 1, 0.02, 100);
  private readonly renderer: WebGLRenderer;
  private readonly controls: OrbitControls;
  private readonly normalMap = new ExternalTexture();
  private readonly showWorldNormals = { value: false };
  private colorTexture: DataTexture | null = null;
  private readonly plainMaterial = new MeshStandardMaterial({
    color: 0xbfc8d4,
    roughness: 0.56,
    side: DoubleSide,
  });
  private readonly gltfMaterial = this.plainMaterial.clone();
  private readonly gltfDerivativeMaterial = this.plainMaterial.clone();
  private readonly cube = new Mesh(new BoxGeometry(1, 1, 1), this.plainMaterial);
  private mappedMeshes: { mesh: ModelMesh; material: MeshStandardMaterial }[] = [];
  private imported: Group | null = null;
  private needsFrame = true;

  constructor(canvas: HTMLCanvasElement, context: WebGL2RenderingContext, redraw: () => void) {
    this.renderer = new WebGLRenderer({ canvas, context });
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enablePan = false;
    this.controls.addEventListener('change', redraw);

    for (const material of [this.plainMaterial, this.gltfMaterial, this.gltfDerivativeMaterial]) {
      material.onBeforeCompile = (shader) => {
        shader.uniforms.showWorldNormals = this.showWorldNormals;
        shader.fragmentShader = 'uniform bool showWorldNormals;\n' + shader.fragmentShader.replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          if (showWorldNormals) {
            vec3 worldNormal = transformNormalByInverseViewMatrix(normal, viewMatrix);
            gl_FragColor = vec4(worldNormal * 0.5 + 0.5, 1.0);
            return;
          }`,
        );
      };
    }

    // Use top-origin UVs for the cube, consistent with imported glTF meshes.
    const uv = this.cube.geometry.attributes.uv;
    for (let index = 0; index < uv.count; index++) {
      uv.setY(index, 1 - uv.getY(index));
    }
    const lamp = new DirectionalLight(0xfff3e6, 3);
    lamp.position.set(-3, 5, 4);
    this.scene.background = new Color(0x191e27);
    this.scene.add(this.cube, lamp, new HemisphereLight(0xe5eeff, 0x42414a, 1.25));
  }

  setActive(active: boolean) {
    this.controls.enabled = active;
    this.renderer.domElement.style.touchAction = active ? 'none' : '';
  }

  setColor(map: ColorMap | null) {
    const oldTexture = this.colorTexture;
    const texture = map ? new DataTexture(map.rgba, map.width, map.height) : null;

    if (texture) {
      // Cube and glTF UVs both use v = 0 for the first PNG row.
      texture.colorSpace = SRGBColorSpace;
      texture.minFilter = NearestFilter;
      texture.magFilter = NearestFilter;
      texture.needsUpdate = true;
    }
    this.colorTexture = texture;
    for (const material of [this.gltfMaterial, this.gltfDerivativeMaterial]) {
      material.map = texture;
      material.color.copy(this.plainMaterial.color);
      if (texture) material.color.setHex(0xffffff);
      material.needsUpdate = true;
    }
    oldTexture?.dispose();
  }

  setModel(model: Group | null) {
    let container: Group | null = null;
    const meshes: { mesh: ModelMesh; material: MeshStandardMaterial }[] = [];
    let missingUvs = 0;

    if (model) {
      const bounds = new Box3().setFromObject(model).getBoundingSphere(new Sphere());
      if (!(bounds.radius > 0) || !Number.isFinite(bounds.radius)) {
        throw new Error('The GLB has no usable mesh bounds.');
      }
      container = new Group();
      container.scale.setScalar(1 / bounds.radius);
      container.position.copy(bounds.center).multiplyScalar(-1 / bounds.radius);
      model.traverse((object) => {
        if (object instanceof Light) object.intensity = 0;
        if (!isMesh(object)) return;
        if (!object.geometry.hasAttribute('normal')) object.geometry.computeVertexNormals();
        if (object.geometry.hasAttribute('uv')) {
          const material = object.geometry.hasAttribute('tangent') ? this.gltfMaterial : this.gltfDerivativeMaterial;
          meshes.push({ mesh: object, material });
        } else {
          missingUvs++;
        }
        object.material = this.plainMaterial;
      });
      if (!meshes.length && !missingUvs) {
        throw new Error('The GLB does not contain any triangle meshes.');
      }
      container.add(model);
    }

    if (this.imported) {
      this.scene.remove(this.imported);
      disposeGeometry(this.imported);
    }
    this.imported = container;
    this.mappedMeshes = meshes;
    this.cube.visible = !container;
    if (container) this.scene.add(container);
    this.needsFrame = true;
    return { mapped: meshes.length, missingUvs };
  }

  render(
    texture: WebGLTexture | null,
    width: number,
    height: number,
    options: { cutout: boolean; worldNormals: boolean; yDown: boolean },
  ) {
    this.normalMap.sourceTexture = texture;
    this.showWorldNormals.value = options.worldNormals;
    this.gltfMaterial.normalScale.y = options.yDown ? -1 : 1;
    // Three.js uses the opposite Y sign for glTF meshes with derived tangents.
    this.gltfDerivativeMaterial.normalScale.y = -this.gltfMaterial.normalScale.y;
    const mapped = Boolean(texture || this.colorTexture);
    for (const material of [this.gltfMaterial, this.gltfDerivativeMaterial]) {
      const map = texture ? this.normalMap : null;
      material.alphaTest = this.colorTexture && options.cutout ? 0.5 : 0;
      if (material.normalMap !== map) {
        material.normalMap = map;
        material.needsUpdate = true;
      }
    }
    this.cube.material = mapped ? this.gltfDerivativeMaterial : this.plainMaterial;
    for (const { mesh, material } of this.mappedMeshes) {
      mesh.material = mapped ? material : this.plainMaterial;
    }

    this.renderer.resetState();
    const size = this.renderer.getSize(new Vector2());
    if (size.x !== width || size.y !== height || this.renderer.domElement.width !== width ||
        this.renderer.domElement.height !== height) {
      this.renderer.setSize(width, height, false);
    }
    this.camera.aspect = width / height;
    if (this.needsFrame) this.frameModel();
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
  }

  private frameModel() {
    const halfFov = this.camera.fov * Math.PI / 360;
    const fitAngle = Math.min(halfFov, Math.atan(Math.tan(halfFov) * this.camera.aspect));
    const radius = this.imported ? 1 : Math.sqrt(3) / 2;
    const distance = 1.1 * radius / Math.sin(fitAngle);
    this.controls.target.set(0, 0, 0);
    this.controls.minDistance = 1.05 * radius;
    this.controls.maxDistance = 4 * distance;
    this.camera.far = this.controls.maxDistance + 2 * radius;
    this.camera.position.set(1.65, 1.2, 2.4).normalize().multiplyScalar(distance);
    this.needsFrame = false;
    this.controls.update();
  }
}

export async function readModel(file: File) {
  const data = await file.arrayBuffer();
  const header = new DataView(data);
  if (data.byteLength < 20 || header.getUint32(0, true) !== 0x46546c67 ||
      header.getUint32(4, true) !== 2 || header.getUint32(8, true) !== data.byteLength) {
    throw new Error('Choose a valid glTF 2.0 binary (.glb) file.');
  }
  const jsonLength = header.getUint32(12, true);
  if (header.getUint32(16, true) !== 0x4e4f534a || jsonLength > data.byteLength - 20) {
    throw new Error('The GLB model header is invalid.');
  }
  const manifest = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, jsonLength)));
  const buffers = manifest.buffers ?? [];
  if (buffers.some(({ uri }: { uri?: string }) => uri !== undefined && !/^data:/i.test(uri))) {
    throw new Error('Choose a GLB with embedded geometry buffers.');
  }

  const unsupportedGeometry = ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_meshopt_compression'];
  if (manifest.extensionsUsed?.some((name: string) => unsupportedGeometry.includes(name))) {
    throw new Error('Export this GLB without Draco or Meshopt compression to preview it.');
  }

  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const manager = new LoadingManager();
  manager.setURLModifier((url) => {
    if (!/^data:/i.test(url)) throw new Error('Choose a GLB with embedded geometry buffers.');
    return url;
  });
  const loader = new GLTFLoader(manager);
  // The preview replaces imported materials, so their images never need to load.
  const placeholder = new MeshStandardMaterial();
  loader.register(() => ({
    name: 'normal-map-preview-material',
    loadMaterial: () => Promise.resolve(placeholder),
  }));
  try {
    const { scene } = await loader.parseAsync(data, '');
    const materials = new Set<Material>();
    scene.traverse((object) => {
      if ('material' in object) {
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          if (material instanceof Material) materials.add(material);
        }
      }
    });
    for (const material of materials) material.dispose();
    return scene;
  } finally {
    placeholder.dispose();
  }
}
