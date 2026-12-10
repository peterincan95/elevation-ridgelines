# elevation-ridgelines

A global elevation map drawn as stacked ridgelines, like a "joy plot". Pan and zoom anywhere, and the rows resample as you go.

```powershell
npm install
```

```powershell
npm run dev
```

It runs on port 5190. The carto-dev-editor toolbar is injected in dev only (Copy for `src/strings.js`, Style for `src/style.css`, Tunables for `src/config.js`).

## Deploy

Pushing to `main` builds and deploys to GitHub Pages (`.github/workflows/deploy.yml`): https://peterincan95.github.io/elevation-ridgelines/

The dev editor is a local linked package (`../carto-dev-editor`). Only the dev server loads it, so the workflow removes it from `package.json` before installing, and builds never need it.

## How it works

- **Data:** AWS Terrain Tiles (Terrarium PNGs, zoom 0–15, no key). Each tile is decoded to metres (`R×256 + G + B/256 − 32768`) and cached (`src/tiles.js`). The tile zoom is picked so one elevation texel spans about `sampleSpacing` CSS px, so profiles are sampled to suit the rows rather than the screen. While a tile loads, its four children (shrunk) or its nearest loaded ancestor (enlarged) stand in. Tile 0/0/0 is always kept.
- **Mosaic:** the tiles covering the view, plus room below for tall rows, go into one float texture (R16F). It's only rebuilt when the set of tiles changes, so panning within it costs nothing.
- **Rows** are fixed in Web Mercator y. At level *n*, rows are 2⁻ⁿ world units apart; the level shown is the one nearest to `rowSpacing` px, so spacing stays within 0.7–1.4× of it. Every row of the shown level is full height, so a still view never has half-grown rows (which read as doubled lines). When the zoom crosses into another level, the next level's in-between rows rise from flat (or sink away) over `levelTransition` seconds.
- **Height** is tied to row spacing: a peak at `referenceElevation` reaches `heightReach` rows at any zoom. By default the scale is dynamic (`heightMode: "dynamic"`; `"global"` keeps the fixed scale): the lowest land in view sits at the baseline, and the highest reaches `heightReach` rows and the top of the ramp. Each mosaic slot keeps a 16×16 grid of block minima and maxima, so the range on screen is cheap to find every frame. The scale eases toward it (`dynamicSmoothing`), never stretches less than `dynamicMinRange` metres, and keeps the last land's scale over open sea. In dynamic mode rows are capped at twice the range, so a peak just off screen can't tower over a flat view.
- **Drawing** (`src/shaders.js`) works out each pixel in one fragment shader. A row with baseline *b* fills from *b* up to *b − height(x)*. Rows lower on screen are nearer and cover the ones behind, so each pixel walks the rows below it, nearest first, compositing front to back. Along x the profile is a cubic B-spline (the smoothing step). Colour comes from how high the pixel sits above its row's baseline, through the colormap. Each crest casts a soft shadow onto the rows behind. Rows break where the profile drops below `seaLevel`, with an antialiased edge.

- **Canvas size** comes from a `ResizeObserver` on `device-pixel-content-box`, so canvas pixels match screen pixels exactly. At fractional display scaling (e.g. 125%), rounding `innerWidth × devicePixelRatio` can come out a pixel off, and the browser then stretches the canvas, splitting thin rows into doubled lines.

- **Motion:** dragging follows the pointer exactly. Letting go keeps the map gliding at the release speed, slowing exponentially (`panInertia`). Wheel and double-click zooms set a target that the zoom eases toward about the cursor (`zoomSmoothing`); wheel steps add to a zoom already under way. On touch, all fingers act as one gesture: the map pans with their midpoint and pinch-zooms with their spread, and lifting or adding a finger never makes it jump. Double tap zooms in, two-finger tap zooms out.

