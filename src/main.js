import "./style.css";
import { CONFIG } from "./config.js";
import { STRINGS } from "./strings.js";
import { COLORMAPS } from "./colormaps.js";
import { TileStore, TILE } from "./tiles.js";
import { Renderer } from "./renderer.js";
import { buildControls } from "./controls.js";
import { buildSettings } from "./settings.js";
import { createLabels } from "./labels.js";

const MAX_ELEVATION = 8900; // metres; sets how far below a pixel to look for rows that reach it

const canvas = document.getElementById("map");
const view = initialView();

let renderer;
try {
  renderer = new Renderer(canvas);
} catch (err) {
  console.error(err);
  document.body.classList.add("no-webgl");
  document.getElementById("attribution").textContent = STRINGS.errors.webgl;
}

const tiles = new TileStore(() => {
  mosaic.stale = true;
  requestRender();
});
// Slots: the tiles the mosaic texture holds now
const mosaic = { key: "", tz: 0, x0: 0, y0: 0, cols: 0, rows: 0, slots: [], stale: true };
let rampId = null;
let rampReverse = null;
let background = "#000000";

const controls = buildControls(document.getElementById("ramp-picker"), requestRender);
const settings = buildSettings(document.getElementById("settings"), requestRender);
const labels = createLabels(document.getElementById("labels"), requestRender);
const labelsToggle = document.getElementById("labels-toggle");
labelsToggle.addEventListener("change", () => {
  CONFIG.labels = labelsToggle.checked;
  requestRender();
});

const captureButton = document.getElementById("capture");
captureButton.addEventListener("click", capture);

function applyStrings() {
  document.title = STRINGS.pageTitle;
  captureButton.setAttribute("aria-label", STRINGS.capture.label);
  captureButton.title = STRINGS.capture.label;
  labelsToggle.nextElementSibling.textContent = STRINGS.labelsToggle;
  labelsToggle.checked = CONFIG.labels;
  renderCredits();
  controls.refresh();
  settings.refresh();
}

/** The byline on its own line, then the data credits and the linked inspiration credit. */
function renderCredits() {
  const el = document.getElementById("attribution");
  if (!renderer) {
    el.textContent = STRINGS.errors.webgl;
    return;
  }
  const c = STRINGS.credits;
  const byline = document.createElement("span");
  byline.className = "byline";
  byline.textContent = c.byline;
  const link = document.createElement("a");
  link.href = c.inspiredUrl;
  link.target = "_blank";
  link.rel = "noopener";
  link.textContent = c.inspired;
  el.replaceChildren(byline, `${c.data} `, link);
}

applyStrings();

// ---- View maths (Web Mercator world units: x, y in 0–1, y down) ----

function lonLatToWorld(lon, lat) {
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return { cx: (lon + 180) / 360, cy: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) };
}

/** The starting view: lonSpan across the screen, zoomed in further if the map would end before the screen does. */
function initialView() {
  const { lon, lat, lonSpan } = CONFIG.initialView;
  const { cx, cy } = lonLatToWorld(lon, lat);
  const worldPx = Math.max((innerWidth * 360) / lonSpan, innerHeight / (2 * Math.min(cy, 1 - cy)));
  const zoom = Math.min(CONFIG.maxZoom, Math.max(CONFIG.minZoom, Math.log2(worldPx / TILE)));
  return { cx, cy, zoom };
}

const cssScale = () => TILE * 2 ** view.zoom; // CSS px per world unit

function screenToWorld(x, y) {
  const s = cssScale();
  return [view.cx + (x - innerWidth / 2) / s, view.cy + (y - innerHeight / 2) / s];
}

function clampView() {
  view.zoom = Math.min(CONFIG.maxZoom, Math.max(CONFIG.minZoom, view.zoom));
  view.cy = Math.min(1, Math.max(0, view.cy));
  view.cx -= Math.floor(view.cx);
}

function zoomAbout(x, y, dz) {
  const [wx, wy] = screenToWorld(x, y);
  view.zoom += dz;
  clampView();
  const s = cssScale();
  view.cx = wx - (x - innerWidth / 2) / s;
  view.cy = wy - (y - innerHeight / 2) / s;
  clampView();
  requestRender();
}

// ---- Interaction ----

