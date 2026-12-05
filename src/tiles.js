// Terrarium elevation tiles: fetch, decode to metres, cache, and stand-ins while tiles load.
import { CONFIG } from "./config.js";

export const TILE = 256;
export const NODATA = -32768;

const key = (z, x, y) => `${z}/${x}/${y}`;

export class TileStore {
  constructor(onLoad) {
    this.onLoad = onLoad;
    this.cache = new Map(); // key -> Float32Array, in least- to most-recently-used order
    this.pending = new Map(); // key -> AbortController
    this.failed = new Set();
    this.queue = [];
    this.wanted = new Set();
    this.canvas = new OffscreenCanvas(TILE, TILE);
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true });
    this.base = key(0, 0, 0); // always kept, so every tile has a stand-in
    this.want([{ z: 0, x: 0, y: 0, priority: -1 }]);
  }

  has(z, x, y) {
    return this.cache.has(key(z, x, y));
  }

  get(z, x, y) {
    const k = key(z, x, y);
    const data = this.cache.get(k);
    if (data) {
      this.cache.delete(k);
      this.cache.set(k, data);
    }
    return data;
  }

  /** Replace the set of wanted tiles ({ z, x, y, priority }, lower priority loads first). */
  want(tiles) {
    this.wanted = new Set([this.base, ...tiles.map((t) => key(t.z, t.x, t.y))]);
    for (const [k, ctrl] of this.pending) {
      if (!this.wanted.has(k)) {
        ctrl.abort();
        this.pending.delete(k);
      }
    }
    this.queue = tiles
      .filter((t) => {
        const k = key(t.z, t.x, t.y);
        return !this.cache.has(k) && !this.pending.has(k) && !this.failed.has(k);
      })
      .sort((a, b) => a.priority - b.priority);
    if (!this.cache.has(this.base) && !this.pending.has(this.base)) this.queue.unshift({ z: 0, x: 0, y: 0 });
    this.pump();
  }

  pump() {
    while (this.pending.size < CONFIG.maxRequests && this.queue.length) {
      const { z, x, y } = this.queue.shift();
      this.load(z, x, y);
    }
  }

  async load(z, x, y) {
    const k = key(z, x, y);
    const ctrl = new AbortController();
    this.pending.set(k, ctrl);
    try {
      const url = CONFIG.tileUrl.replace("{z}", z).replace("{x}", x).replace("{y}", y);
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      const bitmap = await createImageBitmap(await res.blob(), {
        colorSpaceConversion: "none",
        premultiplyAlpha: "none",
      });
      this.ctx.clearRect(0, 0, TILE, TILE);
      this.ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      const px = this.ctx.getImageData(0, 0, TILE, TILE).data;
      const data = new Float32Array(TILE * TILE);
      for (let i = 0; i < data.length; i++) {
        const o = i * 4;
        data[i] = px[o] * 256 + px[o + 1] + px[o + 2] / 256 - 32768;
      }
      this.cache.set(k, data);
      this.evict();
      this.onLoad(z, x, y);
    } catch (err) {
      if (err.name !== "AbortError") {
        this.failed.add(k);
        console.warn("[tiles]", err.message);
      }
    } finally {
      if (this.pending.get(k) === ctrl) this.pending.delete(k);
      this.pump();
    }
  }

  evict() {
    for (const k of this.cache.keys()) {
      if (this.cache.size <= CONFIG.tileCacheSize) break;
      if (!this.wanted.has(k) && k !== this.base) this.cache.delete(k);
    }
  }

  /**
   * Elevation for a tile slot: the tile itself, or a stand-in built from its four children
   * or its nearest loaded ancestor. Returns { data, exact } or null when nothing is loaded yet.
   */
  resolve(z, x, y) {
    const own = this.get(z, x, y);
    if (own) return { data: own, exact: true };

    if (z < CONFIG.tileMaxZoom) {
      const kids = [0, 1, 2, 3].map((i) => this.cache.get(key(z + 1, 2 * x + (i & 1), 2 * y + (i >> 1))));
      if (kids.every(Boolean)) return { data: downsample(kids), exact: false };
    }

    for (let dz = 1; dz <= z; dz++) {
      const parent = this.get(z - dz, x >> dz, y >> dz);
      if (parent) return { data: upsample(parent, dz, x, y), exact: false };
    }
    return null;
  }
}

function downsample(kids) {
  const out = new Float32Array(TILE * TILE);
  const h = TILE / 2;
  for (let q = 0; q < 4; q++) {
    const src = kids[q];
    const ox = (q & 1) * h;
    const oy = (q >> 1) * h;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < h; x++) {
        const s = 2 * y * TILE + 2 * x;
        out[(oy + y) * TILE + ox + x] = (src[s] + src[s + 1] + src[s + TILE] + src[s + TILE + 1]) / 4;
      }
    }
  }
  return out;
}

/** Bilinear enlargement of the part of an ancestor `dz` levels up that covers tile x, y. */
function upsample(src, dz, x, y) {
  const out = new Float32Array(TILE * TILE);
  const f = 1 << dz;
  const size = TILE / f;
  const ox = (x % f) * size;
  const oy = (y % f) * size;
  for (let j = 0; j < TILE; j++) {
    const sy = Math.min(Math.max(oy + (j + 0.5) / f - 0.5, 0), TILE - 1);
    const y0 = Math.floor(sy);
    const y1 = Math.min(y0 + 1, TILE - 1);
    const fy = sy - y0;
    for (let i = 0; i < TILE; i++) {
      const sx = Math.min(Math.max(ox + (i + 0.5) / f - 0.5, 0), TILE - 1);
      const x0 = Math.floor(sx);
      const x1 = Math.min(x0 + 1, TILE - 1);
      const fx = sx - x0;
      const a = src[y0 * TILE + x0] * (1 - fx) + src[y0 * TILE + x1] * fx;
      const b = src[y1 * TILE + x0] * (1 - fx) + src[y1 * TILE + x1] * fx;
      out[j * TILE + i] = a * (1 - fy) + b * fy;
    }
  }
  return out;
}