- **Labels** (`src/labels.js`) name the mountains in `src/peaks.json` on a 2D canvas over the map. Each label hovers `labelOffset` px above the highest crest the ridgelines draw near its peak, worked out from the same elevations and height formula as the shader, so it rides up and down with the rows and the dynamic scale. Peaks appear by rank, fading in as you zoom (rank 1 from `labelZoomStart`, each later rank `labelZoomPerRank` levels after). They claim space in rank order, so a label that would collide with one already placed fades out until there's room. Text is white with a dark shadow when the ground behind it (the ramp's lowest colour, under any mist) is dark, and inverted when it's light.

- **Effects** (the settings menu, `src/settings.js`), all off by default:
  - *Mist* covers each ridge evenly, more the higher its baseline sits on screen, so far ridges fade into `mistColor`. It's applied over the shadows, and the ground between rows takes the mist of its own height, so row bases still melt into it. `mistCurve` sets how it builds up the screen.
  - *Tilt shift* gives each ridge one blur amount, set by how far its baseline is from the middle of the screen (`tiltShiftDistance`, ramping up over `tiltShiftFalloff`). The scene is drawn to a texture with the blur amount in alpha, then blurred across and down; each sample spreads by its own radius, so a blurred ridge in front softens over sharp ground but sharp detail never smears into blurred ridges. Labels blur with the ridge their peak stands on.
  - *Vignette* darkens toward the corners.

- **Capture:** the camera button draws a frame and copies it at once (the WebGL buffer is only readable in the task that drew it), adds the labels and its own credits (`STRINGS.capture.credits`), and downloads a PNG at device resolution named after the view's position.

## Debugging

In dev, the console has `__ridgelines`: `go(lon, lat, zoom)` jumps there, `CONFIG` is live (call `render()` after changing it), `column(x)` returns one column of device pixels as brightness, and `magnify(x, y)` shows an enlarged crop of the render (click it to close).

## Colormaps

`src/colormaps.js` is generated from [cmocean](https://matplotlib.org/cmocean/) and [Scientific colour maps](https://www.fabiocrameri.ch/colourmaps/) (both MIT), 64 stops each, leaving out cyclic and categorical maps. Neither licence asks for an on-screen credit, only that the copyright and licence notice go with copies: it heads `src/colormaps.js` and, with the Varela Round licence, is served as `public/third-party-notices.txt` (the build strips comments). Both projects welcome citations: Thyng et al. (2016), *True colors of oceanography*, Oceanography 29(3); Crameri (2018), Scientific colour maps, Zenodo, doi:10.5281/zenodo.1243862. To rebuild:

```powershell
python -m pip install --target $env:TEMP\cmpkgs --no-deps cmocean cmcrameri
```

```powershell
python scripts/build-colormaps.py $env:TEMP\cmpkgs
```

## Mountain labels

`src/peaks.json` is built from Natural Earth elevation points (`data/Elev-Points-World` and `data/Elev-Points-CONUS`), keeping named mountains only. The World points are ranked by `scalerank`. Their `min_zoom` field is mostly empty and inconsistent, so it isn't used. The CONUS points have no rank, so they are rank 10 and appear last. To rebuild:

```powershell
python scripts/build-peaks.py
```

The labels use Varela Round (SIL Open Font License), bundled from the `@fontsource/varela-round` package so it's served from the site itself. `data/` holds the source shapefiles and is gitignored.

## Known limits

- Land below sea level (Dead Sea, Caspian shore, parts of the Netherlands) reads as sea.
- Web Mercator stretches high latitudes at low zoom.
- Terrain Tiles need source attribution; `STRINGS.credits.data` is a short version worth checking against the Terrain Tiles docs.

## Files

```
src/main.js        view, interaction, frame loop, mosaic upkeep, dev-editor registration
src/tiles.js       tile fetch, decode, cache, stand-ins
src/renderer.js    WebGL2 setup, textures, uniforms, tilt-shift passes
src/shaders.js     the ridgeline fragment shader and the tilt-shift blur
src/controls.js    colour ramp swatch and list
src/settings.js    settings menu: mist, tilt shift, vignette
src/labels.js      mountain labels: placement over crests, zoom fade, collisions
src/peaks.json     generated peak data
src/config.js      every tunable value
src/strings.js     all copy
src/colormaps.js   generated colormap data
scripts/build-colormaps.py
scripts/build-peaks.py
```
