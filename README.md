# Normal Map

Generate tangent-space normal maps from 8- or 16-bit height PNGs. Filtering, preview, and export run in your browser with WebGL2.

[Open Normal Map on GitHub Pages](https://null511.github.io/NormalMap/)

## Generate a normal map

1. Choose a **Height** PNG or drop it onto the preview.
2. Choose a **Sobel mode** and adjust **Strength**. **High pass** and **Low pass** place a single-pixel edge on opposite sides of a height step. Use **Wrap edges** on either axis for tiling.
3. To add fine detail, set **Noise** in degrees per axis. An optional **Roughness** PNG must match the height map’s dimensions. Each pixel’s normalized roughness is squared to scale the local noise limit.
4. Set **Normal Y** for your target. **DirectX (Y down)** is the default. Choose **OpenGL (Y up)** to flip the green channel.
5. Choose **8 bits** or **16 bits per channel** and select **Download normal PNG**. The app saves `normal.png` at the height map’s resolution with the filter settings and export precision in its PNG metadata.

![Normal Map showing a brick normal map alongside its source maps, filter controls, and export settings](./preview.png)

To reuse settings, drag an exported `normal.png` onto the 2D or 3D preview. The app restores the controls and applies them to the current height map. To reproduce a previous result, use the original height map and any roughness map you used.

Height and roughness are read as texture data from the grayscale or red channel. Noise is stable across previews and exports. Flat areas encode as RGB `(128, 128, 255)` at 8 bits and `(32768, 32768, 65535)` at 16 bits.

## Preview in 3D

- Select **3D** for a cube preview. Drag to orbit and scroll or pinch to zoom. **Load GLB** opens and frames a local model. **Reset to cube** restores the cube.
- Under **Display**, choose **World-space normals** to see the surface directions as RGB. The display applies the generated normal map and remaps each world-space component from `[-1, 1]` to `[0, 1]`. Choose **Shaded** to return to the lit view.
- Load an optional **Color** PNG for the 3D base color. It can have its own resolution. If it contains transparency, **Cutout** hides texels below 50% alpha by default. Uncheck it for a solid surface.
- Imported meshes use their primary UV set for color and normals. The viewer supplies its own material and can open GLBs that reference external textures. Geometry buffers must be embedded. Models appear in their default pose, and Draco- or Meshopt-compressed geometry requires an uncompressed export.

The 3D view accounts for the selected Y convention so lighting stays consistent. Color, cutout, and the selected preview mode affect only the preview.

## Run locally

Open this folder in VS Code and use the integrated terminal with Node.js 22.12 or newer.

```sh
npm ci
npm run dev
```

Open the URL Vite prints.

## Build and host

```sh
npm run build
npm run preview
```

Deploy the contents of `dist/` to a static host. For a subpath deployment, build with `npm run build -- --base /your-path/`. The included GitHub Actions workflow builds and publishes the GitHub Pages site.
