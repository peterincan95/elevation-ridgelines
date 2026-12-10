// All user-facing copy.
export const STRINGS = {
  pageTitle: "Elevation Ridgelines",
  rampPicker: {
    label: "Color ramp", // the swatch's accessible name and tooltip, and the list's name
    reverse: "Reverse colors",
  },
  labelsToggle: "Labels", // the checkbox that shows or hides the mountain labels
  settings: {
    label: "Settings", // the settings button's accessible name and tooltip, and the menu's name
    lineDensity: "Line density", // slider: how close together the rows are
    ridgeHeight: "Ridge height", // slider: how tall the ridges rise
    mist: "Mist", // switch
    mistStrength: "Mist strength", // slider
    mistColor: "Mist color", // colour picker
    tiltShift: "Tilt shift", // switch
    tiltShiftStrength: "Blur strength", // slider: how much the far ridges blur
    tiltShiftDistance: "Focus width", // slider: how tall the sharp band in the middle is
    vignette: "Vignette", // switch
    vignetteStrength: "Vignette strength", // slider: how much the corners darken
  },
  capture: {
    label: "Save image", // the camera button's accessible name and tooltip
    fileName: "elevation-ridgelines", // the saved image's name, before the view's position and .png
    // The credits drawn into saved images, in place of the page's: the first line styled like the byline
    credits: [
      "Generated with Elevation Ridgelines.",
      "Elevation Data: Terrain Tiles on AWS (SRTM, GMTED2010, ETOPO1, 3DEP, EU-DEM and others)",
    ],
  },
  colormapTypes: {
    sequential: "Sequential",
    diverging: "Diverging",
    multi: "Multi-sequential",
  },
  credits: {
    byline: "Peter Atwood, 2026", // its own line, above the data credits
    data: "Elevation: Terrain Tiles on AWS (SRTM, GMTED2010, ETOPO1, 3DEP, EU-DEM and others).",
    inspired: "Inspired by John Nelson", // follows the data credits, linked to inspiredUrl
    inspiredUrl: "https://www.instagram.com/p/C4QOzPqL-dA/",
  },
  errors: {
    webgl: "This map needs WebGL 2, which this browser or device doesn't support. Try a recent version of Chrome, Edge, Firefox or Safari.",
  },
};