// Dragging follows the pointer exactly; letting go keeps the map gliding with the release
// velocity, slowing exponentially (CONFIG.panInertia). Wheel and double-click zooms set a target
// that the zoom eases toward (CONFIG.zoomSmoothing), anchored at the cursor.
const motion = {
  velocity: [0, 0], // CSS px per second, while gliding
  samples: [], // recent pointer positions { t, x, y } for the release velocity
  zoomTarget: null, // { zoom, x, y } while a zoom is easing
  last: 0,
};

// All pointers down act as one gesture: the map pans with their midpoint and, with two or more,
// zooms with their spread (pinch), anchored at the midpoint. Whenever a finger is added or lifted
// the reference is re-taken, so the map never jumps. On touch, a double tap zooms in and a
// two-finger tap zooms out.
const TAP_MOVE = 10; // CSS px a tap may drift
const TAP_TIME = 300; // ms a tap may last, and the most between the two taps of a double tap

const pointers = new Map();
const gesture = {
  ref: null, // { x, y, spread } of the pointers at the last event
  multi: false, // more than one pointer was down at some point in this gesture
  start: null, // { t, x, y } of the first pointer down
  travel: 0, // how far the midpoint has moved, CSS px
  maxPointers: 0,
  lastTap: null, // { t, x, y } of the last single tap, for double taps
  lastType: "mouse",
};

function pointerCentroid() {
  let x = 0;
  let y = 0;
  for (const p of pointers.values()) {
    x += p.x;
    y += p.y;
  }
  x /= pointers.size;
  y /= pointers.size;
  let spread = 0;
  for (const p of pointers.values()) spread += Math.hypot(p.x - x, p.y - y);
  return { x, y, spread: spread / pointers.size };
}

canvas.addEventListener("pointerdown", (e) => {
  if (document.body.dataset.devEditorMode && !e.altKey) return;
  canvas.setPointerCapture(e.pointerId);
  gesture.lastType = e.pointerType;
  if (!pointers.size) {
    gesture.multi = false;
    gesture.start = { t: e.timeStamp, x: e.clientX, y: e.clientY };
    gesture.travel = 0;
    gesture.maxPointers = 0;
  }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  gesture.maxPointers = Math.max(gesture.maxPointers, pointers.size);
  if (pointers.size > 1) gesture.multi = true;
  gesture.ref = pointerCentroid();
  motion.velocity = [0, 0];
  motion.zoomTarget = null;
  motion.samples = [{ t: e.timeStamp, x: gesture.ref.x, y: gesture.ref.y }];
  canvas.classList.add("dragging");
});

canvas.addEventListener("pointermove", (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  p.x = e.clientX;
  p.y = e.clientY;
  const c = pointerCentroid();
  const ref = gesture.ref;
  gesture.travel += Math.hypot(c.x - ref.x, c.y - ref.y);
  panBy(c.x - ref.x, c.y - ref.y);
  if (pointers.size > 1 && ref.spread > 0 && c.spread > 0) {
    zoomAbout(c.x, c.y, Math.log2(c.spread / ref.spread));
    gesture.travel += Math.abs(c.spread - ref.spread);
  }
  gesture.ref = c;
  motion.samples.push({ t: e.timeStamp, x: c.x, y: c.y });
  while (motion.samples.length > 2 && e.timeStamp - motion.samples[0].t > 100) motion.samples.shift();
});

const endDrag = (e) => {
  if (!pointers.has(e.pointerId)) return;
  const lifted = pointerCentroid();
  pointers.delete(e.pointerId);
  if (pointers.size) {
    // Carry on with the fingers still down, from where they are now
    gesture.ref = pointerCentroid();
    motion.samples = [{ t: e.timeStamp, x: gesture.ref.x, y: gesture.ref.y }];
    return;
  }
  canvas.classList.remove("dragging");
  const isTap =
    e.type === "pointerup" &&
    e.pointerType !== "mouse" &&
    gesture.travel < TAP_MOVE &&
    e.timeStamp - gesture.start.t < TAP_TIME;
  if (isTap) onTap(e, lifted);
  const first = motion.samples[0];
  const last = motion.samples.at(-1);
  // Only glide after a one-finger drag that was still moving when it let go (after a pinch,
  // fingers lift at slightly different times and would give a spurious fling)
  if (
    e.type === "pointerup" && !gesture.multi && !isTap &&
    first && last && last.t > first.t && e.timeStamp - last.t < 60
  ) {
    const dt = (last.t - first.t) / 1000;
    motion.velocity = [(last.x - first.x) / dt, (last.y - first.y) / dt];
    motion.last = performance.now();
    requestRender();
  }
  motion.samples = [];
};
canvas.addEventListener("pointerup", endDrag);
canvas.addEventListener("pointercancel", endDrag);

