# Normal Map

A browser-based normal-map generator with WebGL2 filters and 8- and 16-bit PNG import and export.

## Run in VS Code

Open this folder in VS Code and use the integrated terminal with Node.js 22.12 or newer.

```sh
npm ci
npm run dev
```

Open the URL Vite prints. Choose a height PNG or drop it onto the preview. The optional roughness PNG must match the height map's dimensions. The app reads grayscale samples or the red channel of color PNGs as linear texture data.

Standard, High pass, and Low pass use PixelGraph's 3×3 Sobel weights. Wrap can be set independently on each axis. Noise specifies the maximum angle per rotation axis in degrees. An optional roughness map scales that limit per pixel. Noise is stable across redraws and exports. The export uses the height map's dimensions and the selected RGB PNG precision.

## Build and host

```sh
npm run build
npm run preview
```

Deploy the contents of `dist/` to a static host. To deploy under a URL subpath, pass the deployment path to Vite with `npx vite build --base /your-path/`. The app requires WebGL2. The host serves only static files and all image processing is local to the browser.

## Filter references

- [PixelGraph NormalMapProcessor](https://github.com/Null-MC/PixelGraph/blob/main/PixelGraph.Common/ImageProcessors/NormalMapProcessor.cs)
- [PixelGraph NormalRotateProcessor](https://github.com/Null-MC/PixelGraph/blob/main/PixelGraph.Common/ImageProcessors/NormalRotateProcessor.cs)
