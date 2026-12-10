export const VERTEX = /* glsl */ `#version 300 es
void main() {
  // One triangle that covers the screen
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/*
 * Ridgelines, worked out per pixel.
 * Rows sit at fixed Web Mercator y positions, half a level-spacing apart. Even rows belong to
 * the current level; odd rows are the next level's, rising (uFade) as you zoom in.
 * A row with baseline b fills from b up to b - height(x). Rows lower on screen are nearer the
 * viewer and cover the ones behind, so each pixel walks the rows below it, nearest first,
 * compositing front to back until it is covered.
 */
export const FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D uElev;      // metres, R16F, linear
uniform sampler2D uRamp;      // colormap, 1 px high
uniform vec2 uRes;            // device px
uniform vec2 uMosaicSize;     // texels
uniform vec2 uCenterTex;      // view centre in mosaic texels
uniform float uTexPerPx;      // mosaic texels per device px
uniform float uHalfPx;        // device px between neighbouring rows (even to odd)
uniform float uCenterRow;     // view centre in row units, relative to row 0
uniform int uParity;          // parity of row 0 in the global row index
uniform float uFade;          // height multiplier for odd rows
uniform float uPxPerM;
uniform float uBasePx;
uniform float uMaxH;          // tallest possible row, device px
uniform float uSea;
uniform float uFloor;         // metres at the baseline
uniform float uMaxM;          // metres above uFloor that rows are capped at
uniform float uColorMax;
uniform float uGamma;
uniform float uRampTexels;
uniform bool uReverse;
uniform vec3 uBg;
uniform float uShadowStrength;
uniform float uShadowPx;
uniform vec3 uMist;           // mist colour
uniform float uMistStrength;  // 0 turns mist off
uniform float uMistCurve;     // over 1 keeps the lower screen clearer for longer
uniform float uTiltFocus;     // sharp band half-height, as a share of half the screen
uniform float uTiltFalloff;   // share of half the screen over which blur ramps up
uniform float uVignette;      // 0–1 darkening at the corners; 0 turns it off

out vec4 outColor; // alpha: tilt-shift blur, 0–1, for the blur passes

// Tilt-shift blur for a ridge with its baseline at screen y b: the whole ridge shares it
float tiltBlur(float b) {
  float d = abs(b - 0.5 * uRes.y) / (0.5 * uRes.y);
  return smoothstep(uTiltFocus, uTiltFocus + max(uTiltFalloff, 1e-3), d);
}

// Mist for a ridge with its baseline at screen y b: the whole ridge shares it, none at the
// bottom of the screen and thickening toward the top, so far ridges fade away
float mistAt(float b) {
  return uMistStrength * pow(clamp(1.0 - b / uRes.y, 0.0, 1.0), uMistCurve);
}

// Elevation along a row: cubic B-spline across x (smooth, like a smoothed line), linear in y.
// Returns (elevation, land coverage of this pixel column).
vec2 elevation(float tx, float ty) {
  if (ty < 0.0 || ty > uMosaicSize.y) return vec2(0.0);
  float t = tx - 0.5;
  float i = floor(t);
  float f = t - i;
  float f2 = f * f, f3 = f2 * f;
  float w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0;
  float w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  float w2 = (1.0 + 3.0 * f + 3.0 * f2 - 3.0 * f3) / 6.0;
  float w3 = f3 / 6.0;
  float g0 = w0 + w1, g1 = w2 + w3;
  float p0 = i - 0.5 + w1 / g0;
  float p1 = i + 1.5 + w3 / g1;
  float v = ty / uMosaicSize.y;
  float e0 = texture(uElev, vec2(p0 / uMosaicSize.x, v)).r;
  float e1 = texture(uElev, vec2(p1 / uMosaicSize.x, v)).r;
  float e = g0 * e0 + g1 * e1;
  // Antialiased coastline: how far this pixel is from where the profile crosses sea level
  float slopePx = abs(e1 - e0) / max(p1 - p0, 1e-3) * uTexPerPx;
  float land = clamp(0.5 + (e - uSea) / max(slopePx, 1e-3), 0.0, 1.0);
  return vec2(e, land);
}

void main() {
  float px = gl_FragCoord.x;
  float py = uRes.y - gl_FragCoord.y;
  float tx = uCenterTex.x + (px - 0.5 * uRes.x) * uTexPerPx;
  float rowAtPx = uCenterRow + (py - 0.5 * uRes.y) / uHalfPx;

  int kNear = int(floor(rowAtPx + uMaxH / uHalfPx));
  int kFar = int(ceil(rowAtPx - 0.5 / uHalfPx)); // rows whose baseline is at most half a px above

  vec3 color = vec3(0.0);
  float alpha = 0.0;
  float shadow = 0.0;
  float blur = 0.0;

  for (int n = 0; n < 160; n++) {
    int k = kNear - n;
    if (k < kFar) break;
    float amp = ((k + uParity) & 1) == 1 ? uFade : 1.0;
    if (amp < 0.002) continue;

    float b = 0.5 * uRes.y + (float(k) - uCenterRow) * uHalfPx;
    float ty = uCenterTex.y + (b - 0.5 * uRes.y) * uTexPerPx;
    vec2 el = elevation(tx, ty);
    if (el.y <= 0.0) continue;

    float h = amp * (uBasePx + clamp(el.x - uFloor, 0.0, uMaxM) * uPxPerM);
    float top = b - h;
    // Box-filtered top and bottom edges, so thin rows keep an even weight wherever they fall
    float cover = clamp(min(py + 0.5, b) - max(py - 0.5, top), 0.0, 1.0) * el.y;

    if (cover > 0.0) {
      float metres = ((b - py) / amp - uBasePx) / uPxPerM;
      float t = pow(clamp(metres / uColorMax, 0.0, 1.0), uGamma);
      if (uReverse) t = 1.0 - t;
      vec3 c = texture(uRamp, vec2((t * (uRampTexels - 1.0) + 0.5) / uRampTexels, 0.5)).rgb;
      // Shade, then mist over it, so shadows fade into the mist with their ridge
      c *= 1.0 - uShadowStrength * shadow;
      c = mix(c, uMist, mistAt(b));
      color += (1.0 - alpha) * cover * c;
      blur += (1.0 - alpha) * cover * tiltBlur(b);
      alpha += (1.0 - alpha) * cover;
      if (alpha > 0.995) break;
    }

    // This ridge shades the rows behind it, just above its crest. Only above: where the pixel is
    // level with the row's body, anything showing through is beside it (a coast end) or below it
    // (the antialiased baseline), and shading that drew dark fringes along coasts.
    float gap = max(top - py, 0.0);
    float above = clamp(top - py + 0.5, 0.0, 1.0);
    shadow = max(shadow, el.y * min(amp * 2.0, 1.0) * above * exp(-gap / uShadowPx));
  }

  // Shade the background like the rows, so a row's base and the background stay the same colour in shadow too
  // The ground between rows takes the mist of the screen height it shows at, so row bases still melt into it
  vec3 bg = mix(uBg * (1.0 - uShadowStrength * shadow), uMist, mistAt(py));
  // Vignette: darkens toward the edges, most in the corners (1 at a corner, 0 in the middle)
  vec2 q = (vec2(px, py) - 0.5 * uRes) / (0.5 * uRes);
  float vig = 1.0 - uVignette * smoothstep(0.35, 1.0, length(q) / sqrt(2.0));
  outColor = vec4((color + (1.0 - alpha) * bg) * vig, blur + (1.0 - alpha) * tiltBlur(py));
}`;

