# Normal Map

A browser-based normal-map generator with WebGL2 filters and 8- and 16-bit PNG import and export.

## Run in VS Code

Open this folder in VS Code and use the integrated terminal with Node.js 22.12 or newer.

```sh
npm ci
npm run dev
```

Open the URL Vite prints. Choose a height PNG or drop it onto the preview. The optional roughness PNG must match the height map's dimensions. The app reads grayscale samples or the red channel of color PNGs as linear texture data.

Standard, High pass, and Low pass use PixelGraph's 3×3 Sobel weights. Wrap can be set independently on each axis. Noise specifies the maximum angle per rotation axis in degrees. An optional perceptual roughness map scales that limit by the square of each pixel’s normalized value. Noise is stable across redraws and exports. The export uses the height map's dimensions and the selected RGB PNG precision. It encodes all three tangent-space channels as signed values remapped to RGB. **Normal Y** defaults to **DirectX (Y down)**. Choose **OpenGL (Y up)** to flip the green channel. The 3D preview compensates for the selected convention so both settings give the same lighting. A flat map exports as `(128, 128, 255)` at 8 bits and `(32768, 32768, 65535)` at 16 bits.

## Preview in 3D

Select **3D** to see the normal map on a cube. Drag to orbit and scroll or pinch to zoom. **Load GLB** opens a local glTF 2.0 binary model and frames it in the view. **Reset to cube** restores the default geometry.

**Color** accepts an optional 8- or 16-bit PNG as the 3D base color. If it has transparent pixels, **Cutout** hides texels below 50% alpha by default. Uncheck **Cutout** to view the same color texture on a solid surface. Color has its own resolution and affects only the 3D preview.

The preview uses a neutral material when Color is absent. It applies color and generated normals to meshes with a primary UV set. Geometry buffers must be embedded. External texture references are allowed, and the preview skips loading the model’s textures. Models render in their default pose. Draco- and Meshopt-compressed geometry require an uncompressed export for this viewer. The preview mode has no effect on the PNG download.

## Build and host

```sh
npm run build
npm run preview
```

Deploy the contents of `dist/` to a static host. To deploy under a URL subpath, pass the deployment path to Vite with `npx vite build --base /your-path/`. The app requires WebGL2. The host serves only static files and all image processing is local to the browser.

## Filter references

- [PixelGraph NormalMapProcessor](https://github.com/Null-MC/PixelGraph/blob/main/PixelGraph.Common/ImageProcessors/NormalMapProcessor.cs)
- [PixelGraph NormalRotateProcessor](https://github.com/Null-MC/PixelGraph/blob/main/PixelGraph.Common/ImageProcessors/NormalRotateProcessor.cs)