function onTap(e, at) {
  if (gesture.maxPointers >= 2) {
    zoomTo(at.x, at.y, -1);
    gesture.lastTap = null;
    return;
  }
  const prev = gesture.lastTap;
  if (prev && e.timeStamp - prev.t < TAP_TIME && Math.hypot(at.x - prev.x, at.y - prev.y) < 30) {
    zoomTo(at.x, at.y, 1);
    gesture.lastTap = null;
  } else {
    gesture.lastTap = { t: e.timeStamp, x: at.x, y: at.y };
  }
}

// Safari's own pinch gestures would zoom the whole page (and the controls with it)
document.addEventListener("gesturestart", (e) => e.preventDefault());

canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    const lines = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1;
    zoomTo(e.clientX, e.clientY, -e.deltaY * lines * CONFIG.zoomPerWheel);
  },
  { passive: false },
);

canvas.addEventListener("dblclick", (e) => {
  if (gesture.lastType !== "mouse") return; // touch double taps are handled in onTap
  zoomTo(e.clientX, e.clientY, e.shiftKey ? -1 : 1);
});

function panBy(dx, dy) {
  const s = cssScale();
  view.cx -= dx / s;
  view.cy -= dy / s;
  clampView();
  requestRender();
}

/** Ease the zoom by dz levels about screen point x, y (adds to a zoom already under way). */
function zoomTo(x, y, dz) {
  const from = motion.zoomTarget?.zoom ?? view.zoom;
  const zoom = Math.min(CONFIG.maxZoom, Math.max(CONFIG.minZoom, from + dz));
  if (CONFIG.zoomSmoothing <= 0) {
    zoomAbout(x, y, zoom - view.zoom);
    return;
  }
  if (!motion.zoomTarget) motion.last = performance.now();
  motion.zoomTarget = { zoom, x, y };
  requestRender();
}

/** Advance glides and eased zooms to now. Returns true while anything is still moving. */
function stepMotion() {
  const now = performance.now();
  const dt = Math.min(now - motion.last, 50) / 1000;
  motion.last = now;
  let moving = false;

  const [vx, vy] = motion.velocity;
  if (vx || vy) {
    panBy(vx * dt, vy * dt);
    const decay = CONFIG.panInertia > 0 ? Math.exp(-dt / CONFIG.panInertia) : 0;
    motion.velocity = [vx * decay, vy * decay];
    if (Math.hypot(vx, vy) * decay < 8) motion.velocity = [0, 0];
    else moving = true;
  }

  const z = motion.zoomTarget;
  if (z) {
    const left = z.zoom - view.zoom;
    if (Math.abs(left) < 0.002) {
      zoomAbout(z.x, z.y, left);
      motion.zoomTarget = null;
    } else {
      zoomAbout(z.x, z.y, left * (1 - Math.exp(-dt / CONFIG.zoomSmoothing)));
      moving = true;
    }
  }
  return moving;
}

// The canvas must map 1:1 onto screen pixels: if the browser stretches it even slightly, the
// 1–2 px ridge lines split across pixel rows in bands. Fractional scaling (e.g. 125%) makes
// innerWidth × devicePixelRatio non-integer, so ask the browser for the exact device size.
const deviceSize = { w: 0, h: 0 };
const guessDeviceSize = () => {
  deviceSize.w = Math.round(canvas.clientWidth * devicePixelRatio);
  deviceSize.h = Math.round(canvas.clientHeight * devicePixelRatio);
};
guessDeviceSize(); // until the observer reports
const sizeObserver = new ResizeObserver(([entry]) => {
  const box = entry.devicePixelContentBoxSize?.[0];
  if (box) {
    deviceSize.w = box.inlineSize;
    deviceSize.h = box.blockSize;
  } else {
    guessDeviceSize();
  }
  requestRender();
});
try {
  sizeObserver.observe(canvas, { box: "device-pixel-content-box" });
} catch {
  sizeObserver.observe(canvas);
}

// ---- Frame ----

let frameQueued = false;
function requestRender() {
  if (frameQueued || !renderer) return;
  frameQueued = true;
  requestAnimationFrame(frame);
}

