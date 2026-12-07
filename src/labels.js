// Mountain labels: drawn on a 2D canvas over the map, each hovering just above the crest its
// peak makes in the ridgelines. Peaks appear by rank as you zoom in (fading in over
// CONFIG.labelFadeZooms), and claim space in rank order: a label that would overlap one already
// placed fades out until there's room.
import "@fontsource/varela-round/400.css"; // self-hosted from the build, no requests to Google
import { CONFIG } from "./config.js";
import PEAKS from "./peaks.json";

const FONT_FAMILY = "Varela Round";
const FALLBACK = "system-ui, -apple-system, 'Segoe UI', sans-serif";

// The font comes in subsets by script (latin, latin-ext, ...), each loaded only when text needs it.
// Canvas text doesn't trigger that, so load the subsets the peak names use up front.
const NAME_CHARS = [...new Set(PEAKS.map((p) => p[0]).join(""))].join("");
const fontReady = document.fonts.load(`400 16px "${FONT_FAMILY}"`, NAME_CHARS).catch(() => {});

export function createLabels(canvas, requestRender) {
  const ctx = canvas.getContext("2d");
  const peaks = PEAKS.map(([name, lon, lat, elevation, rank]) => {
    const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
    return {
      name,
      elevation,
      rank,
      wx: (lon + 180) / 360,
      wy: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI),
      alpha: 0, // eased toward 1 while the label has room, 0 while it doesn't
      width: 0, // measured text width at fontSize, CSS px
      fontSize: 0,
    };
  });
  let last = performance.now();

  fontReady.then(() => {
    for (const p of peaks) p.fontSize = 0; // re-measure in the real font
    requestRender();
  });

  /**
   * Draw the labels for this frame. `v` carries the view and the ridgeline geometry:
   * view, sCss, ratio, width/height (device px), half (row spacing, world units), fade,
   * pxPerM, basePx, floor, maxM, maxHCss, background ([r, g, b] 0–1), and sample(wx, wy),
   * which returns the elevation the ridgelines are drawn from, or null where none is loaded.
   */
  function draw(v) {
    const now = performance.now();
    const dt = Math.min(now - last, 100) / 1000;
    last = now;
    if (canvas.width !== v.width || canvas.height !== v.height) {
      canvas.width = v.width;
      canvas.height = v.height;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!CONFIG.labels) {
      // Start from nothing when they come back, so they fade in rather than pop
      for (const p of peaks) p.alpha = 0;
      return;
    }
    ctx.setTransform(v.ratio, 0, 0, v.ratio, 0, 0);

    const W = innerWidth;
    const H = innerHeight;
    const { view, sCss } = v;
    const step = CONFIG.labelFadeTime > 0 ? dt / CONFIG.labelFadeTime : 1;
    const placed = [];
    const shown = [];
    let animating = false;

    // Light text with a dark shadow on dark ramps, dark text with a light shadow on light ones
    const dark = luminance(v.background) < 0.18; // where white and black text have equal contrast
    const fill = dark ? "#ffffff" : "#141414";
    const shadow = dark ? "rgba(0, 0, 0, 0.85)" : "rgba(255, 255, 255, 0.9)";

    for (const p of peaks) {
      const appear = CONFIG.labelZoomStart + (p.rank - 1) * CONFIG.labelZoomPerRank;
      const zoomAlpha = smoothstep(appear, appear + Math.max(CONFIG.labelFadeZooms, 1e-3), view.zoom);

      let fits = false;
      let x = 0;
      let y = 0;
      if (zoomAlpha > 0) {
        let dx = p.wx - view.cx;
        dx -= Math.round(dx); // nearest copy across the antimeridian
        x = W / 2 + dx * sCss;
        const peakY = H / 2 + (p.wy - view.cy) * sCss;
        // Cheap cull before sampling: the peak must be on screen, or just below it with a crest reaching up
        if (x > -100 && x < W + 100 && peakY > -20 && peakY < H + v.maxHCss) {
          y = crestTop(p, v) - CONFIG.labelOffset;
          const size = labelSize(p.rank);
          if (p.fontSize !== size) {
            ctx.font = font(size);
            p.width = ctx.measureText(p.name).width;
            p.fontSize = size;
          }
          const pad = CONFIG.labelPadding;
          const box = { l: x - p.width / 2 - pad, r: x + p.width / 2 + pad, t: y - size - pad, b: y + pad };
          if (box.r > 0 && box.l < W && box.b > 0 && box.t < H && !placed.some((o) => overlaps(o, box))) {
            placed.push(box);
            fits = true;
          }
        }
      }

      // Ease toward shown or hidden; labels that have left the view simply reset
      if (fits) p.alpha = Math.min(1, p.alpha + step);
      else if (zoomAlpha > 0 && p.alpha > 0) p.alpha = Math.max(0, p.alpha - step);
      else p.alpha = 0;
      if (fits ? p.alpha < 1 : p.alpha > 0) animating = true;

      const a = p.alpha * zoomAlpha;
      if (a > 0.003 && fits) shown.push({ p, x, y, a });
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = fill;
    ctx.shadowColor = shadow;
    ctx.shadowBlur = CONFIG.labelShadowBlur * v.ratio; // shadow sizes are in device px
    ctx.shadowOffsetY = 1 * v.ratio;
    for (const { p, x, y, a } of shown) {
      ctx.globalAlpha = a;
      ctx.font = font(p.fontSize);
      ctx.fillText(p.name, x, y);
    }
    ctx.globalAlpha = 1;
    ctx.shadowColor = "transparent";

    if (animating) requestRender();
  }

  /**
   * Screen y (CSS px) of the highest crest the ridgelines draw near this peak. A ridge row samples
   * the elevation along its own baseline, so the rows either side of the peak each show part of
   * it: take the highest top among them, across a few samples either side of the peak's x.
   */
  function crestTop(p, v) {
    const { view, sCss, half, fade, pxPerM, basePx, floor, maxM, ratio } = v;
    const g0 = Math.floor(p.wy / half);
    const dxWorld = CONFIG.sampleSpacing / sCss;
    let best = Infinity;
    for (let g = g0 - 1; g <= g0 + 2; g++) {
      const amp = g % 2 !== 0 ? fade : 1; // odd rows are the next level's, rising as you zoom in
      if (amp < 0.002) continue;
      const baseY = innerHeight / 2 + (g * half - view.cy) * sCss;
      for (let k = -2; k <= 2; k++) {
        let e = v.sample(p.wx + k * dxWorld, g * half);
        if (e === null) e = k === 0 && g === g0 ? p.elevation : NaN; // nothing loaded yet: fall back to the point's height
        if (!(e >= CONFIG.seaLevel)) continue;
        const h = (amp * (basePx + Math.min(Math.max(e - floor, 0), maxM) * pxPerM)) / ratio;
        best = Math.min(best, baseY - h);
      }
    }
    // Over sea or before any data: sit on the peak's own position
    return best === Infinity ? innerHeight / 2 + (p.wy - view.cy) * sCss : best;
  }

  return { draw };
}

function labelSize(rank) {
  // Rank 1 gets labelSizeMax, rank 10 (the unranked CONUS peaks) labelSizeMin
  const t = Math.min(Math.max((rank - 1) / 9, 0), 1);
  return Math.round(CONFIG.labelSizeMax + (CONFIG.labelSizeMin - CONFIG.labelSizeMax) * t);
}

const font = (size) => `400 ${size}px "${FONT_FAMILY}", ${FALLBACK}`;

const overlaps = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Relative luminance of an sRGB colour given as [r, g, b] in 0–1. */
function luminance([r, g, b]) {
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
