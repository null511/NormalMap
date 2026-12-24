import type { BitDepth, SourceMap } from './png';
import fullscreenSource from './shaders/fullscreen.vert?raw';
import normalSource from './shaders/normal.frag?raw';
import previewSource from './shaders/preview.frag?raw';

export interface FilterSettings {
  mode: number;
  strength: number;
  noiseDegrees: number;
  wrapX: boolean;
  wrapY: boolean;
  yDown: boolean;
  depth: BitDepth;
}

export class NormalGpu {
  readonly maxSize: number;
  readonly gl: WebGL2RenderingContext;
  private readonly normalProgram: WebGLProgram;
  private readonly previewProgram: WebGLProgram;
  private readonly framebuffer: WebGLFramebuffer;
  private heightTexture: WebGLTexture | null = null;
  private roughnessTexture: WebGLTexture | null = null;
  private outputTexture: WebGLTexture | null = null;
  private lightingTarget: { framebuffer: WebGLFramebuffer; texture: WebGLTexture } | null = null;
  private lightingDirty = true;
  private width = 0;
  private height = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: true });
    if (!gl) throw new Error('WebGL2 is required to generate normal maps.');
    this.gl = gl;
    const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
    this.maxSize = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), viewport[0], viewport[1]);
    const framebuffer = gl.createFramebuffer();
    if (!framebuffer) throw new Error('Could not create a GPU framebuffer.');
    this.framebuffer = framebuffer;
    this.normalProgram = this.createProgram(normalSource);
    this.previewProgram = this.createProgram(previewSource);
  }

  setHeight(map: SourceMap) {
    const gl = this.gl;
    const height = this.createTexture(map.width, map.height, map.samples);
    try {
      if (!this.outputTexture || this.width !== map.width || this.height !== map.height) {
        this.resizeOutput(map.width, map.height);
      }
    } catch (error) {
      gl.deleteTexture(height);
      throw error;
    }

    gl.deleteTexture(this.heightTexture);
    this.heightTexture = height;
    this.width = map.width;
    this.height = map.height;
  }

  setRoughness(map: SourceMap | null) {
    const texture = map ? this.createTexture(map.width, map.height, map.samples) : null;
    this.gl.deleteTexture(this.roughnessTexture);
    this.roughnessTexture = texture;
  }

  generate(settings: FilterSettings) {
    const gl = this.gl;
    const program = this.normalProgram;
    this.beginPass(this.framebuffer, this.width, this.height);
    gl.useProgram(program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.heightTexture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.roughnessTexture ?? this.heightTexture);
    gl.uniform1i(gl.getUniformLocation(program, 'heightMap'), 0);
    gl.uniform1i(gl.getUniformLocation(program, 'roughnessMap'), 1);
    gl.uniform2i(gl.getUniformLocation(program, 'size'), this.width, this.height);
    gl.uniform2i(gl.getUniformLocation(program, 'wrapEdges'), +settings.wrapX, +settings.wrapY);
    gl.uniform1i(gl.getUniformLocation(program, 'mode'), settings.mode);
    gl.uniform1i(gl.getUniformLocation(program, 'hasRoughness'), +Boolean(this.roughnessTexture));
    gl.uniform1i(gl.getUniformLocation(program, 'yDown'), +settings.yDown);
    gl.uniform1i(gl.getUniformLocation(program, 'export8Bit'), +(settings.depth === 8));
    gl.uniform1f(gl.getUniformLocation(program, 'strength'), settings.strength);
    gl.uniform1f(gl.getUniformLocation(program, 'noiseDegrees'), settings.noiseDegrees);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.checkError('Could not generate the normal map');
    this.lightingDirty = true;
  }

  show(depth: BitDepth, width: number, height: number) {
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    this.beginPass(null, width, height);
    this.drawEncodedNormals(depth, true);
  }

  lightingTexture(depth: BitDepth) {
    if (!this.lightingTarget) this.lightingTarget = this.createLightingTarget();
    const { framebuffer, texture } = this.lightingTarget;
    if (this.lightingDirty) {
      this.beginPass(framebuffer, this.width, this.height);
      this.drawEncodedNormals(depth, false);
      this.checkError('Could not prepare the normal map for the 3D preview');
      this.lightingDirty = false;
    }
    return texture;
  }

  private beginPass(framebuffer: WebGLFramebuffer | null, width: number, height: number) {
    const gl = this.gl;
    // Three.js and the full-screen passes use the same context.
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.DITHER);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.colorMask(true, true, true, true);
  }

  private drawEncodedNormals(depth: BitDepth, flipY: boolean) {
    const gl = this.gl;
    gl.useProgram(this.previewProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.outputTexture);
    gl.uniform1i(gl.getUniformLocation(this.previewProgram, 'normalMap'), 0);
    gl.uniform1f(gl.getUniformLocation(this.previewProgram, 'maxCode'), depth === 8 ? 255 : 65535);
    gl.uniform1i(gl.getUniformLocation(this.previewProgram, 'flipY'), +flipY);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private createLightingTarget() {
    const gl = this.gl;
    const framebuffer = gl.createFramebuffer();
    const texture = gl.createTexture();
    try {
      if (!framebuffer || !texture) throw new Error('Could not allocate the 3D preview texture.');
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const format = gl.getExtension('EXT_color_buffer_float') ? gl.RGBA16F : gl.RGBA8;
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, this.width, this.height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      this.checkError('Could not allocate the 3D preview texture');
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        throw new Error('The 3D preview texture is incomplete.');
      }
      return { framebuffer, texture };
    } catch (error) {
      gl.deleteTexture(texture);
      gl.deleteFramebuffer(framebuffer);
      throw error;
    }
  }

  readRgb(depth: BitDepth) {
    const gl = this.gl;
    const rgb = depth === 8
      ? new Uint8Array(this.width * this.height * 3)
      : new Uint16Array(this.width * this.height * 3);
    const rowsPerRead = 64;
    const rgba = new Uint32Array(this.width * Math.min(this.height, rowsPerRead) * 4);
    let destination = 0;

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    for (let y = 0; y < this.height; y += rowsPerRead) {
      const rows = Math.min(rowsPerRead, this.height - y);
      // UNSIGNED_INT is the portable WebGL2 read format for unsigned integer targets.
      gl.readPixels(0, y, this.width, rows, gl.RGBA_INTEGER, gl.UNSIGNED_INT, rgba);
      this.checkError('Could not read the normal map from the GPU');
      for (let index = 0; index < this.width * rows * 4; index += 4) {
        rgb[destination++] = rgba[index];
        rgb[destination++] = rgba[index + 1];
        rgb[destination++] = rgba[index + 2];
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return rgb;
  }

  private resizeOutput(width: number, height: number) {
    const gl = this.gl;
    const output = this.createTexture(width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, output, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.outputTexture, 0);
      gl.deleteTexture(output);
      throw new Error('The GPU could not allocate the normal map.');
    }
    gl.deleteTexture(this.outputTexture);
    this.outputTexture = output;
    if (this.lightingTarget) {
      gl.deleteFramebuffer(this.lightingTarget.framebuffer);
      gl.deleteTexture(this.lightingTarget.texture);
      this.lightingTarget = null;
    }
  }

  private createTexture(width: number, height: number, samples?: Uint16Array) {
    const gl = this.gl;
    const texture = gl.createTexture();
    if (!texture) throw new Error('The GPU could not create a texture.');
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (samples) {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16UI, width, height, 0, gl.RED_INTEGER, gl.UNSIGNED_SHORT, samples);
    } else {
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16UI, width, height);
    }
    try {
      this.checkError('The GPU could not allocate a texture');
    } catch (error) {
      gl.deleteTexture(texture);
      throw error;
    }
    return texture;
  }

  private createProgram(fragment: string) {
    const gl = this.gl;
    const vertexShader = this.compile(gl.VERTEX_SHADER, fullscreenSource);
    const fragmentShader = this.compile(gl.FRAGMENT_SHADER, fragment);
    const program = gl.createProgram();
    if (!program) throw new Error('Could not create the shader program.');
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const error = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(`Could not link the shader program. ${error ?? ''}`);
    }
    return program;
  }

  private compile(type: number, source: string) {
    const gl = this.gl;
    const shader = gl.createShader(type);
    if (!shader) throw new Error('Could not create the shader.');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const error = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`Could not compile the shader. ${error ?? ''}`);
    }
    return shader;
  }

  private checkError(message: string) {
    const gl = this.gl;
    const error = gl.getError();
    if (error !== gl.NO_ERROR) throw new Error(`${message} (WebGL error ${error}).`);
  }
}