function frame() {
  frameQueued = false;
  if (!deviceSize.w) return;
  if (stepMotion()) requestRender();
  const W = deviceSize.w;
  const H = deviceSize.h;
  const ratio = W / canvas.clientWidth;
  renderer.resize(W, H);

  // Rows: anchored to Mercator y. Level n has rows 2^-n apart; the next level's rows sit in between.
  const sCss = cssScale();
  const sDev = sCss * ratio;
  const shown = updateRowLevel(Math.log2(sCss / CONFIG.rowSpacing));
  const n = Math.floor(shown);
  const fade = smoothstep(0, 1, shown - n);
  const half = 2 ** -(n + 1);
  const k0 = Math.floor(view.cy / half);
  const halfPx = half * sDev;

  // Height is tied to row spacing, so the top of the height scale reaches the same number of rows at any zoom
  const sc = updateScale(sCss);
  const pxPerM = (CONFIG.heightReach * CONFIG.rowSpacing * ratio) / sc.heightSpan;
  const basePx = CONFIG.baseThickness * ratio;
  // Dynamic scales cap how tall rows can get, so a peak just off screen can't tower over a flat view
  const maxM = Math.max(0, Math.min(MAX_ELEVATION - sc.floor, CONFIG.heightMode === "dynamic" ? 2 * sc.heightSpan : Infinity));
  const maxH = basePx + maxM * pxPerM;

  // Elevation tiles at the zoom where one texel spans about sampleSpacing CSS px
  const tz = Math.max(0, Math.min(CONFIG.tileMaxZoom, Math.round(view.zoom - Math.log2(CONFIG.sampleSpacing))));
  updateMosaic(tz, sCss, maxH / ratio);

  updateRamp();

  const tilesAcross = 2 ** tz;
  renderer.draw({
    centerTex: [(view.cx * tilesAcross - mosaic.x0) * TILE, (view.cy * tilesAcross - mosaic.y0) * TILE],
    texPerPx: (TILE * tilesAcross) / sDev,
    halfPx,
    centerRow: view.cy / half - k0,
    parity: ((k0 % 2) + 2) % 2,
    fade,
    pxPerM,
    basePx,
    maxH,
    sea: CONFIG.seaLevel,
    floor: sc.floor,
    maxM,
    colorMax: sc.colorSpan,
    gamma: CONFIG.colorGamma,
    reverse: CONFIG.reverseColormap,
    bg: hexToRgb(background),
    shadowStrength: CONFIG.shadowStrength,
    shadowPx: CONFIG.shadowSize * ratio,
    mist: hexToRgb(CONFIG.mistColor),
    mistStrength: CONFIG.mist ? CONFIG.mistStrength : 0,
    mistCurve: CONFIG.mistCurve,
    blurPx: CONFIG.tiltShift ? CONFIG.tiltShiftStrength * ratio : 0,
    tiltFocus: CONFIG.tiltShiftDistance,
    tiltFalloff: CONFIG.tiltShiftFalloff,
    vignette: CONFIG.vignette ? CONFIG.vignetteStrength : 0,
  });

  labels.draw({
    view,
    sCss,
    ratio,
    width: W,
    height: H,
    half,
    fade,
    pxPerM,
    basePx,
    floor: sc.floor,
    maxM,
    maxHCss: maxH / ratio,
    ground: groundColor,
    sample: sampleElevation,
  });
}

/**
 * Which row level to show. Every row of a level is drawn at full height, so a still view never
 * has half-grown rows. When the zoom crosses into another level, the shown level eases there
 * over CONFIG.levelTransition seconds: zooming in, the new in-between rows rise from flat;
 * zooming out, they sink away. Returns the shown level: n + how far the next level's rows have risen.
 */
const rowLevel = { target: null, shown: 0, last: 0 };
function updateRowLevel(level) {
  const now = performance.now();
  if (rowLevel.target === null) {
    rowLevel.target = rowLevel.shown = Math.round(level);
  }
  // A little hysteresis, so resting near a boundary doesn't flip back and forth
  if (Math.abs(level - rowLevel.target) > 0.55) rowLevel.target = Math.round(level);

  const gap = rowLevel.target - rowLevel.shown;
  if (gap !== 0) {
    // Big jumps (fast zooms) only animate the last level
    if (Math.abs(gap) > 1) rowLevel.shown = rowLevel.target - Math.sign(gap);
    const dt = Math.min(now - rowLevel.last, 50) / 1000;
    const step = dt / Math.max(CONFIG.levelTransition, 0.01);
    const left = rowLevel.target - rowLevel.shown;
    rowLevel.shown = Math.abs(left) <= step ? rowLevel.target : rowLevel.shown + Math.sign(left) * step;
    if (rowLevel.shown !== rowLevel.target) requestRender();
  }
  rowLevel.last = now;
  return rowLevel.shown;
}

