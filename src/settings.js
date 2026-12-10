// The settings menu: a button beside the ramp picker that opens line, mist, tilt-shift and vignette controls.
// Writes straight into CONFIG; refresh() syncs it back after outside edits.
import { CONFIG } from "./config.js";
import { STRINGS } from "./strings.js";

// Each group: an optional switch, then the controls it enables. Keys are CONFIG keys and, unless a
// control names its own `label`, STRINGS.settings keys. A control with toSlider/fromSlider shows its
// CONFIG value on a different scale.
const DENSITY = { most: 4, least: 30 }; // rowSpacing (CSS px) at each end of the line density slider
const GROUPS = [
  {
    controls: [
      {
        key: "rowSpacing",
        label: "lineDensity",
        type: "range",
        min: 0,
        max: 1,
        step: 0.01,
        // Even steps in log spacing, so each notch adds about the same share of lines; right is denser
        toSlider: (v) => Math.log(DENSITY.least / v) / Math.log(DENSITY.least / DENSITY.most),
        fromSlider: (t) => DENSITY.least * (DENSITY.most / DENSITY.least) ** t,
      },
      { key: "heightReach", label: "ridgeHeight", type: "range", min: 0.5, max: 14, step: 0.25 },
    ],
  },
  {
    toggle: "mist",
    controls: [
      { key: "mistStrength", type: "range", min: 0, max: 1, step: 0.01 },
      { key: "mistColor", type: "color" },
    ],
  },
  {
    toggle: "tiltShift",
    controls: [
      { key: "tiltShiftStrength", type: "range", min: 0.5, max: 16, step: 0.5 },
      { key: "tiltShiftDistance", type: "range", min: 0, max: 0.9, step: 0.01 },
    ],
  },
  {
    toggle: "vignette",
    controls: [{ key: "vignetteStrength", type: "range", min: 0, max: 1, step: 0.01 }],
  },
];

const ICON = `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
  <path d="M2 4h12M2 8h12M2 12h12"/>
  <circle cx="5" cy="4" r="1.6" fill="var(--panel-solid)"/>
  <circle cx="11" cy="8" r="1.6" fill="var(--panel-solid)"/>
  <circle cx="7" cy="12" r="1.6" fill="var(--panel-solid)"/>
</svg>`;

export function buildSettings(root, onChange) {
  root.innerHTML = `
    <button type="button" class="settings-button" aria-haspopup="true" aria-expanded="false">${ICON}</button>
    <div class="settings-popover" hidden></div>`;
  const button = root.querySelector(".settings-button");
  const popover = root.querySelector(".settings-popover");
  const inputs = {}; // CONFIG key → input
  const names = {}; // CONFIG key → the span holding its label
  const specs = {}; // CONFIG key → control spec

  for (const group of GROUPS) {
    const section = document.createElement("div");
    section.className = "settings-group";
    if (group.toggle) {
      section.append(row("switch-row", { key: group.toggle, type: "checkbox" }));
      inputs[group.toggle].setAttribute("role", "switch");
    }
    for (const c of group.controls) {
      const r = row(c.type === "color" ? "color-row" : "slider-row", c);
      const input = inputs[c.key];
      if (c.type === "range") Object.assign(input, { min: c.min, max: c.max, step: c.step });
      section.append(r);
    }
    popover.append(section);
  }

  function row(className, spec) {
    const { key, type } = spec;
    specs[key] = spec;
    const label = document.createElement("label");
    label.className = className;
    const name = document.createElement("span");
    const input = document.createElement("input");
    input.type = type;
    input.addEventListener("input", () => {
      if (type === "checkbox") CONFIG[key] = input.checked;
      else if (type === "range") CONFIG[key] = spec.fromSlider ? spec.fromSlider(Number(input.value)) : Number(input.value);
      else CONFIG[key] = input.value;
      refresh();
      onChange();
    });
    label.append(name, input);
    inputs[key] = input;
    names[key] = name;
    return label;
  }

  function open() {
    popover.hidden = false;
    button.setAttribute("aria-expanded", "true");
    popover.querySelector("input").focus();
    document.addEventListener("pointerdown", onOutside, true);
  }

  function close(refocus = true) {
    if (popover.hidden) return;
    popover.hidden = true;
    button.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", onOutside, true);
    if (refocus) button.focus();
  }

  function onOutside(e) {
    if (!root.contains(e.target)) close(false);
  }

  button.addEventListener("click", () => (popover.hidden ? open() : close()));
  popover.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      close();
      e.preventDefault();
    }
  });
  root.addEventListener("focusout", (e) => {
    if (!popover.hidden && e.relatedTarget && !root.contains(e.relatedTarget)) close(false);
  });

  function refresh() {
    const s = STRINGS.settings;
    button.setAttribute("aria-label", s.label);
    button.title = s.label;
    popover.setAttribute("aria-label", s.label);
    for (const key in inputs) {
      const spec = specs[key];
      names[key].textContent = s[spec.label ?? key];
      const input = inputs[key];
      if (input.type === "checkbox") input.checked = CONFIG[key];
      else input.value = spec.toSlider ? spec.toSlider(CONFIG[key]) : CONFIG[key];
    }
    // A group's controls are dimmed and inactive while its switch is off
    for (const group of GROUPS) {
      if (!group.toggle) continue;
      for (const c of group.controls) {
        inputs[c.key].disabled = !CONFIG[group.toggle];
        inputs[c.key].parentElement.classList.toggle("is-disabled", !CONFIG[group.toggle]);
      }
    }
  }

  refresh();
  return { refresh };
}
