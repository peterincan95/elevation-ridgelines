// The settings menu: a button beside the ramp picker that opens mist and tilt-shift controls.
// Writes straight into CONFIG; refresh() syncs it back after outside edits.
import { CONFIG } from "./config.js";
import { STRINGS } from "./strings.js";

// Each group: a switch, then the controls it enables. Keys are CONFIG keys and STRINGS.settings keys.
const GROUPS = [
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

  for (const group of GROUPS) {
    const section = document.createElement("div");
    section.className = "settings-group";
    section.append(row("switch-row", group.toggle, "checkbox"));
    inputs[group.toggle].setAttribute("role", "switch");
    for (const c of group.controls) {
      const r = row(c.type === "color" ? "color-row" : "slider-row", c.key, c.type);
      const input = inputs[c.key];
      if (c.type === "range") Object.assign(input, { min: c.min, max: c.max, step: c.step });
      section.append(r);
    }
    popover.append(section);
  }

  function row(className, key, type) {
    const label = document.createElement("label");
    label.className = className;
    const name = document.createElement("span");
    const input = document.createElement("input");
    input.type = type;
    input.addEventListener("input", () => {
      CONFIG[key] = type === "checkbox" ? input.checked : type === "range" ? Number(input.value) : input.value;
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
    inputs[GROUPS[0].toggle].focus();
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
      names[key].textContent = s[key];
      const input = inputs[key];
      if (input.type === "checkbox") input.checked = CONFIG[key];
      else input.value = CONFIG[key];
    }
    // A group's controls are dimmed and inactive while its switch is off
    for (const group of GROUPS) {
      for (const c of group.controls) {
        inputs[c.key].disabled = !CONFIG[group.toggle];
        inputs[c.key].parentElement.classList.toggle("is-disabled", !CONFIG[group.toggle]);
      }
    }
  }

  refresh();
  return { refresh };
}