/** Keep the mosaic texture covering the view (plus room below for tall rows) with tiles at zoom tz. */
function updateMosaic(tz, sCss, maxHCss) {
  const across = 2 ** tz;
  const left = view.cx - innerWidth / 2 / sCss;
  const right = view.cx + innerWidth / 2 / sCss;
  const top = view.cy - innerHeight / 2 / sCss;
  const bottom = view.cy + (innerHeight / 2 + maxHCss) / sCss;
  const pad = 4 / TILE; // spline taps reach a couple of texels sideways
  const x0 = Math.floor(left * across - pad);
  const x1 = Math.floor(right * across + pad);
  const y0 = Math.max(0, Math.floor(top * across));
  const y1 = Math.min(across - 1, Math.floor(bottom * across));
  const cols = x1 - x0 + 1;
  const rows = Math.max(1, y1 - y0 + 1);
  const max = Math.floor(renderer.maxTextureSize / TILE);
  if (cols > max || rows > max) return;

  const key = `${tz}/${x0}/${y0}/${cols}/${rows}`;
  if (key !== mosaic.key) {
    renderer.allocMosaic(cols, rows);
    Object.assign(mosaic, { key, tz, x0, y0, cols, rows, stale: true });
    mosaic.slots = [];
    const want = [];
    const cx = view.cx * across;
    const cy = view.cy * across;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = (((x0 + c) % across) + across) % across;
        const y = y0 + r;
        mosaic.slots.push({ c, r, x, y, state: "empty" });
        want.push({ z: tz, x, y, priority: Math.hypot(x0 + c + 0.5 - cx, y + 0.5 - cy) });
      }
    }
    tiles.want(want);
  }

  if (!mosaic.stale) return;
  mosaic.stale = false;
  for (const slot of mosaic.slots) {
    if (slot.state === "exact") continue;
    const res = tiles.resolve(tz, slot.x, slot.y);
    if (!res) {
      if (slot.state === "empty") renderer.putTile(slot.c, slot.r, EMPTY);
      slot.state = "blank";
      slot.stats = null;
      slot.data = null;
      continue;
    }
    renderer.putTile(slot.c, slot.r, res.data);
    slot.stats = blockStats(res.data);
    slot.data = res.data;
    slot.state = res.exact ? "exact" : "standin";
  }
}
const EMPTY = new Float32Array(TILE * TILE).fill(-32768);

/** Elevation at world x, y from the mosaic's tiles (bilinear, like the shader), or null where none is loaded. */
function sampleElevation(wx, wy) {
  const across = 2 ** mosaic.tz;
  const tx = wx * across;
  const ty = wy * across;
  // The mosaic's columns run on past the antimeridian; bring tx into them
  const col = Math.floor(tx) - mosaic.x0;
  const cc = ((col % across) + across) % across;
  if (cc >= mosaic.cols) return null;
  const r = Math.floor(ty) - mosaic.y0;
  if (r < 0 || r >= mosaic.rows) return null;
  const data = mosaic.slots[r * mosaic.cols + cc]?.data;
  if (!data) return null;
  const px = Math.min(Math.max((tx - Math.floor(tx)) * TILE - 0.5, 0), TILE - 1);
  const py = Math.min(Math.max((ty - Math.floor(ty)) * TILE - 0.5, 0), TILE - 1);
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const x1 = Math.min(x0 + 1, TILE - 1);
  const y1 = Math.min(y0 + 1, TILE - 1);
  const fx = px - x0;
  const fy = py - y0;
  const a = data[y0 * TILE + x0] * (1 - fx) + data[y0 * TILE + x1] * fx;
  const b = data[y1 * TILE + x0] * (1 - fx) + data[y1 * TILE + x1] * fx;
  return a * (1 - fy) + b * fy;
}

// ---- Height scale ----

// Each mosaic slot keeps the lowest land and highest elevation in blocks of BLOCK × BLOCK texels,
// so the range of what's on screen can be found each frame without touching every texel.
const BLOCK = 16;
const BLOCKS = TILE / BLOCK;