/*
 * Tilt shift: one direction of a separable blur whose radius varies per pixel (the scene's alpha).
 * Each sample spreads by its own radius (scatter as gather), so a blurred ridge in front softens
 * over sharp ground behind it while sharp detail never smears into blurred ridges.
 */
export const BLUR = /* glsl */ `#version 300 es
precision highp float;

uniform sampler2D uSrc;
uniform vec2 uDir;     // (1, 0) or (0, 1)
uniform float uMaxR;   // device px of blur where alpha is 1

out vec4 outColor;

const int TAPS = 16;

void main() {
  vec2 res = vec2(textureSize(uSrc, 0));
  vec2 uv = gl_FragCoord.xy / res;
  vec4 c0 = texture(uSrc, uv);
  float s0 = max(0.5 * c0.a * uMaxR, 0.5);
  vec3 sum = c0.rgb / s0;
  float wsum = 1.0 / s0;
  float stepPx = max(uMaxR / float(TAPS), 1.0);
  for (int i = 1; i <= TAPS; i++) {
    float d = float(i) * stepPx;
    if (d > uMaxR) break;
    for (int side = -1; side <= 1; side += 2) {
      vec4 c = texture(uSrc, uv + float(side) * d * uDir / res);
      float s = max(0.5 * c.a * uMaxR, 0.5);
      float w = exp(-0.5 * (d / s) * (d / s)) / s;
      sum += c.rgb * w;
      wsum += w;
    }
  }
  outColor = vec4(sum / wsum, c0.a); // keep this pixel's radius for the next direction
}`;
