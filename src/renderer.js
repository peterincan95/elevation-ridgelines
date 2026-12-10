// WebGL2: holds the elevation mosaic and colormap textures and draws the ridgelines.
import { VERTEX, FRAGMENT, BLUR } from "./shaders.js";
import { TILE } from "./tiles.js";

export class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false });
    if (!gl) throw new Error("webgl2");
    this.gl = gl;
    this.canvas = canvas;
    this.program = link(gl, VERTEX, FRAGMENT);
    this.uniforms = uniformsOf(gl, this.program);
    this.blurProgram = link(gl, VERTEX, BLUR);
    this.blurUniforms = uniformsOf(gl, this.blurProgram);
    this.vao = gl.createVertexArray();
    // Tilt shift draws the scene into one target, blurs across into the other, then down to the canvas
    this.targets = [makeTarget(gl), makeTarget(gl)];
    this.targetSize = { w: 0, h: 0 };
    this.elevTex = makeTexture(gl);
    this.rampTex = makeTexture(gl);
    this.mosaic = { w: 0, h: 0 };
    this.rampTexels = 1;
    this.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  }

  resize(w, h) {
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  /** Size the mosaic for cols × rows tiles (contents undefined until tiles are put). */
  allocMosaic(cols, rows) {
    const gl = this.gl;
    const w = cols * TILE;
    const h = rows * TILE;
    gl.bindTexture(gl.TEXTURE_2D, this.elevTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, w, h, 0, gl.RED, gl.FLOAT, null);
    this.mosaic = { w, h };
  }

  putTile(col, row, data) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.elevTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, col * TILE, row * TILE, TILE, TILE, gl.RED, gl.FLOAT, data);
  }

  /** stops: string of 6-digit hex colours, low to high. */
  setRamp(stops) {
    const gl = this.gl;
    const n = stops.length / 6;
    const px = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < 3; c++) px[i * 4 + c] = parseInt(stops.substr(i * 6 + c * 2, 2), 16);
      px[i * 4 + 3] = 255;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.rampTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, n, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
    this.rampTexels = n;
  }

  draw(u) {
    const gl = this.gl;
    const U = this.uniforms;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const blur = u.blurPx >= 0.5;
    if (blur && (this.targetSize.w !== W || this.targetSize.h !== H)) {
      for (const t of this.targets) {
        gl.bindTexture(gl.TEXTURE_2D, t.tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      }
      this.targetSize = { w: W, h: H };
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, blur ? this.targets[0].fbo : null);
    gl.viewport(0, 0, W, H);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.elevTex);
    gl.uniform1i(U.uElev, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.rampTex);
    gl.uniform1i(U.uRamp, 1);

    gl.uniform2f(U.uRes, this.canvas.width, this.canvas.height);
    gl.uniform2f(U.uMosaicSize, this.mosaic.w, this.mosaic.h);
    gl.uniform2f(U.uCenterTex, u.centerTex[0], u.centerTex[1]);
    gl.uniform1f(U.uTexPerPx, u.texPerPx);
    gl.uniform1f(U.uHalfPx, u.halfPx);
    gl.uniform1f(U.uCenterRow, u.centerRow);
    gl.uniform1i(U.uParity, u.parity);
    gl.uniform1f(U.uFade, u.fade);
    gl.uniform1f(U.uPxPerM, u.pxPerM);
    gl.uniform1f(U.uBasePx, u.basePx);
    gl.uniform1f(U.uMaxH, u.maxH);
    gl.uniform1f(U.uSea, u.sea);
    gl.uniform1f(U.uFloor, u.floor);
    gl.uniform1f(U.uMaxM, u.maxM);
    gl.uniform1f(U.uColorMax, u.colorMax);
    gl.uniform1f(U.uGamma, u.gamma);
    gl.uniform1f(U.uRampTexels, this.rampTexels);
    gl.uniform1i(U.uReverse, u.reverse ? 1 : 0);
    gl.uniform3f(U.uBg, u.bg[0], u.bg[1], u.bg[2]);
    gl.uniform1f(U.uShadowStrength, u.shadowStrength);
    gl.uniform1f(U.uShadowPx, u.shadowPx);
    gl.uniform3f(U.uMist, u.mist[0], u.mist[1], u.mist[2]);
    gl.uniform1f(U.uMistStrength, u.mistStrength);
    gl.uniform1f(U.uMistCurve, Math.max(u.mistCurve, 0.05));
    gl.uniform1f(U.uTiltFocus, u.tiltFocus);
    gl.uniform1f(U.uTiltFalloff, u.tiltFalloff);
    gl.uniform1f(U.uVignette, u.vignette);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!blur) return;

    const B = this.blurUniforms;
    gl.useProgram(this.blurProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(B.uSrc, 0);
    gl.uniform1f(B.uMaxR, u.blurPx);
    gl.bindTexture(gl.TEXTURE_2D, this.targets[0].tex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.targets[1].fbo);
    gl.uniform2f(B.uDir, 1, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, this.targets[1].tex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.uniform2f(B.uDir, 0, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

function uniformsOf(gl, program) {
  const out = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const { name } = gl.getActiveUniform(program, i);
    out[name] = gl.getUniformLocation(program, name);
  }
  return out;
}

/** A colour texture with a framebuffer drawing into it; sized on first use. */
function makeTarget(gl) {
  const tex = makeTexture(gl);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { tex, fbo };
}

function makeTexture(gl) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

function link(gl, vsSrc, fsSrc) {
  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}