function blockStats(data) {
  const lo = new Float32Array(BLOCKS * BLOCKS).fill(Infinity); // lowest land (at or above seaLevel)
  const hi = new Float32Array(BLOCKS * BLOCKS).fill(-Infinity);
  for (let y = 0; y < TILE; y++) {
    const row = (y / BLOCK) | 0;
    for (let x = 0; x < TILE; x++) {
      const e = data[y * TILE + x];
      if (e < CONFIG.seaLevel) continue;
      const b = row * BLOCKS + ((x / BLOCK) | 0);
      if (e < lo[b]) lo[b] = e;
      if (e > hi[b]) hi[b] = e;
    }
  }
  return { lo, hi, sea: CONFIG.seaLevel };
}

/** Lowest land and highest elevation in the view, from the mosaic's block stats, or null if no land shows. */
function viewRange(sCss) {
  if (!mosaic.slots.length) return null;
  const across = 2 ** mosaic.tz;
  // View edges in block units, relative to the mosaic's top-left
  const bx0 = Math.floor(((view.cx - innerWidth / 2 / sCss) * across - mosaic.x0) * BLOCKS);
  const bx1 = Math.floor(((view.cx + innerWidth / 2 / sCss) * across - mosaic.x0) * BLOCKS);
  const by0 = Math.floor(((view.cy - innerHeight / 2 / sCss) * across - mosaic.y0) * BLOCKS);
  const by1 = Math.floor(((view.cy + innerHeight / 2 / sCss) * across - mosaic.y0) * BLOCKS);
  let lo = Infinity;
  let hi = -Infinity;
  for (const slot of mosaic.slots) {
    const st = slot.stats;
    if (!st || st.sea !== CONFIG.seaLevel) continue;
    const ox = slot.c * BLOCKS;
    const oy = slot.r * BLOCKS;
    const x0 = Math.max(bx0 - ox, 0);
    const x1 = Math.min(bx1 - ox, BLOCKS - 1);
    const y0 = Math.max(by0 - oy, 0);
    const y1 = Math.min(by1 - oy, BLOCKS - 1);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const b = y * BLOCKS + x;
        if (st.lo[b] < lo) lo = st.lo[b];
        if (st.hi[b] > hi) hi = st.hi[b];
      }
    }
  }
  return hi >= lo ? { lo, hi } : null;
}

/**
 * The scale heights and colours are drawn at: elevation is measured up from `floor`, the height
 * scale's top (heightReach rows) is `heightSpan` metres above it, and the ramp's top `colorSpan`.
 * Global mode uses the fixed CONFIG values; dynamic mode fits the land in view. Either way the
 * scale eases toward its target, so panning and switching modes don't jump.
 */
const scale = { floor: null, heightSpan: 0, colorSpan: 0, last: 0, range: null };
function updateScale(sCss) {
  let target;
  if (CONFIG.heightMode === "dynamic") {
    const r = viewRange(sCss);
    if (r) scale.range = r; // over open sea, keep the last land's scale
    const { lo, hi } = scale.range ?? { lo: CONFIG.seaLevel, hi: CONFIG.referenceElevation };
    const span = Math.max(hi - lo, CONFIG.dynamicMinRange);
    target = { floor: lo, heightSpan: span, colorSpan: span };
  } else {
    target = { floor: CONFIG.seaLevel, heightSpan: CONFIG.referenceElevation, colorSpan: CONFIG.colorMaxElevation };
  }

  const now = performance.now();
  if (scale.floor === null || CONFIG.dynamicSmoothing <= 0) {
    Object.assign(scale, target);
  } else {
    const dt = Math.min(now - scale.last, 50) / 1000;
    const k = 1 - Math.exp(-dt / CONFIG.dynamicSmoothing);
    let moving = false;
    for (const key of ["floor", "heightSpan", "colorSpan"]) {
      // Spans ease in log space, so stretching by 10× feels as smooth as shrinking by 10×
      const isSpan = key !== "floor";
      const cur = isSpan ? Math.log(scale[key]) : scale[key];
      const tgt = isSpan ? Math.log(target[key]) : target[key];
      const next = cur + (tgt - cur) * k;
      const done = Math.abs(tgt - next) < (isSpan ? 0.002 : 0.5);
      scale[key] = isSpan ? Math.exp(done ? tgt : next) : done ? tgt : next;
      if (!done) moving = true;
    }
    if (moving) requestRender();
  }
  scale.last = now;
  return scale;
}

