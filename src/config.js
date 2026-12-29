// Everything that shapes the map. Read at draw time, so live edits show on the next frame.
export const CONFIG = {
  // Data
  tileUrl: "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png", // AWS Terrain Tiles, Terrarium encoding
  tileMaxZoom: 15, // deepest zoom the tile set has
  tileCacheSize: 160, // decoded tiles kept in memory
  maxRequests: 8, // tile requests in flight at once

  // View
  initialView: {
    lon: 7, // degrees, screen centre
    lat: 40, // degrees, screen centre
    lonSpan: 360, // degrees of longitude across the screen; tall screens show less, so the map still fills them
  },
  minZoom: 0.5,
  maxZoom: 16,
  panInertia: 0.2,  // seconds for a flung pan to slow to about a third of its speed; 0 turns it off
  zoomSmoothing: 0.12, // seconds for wheel and double-click zooms to mostly catch up; 0 is instant
  zoomPerWheel: 0.002, // zoom levels per pixel of wheel scroll

  // Ridgelines
  rowSpacing: 12, // CSS px between rows; varies from 0.7× to 1.4× this as you zoom through a level
  heightReach: 7,    // rows a peak at the reference elevation rises above its own baseline
  referenceElevation: 6000, // metres
  baseThickness: 5,   // CSS px of fill under every land row, so coasts end in a clean edge
  sampleSpacing: 4, // CSS px per elevation sample along a row; larger is smoother
  seaLevel: -25, // metres; rows break below this
  levelTransition: 0.3, // seconds for rows to rise or sink when the zoom crosses into another level

  // Height mode
  // "global": heights and colours use the fixed scale above (referenceElevation, colorMaxElevation).
  // "dynamic": the lowest land on screen sits at the baseline and the highest reaches heightReach
  // rows and the top of the ramp, so the scale stretches to whatever is in view.
  heightMode: "dynamic",
  dynamicSmoothing: 0.4, // seconds for the dynamic scale to mostly catch up as the view changes
  dynamicMinRange: 100, // metres; the dynamic scale never stretches a smaller range than this

  // Mountain labels (src/peaks.json, built from data/ by scripts/build-peaks.py)
  labels: false, // the labels checkbox starts in this state
  labelZoomStart: 2.5, // zoom where rank-1 peaks (Everest) start to fade in
  labelZoomPerRank: 0.8, // zoom levels between one rank appearing and the next; unranked CONUS peaks are rank 10
  labelFadeZooms: 0.2, // zoom levels a label takes to fade in fully
  labelFadeTime: 0.15, // seconds for a label to fade when it gains or loses room
  labelSizeMax: 15, // CSS px, for rank 1
  labelSizeMin: 11, // CSS px, for rank 10
  labelOffset: 5, // CSS px between the crest and the label's baseline
  labelPadding: 6, // CSS px kept clear around each label
  labelShadowBlur: 4, // CSS px

  // Colour
  colormap: "cmocean/solar",
  reverseColormap: false,
  colorMaxElevation: 5000, // metres at the top of the ramp
  colorGamma: 1,   // under 1 brings more colour to low ground
  // The background is the ramp's lowest colour (set in main.js), so row bases blend into it

  // Shading
  shadowStrength: 0.55, // 0–1 darkening cast just above each ridge onto the rows behind
  shadowSize: 5, // CSS px

  // Mist and tilt shift (the settings menu writes these)
  mist: false,
  mistStrength: 0.6, // 0–1: how much mist covers the ridges at the top of the screen; none at the bottom
  mistColor: "#dce3e8",
  mistCurve: 1.5, // how mist builds up the screen: 1 is even, over 1 keeps the lower screen clearer for longer
  tiltShift: false,
  tiltShiftStrength: 6, // CSS px of blur on the ridges farthest from the middle of the screen
  tiltShiftDistance: 0.3, // 0–1: half-height of the sharp band in the middle, as a share of half the screen
  tiltShiftFalloff: 0.5, // share of half the screen over which the blur builds up past that band
  vignette: false,
  vignetteStrength: 0.5, // 0–1: how much the corners darken
};
