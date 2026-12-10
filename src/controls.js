// The colour ramp picker: a swatch of the current ramp that opens a list of every ramp.
// Writes straight into CONFIG; refresh() syncs it back after outside edits.
import { CONFIG } from "./config.js";
import { STRINGS } from "./strings.js";
import { COLORMAPS } from "./colormaps.js";

const TYPE_ORDER = ["sequential", "multi", "diverging"];

export function buildControls(root, onChange) {
  root.innerHTML = `
    <button type="button" class="ramp-swatch" aria-haspopup="true" aria-expanded="false"></button>
    <div class="ramp-popover" hidden>
      <label class="ramp-reverse switch-row">
        <input type="checkbox" role="switch" />
        <span></span>
      </label>
      <div class="ramp-list" role="listbox" tabindex="-1"></div>
    </div>`;
  const swatch = root.querySelector(".ramp-swatch");
  const popover = root.querySelector(".ramp-popover");
  const list = root.querySelector(".ramp-list");
  const reverse = root.querySelector(".ramp-reverse input");

  // Group by library, then type
  const groups = new Map();
  for (const m of COLORMAPS) {
    const g = `${m.library}|${m.type}`;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(m);
  }
  const ordered = [...groups.entries()].sort(([a], [b]) => {
    const [la, ta] = a.split("|");
    const [lb, tb] = b.split("|");
    return la.localeCompare(lb) || TYPE_ORDER.indexOf(ta) - TYPE_ORDER.indexOf(tb);
  });

  const headings = [];
  const options = [];
  for (const [g, maps] of ordered) {
    const head = document.createElement("div");
    head.className = "ramp-group";
    head.setAttribute("role", "presentation");
    head.dataset.group = g;
    list.append(head);
    headings.push(head);
    for (const m of maps) {
      const opt = document.createElement("div");
      opt.className = "ramp-option";
      opt.setAttribute("role", "option");
      opt.tabIndex = -1;
      opt.dataset.id = m.id;
      opt.innerHTML = `<span class="ramp-bar"></span><span class="ramp-name"></span>`;
      opt.querySelector(".ramp-name").textContent = m.name;
      list.append(opt);
      options.push(opt);
    }
  }

  function open() {
    popover.hidden = false;
    swatch.setAttribute("aria-expanded", "true");
    const current = options.find((o) => o.dataset.id === CONFIG.colormap) ?? options[0];
    current.scrollIntoView({ block: "center" });
    current.focus({ preventScroll: true });
    document.addEventListener("pointerdown", onOutside, true);
  }

  function close(refocus = true) {
    if (popover.hidden) return;
    popover.hidden = true;
    swatch.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", onOutside, true);
    if (refocus) swatch.focus();
  }

  function onOutside(e) {
    if (!root.contains(e.target)) close(false);
  }

  // Picking a ramp keeps the list open, so ramps can be compared; Escape, the swatch or a click outside closes it
  function choose(opt) {
    CONFIG.colormap = opt.dataset.id;
    refresh();
    onChange();
    opt.focus({ preventScroll: true });
  }

  swatch.addEventListener("click", () => (popover.hidden ? open() : close()));
  reverse.addEventListener("change", () => {
    CONFIG.reverseColormap = reverse.checked;
    refresh();
    onChange();
  });
  popover.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      close();
      e.preventDefault();
    }
  });
  // Close when focus leaves the picker (e.g. tabbing past the list)
  root.addEventListener("focusout", (e) => {
    if (!popover.hidden && e.relatedTarget && !root.contains(e.relatedTarget)) close(false);
  });
  list.addEventListener("click", (e) => {
    const opt = e.target.closest(".ramp-option");
    if (opt) choose(opt);
  });
  list.addEventListener("keydown", (e) => {
    const i = options.indexOf(document.activeElement);
    const move = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    if (move) {
      options[Math.max(0, Math.min(options.length - 1, i + move))].focus();
    } else if (e.key === "Home" || e.key === "End") {
      options[e.key === "Home" ? 0 : options.length - 1].focus();
    } else if ((e.key === "Enter" || e.key === " ") && i >= 0) {
      choose(options[i]);
    } else return;
    e.preventDefault();
  });

  function refresh() {
    swatch.setAttribute("aria-label", STRINGS.rampPicker.label);
    swatch.title = STRINGS.rampPicker.label;
    list.setAttribute("aria-label", STRINGS.rampPicker.label);
    root.querySelector(".ramp-reverse span").textContent = STRINGS.rampPicker.reverse;
    reverse.checked = CONFIG.reverseColormap;
    headings.forEach((h) => {
      const [lib, type] = h.dataset.group.split("|");
      h.textContent = `${lib} · ${STRINGS.colormapTypes[type] ?? type}`;
    });
    const map = COLORMAPS.find((m) => m.id === CONFIG.colormap) ?? COLORMAPS[0];
    swatch.style.background = gradient(map.stops, CONFIG.reverseColormap);
    options.forEach((o) => {
      o.setAttribute("aria-selected", String(o.dataset.id === map.id));
      const m = COLORMAPS.find((c) => c.id === o.dataset.id);
      o.querySelector(".ramp-bar").style.background = gradient(m.stops, CONFIG.reverseColormap);
    });
  }

  refresh();
  return { refresh };
}

/** CSS gradient from a stops string (6-digit hex colours, low to high). */
function gradient(stops, reverse = false) {
  const colors = stops.match(/.{6}/g).filter((_, i, a) => i % 4 === 0 || i === a.length - 1).map((h) => `#${h}`);
  if (reverse) colors.reverse();
  return `linear-gradient(to right, ${colors.join(", ")})`;
}