function updateRamp() {
  if (rampId === CONFIG.colormap && rampReverse === CONFIG.reverseColormap) return;
  const map = COLORMAPS.find((m) => m.id === CONFIG.colormap) ?? COLORMAPS[0];
  renderer.setRamp(map.stops);
  // The background is the ramp's lowest colour, so row bases (0 m) melt into it
  background = `#${CONFIG.reverseColormap ? map.stops.slice(-6) : map.stops.slice(0, 6)}`;
  document.documentElement.style.setProperty("--bg", background);
  rampId = CONFIG.colormap;
  rampReverse = CONFIG.reverseColormap;
  controls.refresh();
}

/** The colour between ridges at a screen height (0 top, 1 bottom): the background, under any mist (as in the shader). */
function groundColor(yFrac) {
  const bg = hexToRgb(background);
  if (!CONFIG.mist) return bg;
  const mist = hexToRgb(CONFIG.mistColor);
  const m = CONFIG.mistStrength * Math.min(Math.max(1 - yFrac, 0), 1) ** Math.max(CONFIG.mistCurve, 0.05);
  return bg.map((c, i) => c + (mist[i] - c) * m);
}

/**
 * Save the current view as a PNG at device resolution: the ridgelines and any labels, no UI.
 * The WebGL buffer is only readable in the task that drew it, so draw now and copy it at once.
 */
function capture() {
  if (!renderer || !deviceSize.w) return;
  frame();
  const out = document.createElement("canvas");
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext("2d");
  ctx.drawImage(canvas, 0, 0);
  if (CONFIG.labels) ctx.drawImage(document.getElementById("labels"), 0, 0);
  drawCredits(ctx, canvas.width / canvas.clientWidth);
  const lon = view.cx * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * view.cy))) * 180) / Math.PI;
  const name = `${STRINGS.capture.fileName}_${lat.toFixed(3)}_${lon.toFixed(3)}_z${view.zoom.toFixed(1)}.png`;
  out.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, "image/png");
}

/**
 * The capture credits (STRINGS.capture.credits), drawn where and as the page's credits box shows:
 * bottom left, first line in the byline's colour. Takes the box's look from its CSS and wraps the
 * text to the width the box has on screen.
 */
function drawCredits(ctx, ratio) {
  const el = document.getElementById("attribution");
  const css = getComputedStyle(el);
  const byline = getComputedStyle(el.querySelector(".byline"));
  const size = parseFloat(css.fontSize);
  const lineH = parseFloat(css.lineHeight) || size * 1.4;
  const padX = parseFloat(css.paddingLeft);
  const padY = parseFloat(css.paddingTop);
  const box = el.getBoundingClientRect();

  ctx.save();
  ctx.scale(ratio, ratio);
  ctx.font = `${css.fontWeight} ${size}px ${css.fontFamily}`;
  const maxW = box.width - 2 * padX;
  const lines = STRINGS.capture.credits.flatMap((para, i) =>
    wrap(ctx, para, maxW).map((text) => ({ text, color: i === 0 ? byline.color : css.color })),
  );
  const w = Math.max(...lines.map((l) => ctx.measureText(l.text).width)) + 2 * padX;
  const h = lines.length * lineH + 2 * padY;
  const x = box.left;
  const y = box.bottom - h;
  ctx.fillStyle = css.backgroundColor;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, parseFloat(css.borderTopLeftRadius) || 0);
  ctx.fill();
  ctx.textBaseline = "middle";
  lines.forEach((l, i) => {
    ctx.fillStyle = l.color;
    ctx.fillText(l.text, x + padX, y + padY + (i + 0.5) * lineH);
  });
  ctx.restore();
}

/** Split text into lines no wider than maxW at the context's font. */
function wrap(ctx, text, maxW) {
  const lines = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxW) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / Math.max(b - a, 1e-6)));
  return t * t * (3 - 2 * t);
}

function hexToRgb(hex) {
  const v = parseInt(hex.replace("#", ""), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

requestRender();

// Dev only: the in-app editor
if (import.meta.env.DEV) {
  // Console handle for debugging: __ridgelines.go(lon, lat, zoom)
  window.__ridgelines = {
    view,
    CONFIG,
    scale, // the height scale in use: { floor, heightSpan, colorSpan, range }
    render: requestRender,
    // Draw now and show a device-px crop enlarged in an overlay (click it to close)
    magnify(x, y, w = 160, h = 120, scale = 5) {
      frame();
      const gl = renderer.gl;
      const px = new Uint8Array(4 * w * h);
      gl.readPixels(x, canvas.height - y - h, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const img = new ImageData(w, h);
      for (let r = 0; r < h; r++) img.data.set(px.subarray((h - 1 - r) * w * 4, (h - r) * w * 4), r * w * 4);
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      c.getContext("2d").putImageData(img, 0, 0);
      Object.assign(c.style, { position: "fixed", left: "0", top: "0", width: `${w * scale}px`, height: `${h * scale}px`, imageRendering: "pixelated", zIndex: 99 });
      c.onclick = () => c.remove();
      document.body.append(c);
    },
    // Draw now and return the luminance of one device-px column (top to bottom), for checking rows
    column(x) {
      frame();
      const gl = renderer.gl;
      const h = canvas.height;
      const px = new Uint8Array(4 * h);
      gl.readPixels(Math.round(x), 0, 1, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const out = [];
      for (let y = h - 1; y >= 0; y--) out.push(Math.round((px[y * 4] + px[y * 4 + 1] + px[y * 4 + 2]) / 3));
      return out;
    },
    go(lon, lat, zoom) {
      Object.assign(view, lonLatToWorld(lon, lat), { zoom });
      motion.velocity = [0, 0];
      motion.zoomTarget = null;
      clampView();
      requestRender();
    },
  };
  import("carto-dev-editor").then(({ editor }) => {
    editor.register("config", {
      refresh: () => {
        applyStrings();
        requestRender();
      },
      fields: {
        "CONFIG.colormap": { type: "select", options: COLORMAPS.map((m) => ({ value: m.id, label: `${m.library} · ${m.name}` })) },
        "CONFIG.tileUrl": false,
        "CONFIG.rowSpacing": { min: 3, max: 30, step: 0.5 },
        "CONFIG.heightReach": { min: 0.25, max: 8, step: 0.05 },
        "CONFIG.referenceElevation": { min: 500, max: 9000, step: 100 },
        "CONFIG.colorMaxElevation": { min: 200, max: 9000, step: 100 },
        "CONFIG.colorGamma": { min: 0.2, max: 3, step: 0.05 },
        "CONFIG.sampleSpacing": { min: 1, max: 16, step: 0.5 },
        "CONFIG.baseThickness": { min: 0, max: 6, step: 0.1 },
        "CONFIG.panInertia": { min: 0, max: 1.5, step: 0.05, unit: "s" },
        "CONFIG.zoomSmoothing": { min: 0, max: 0.6, step: 0.01, unit: "s" },
        "CONFIG.zoomPerWheel": { min: 0.0005, max: 0.01, step: 0.0005 },
        "CONFIG.levelTransition": { min: 0, max: 1.5, step: 0.05, unit: "s" },
        "CONFIG.shadowSize": { min: 0.5, max: 20, step: 0.5 },
        "CONFIG.seaLevel": { min: -200, max: 500, step: 1 },
        "CONFIG.heightMode": { type: "select", options: ["global", "dynamic"].map((v) => ({ value: v, label: v })) },
        "CONFIG.dynamicSmoothing": { min: 0, max: 2, step: 0.05, unit: "s" },
        "CONFIG.dynamicMinRange": { min: 0, max: 2000, step: 10 },
        "CONFIG.labelZoomStart": { min: 0, max: 8, step: 0.1 },
        "CONFIG.labelZoomPerRank": { min: 0.1, max: 2, step: 0.05 },
        "CONFIG.labelFadeZooms": { min: 0, max: 2, step: 0.05 },
        "CONFIG.labelFadeTime": { min: 0, max: 1, step: 0.05, unit: "s" },
        "CONFIG.labelSizeMax": { min: 8, max: 28, step: 0.5 },
        "CONFIG.labelSizeMin": { min: 8, max: 28, step: 0.5 },
        "CONFIG.labelOffset": { min: -10, max: 30, step: 1 },
        "CONFIG.labelPadding": { min: 0, max: 30, step: 1 },
        "CONFIG.labelShadowBlur": { min: 0, max: 12, step: 0.5 },
        "CONFIG.mistStrength": { min: 0, max: 1, step: 0.01 },
        "CONFIG.mistColor": { type: "color" },
        "CONFIG.mistCurve": { min: 0.25, max: 4, step: 0.05 },
        "CONFIG.tiltShiftStrength": { min: 0.5, max: 16, step: 0.5 },
        "CONFIG.tiltShiftDistance": { min: 0, max: 0.9, step: 0.01 },
        "CONFIG.tiltShiftFalloff": { min: 0.05, max: 1.5, step: 0.05 },
        "CONFIG.vignetteStrength": { min: 0, max: 1, step: 0.01 },
      },
    });
  });
}
