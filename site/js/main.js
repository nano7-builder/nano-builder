// The theme editor page: load an IPSW, choose presets, see the result live, build a themed copy.

import { explore } from "./explore.js";
import { ICONS } from "./art.js";
import { ICON_PRESETS, loadGlyphs, composeIcon, tapAlpha, styleKey } from "./icons.js";
import { Artwork, drawScreen, loadFonts, toCanvas, W, H } from "./preview.js";
import { APPLE_IPSW, addKnown, sha256 } from "./hash.js";
import { THEME_PRESETS, hexRgb } from "./theme.js";
import { buildTheme, originalForModel } from "./build.js";
import { loadCatalogue as loadNanoApps, buildAppsZip } from "./nanoapps.js";

const $ = (s) => document.querySelector(s);
const SCREENS = ["home", "list", "nowplaying"];

const state = {
  themeId: "graphite",
  customTheme: { dark: "#141518", light: "#ece7dc", accent: "#9a968c", danger: "#a9544b" },
  flat: true,
  font: "stock",       // "stock" or an id from fonts/fonts.json
  icons: { preset: "light", custom: (({ name, ...s }) => structuredClone(s))(ICON_PRESETS.graphite) },
  wall: { type: "stock", a: "#2b2d32", b: "#121316" },
  wallImage: null,     // canvas made from the user's photo
  model: localStorage.getItem("nano-builder.model"), // "2012" | "2015" | null until chosen
  nanoapps: { enabled: false, apps: new Set(), sampleData: false },
};
let loaded = null;     // explore() result for the loaded file
let fileName = "";
let art = null;        // Artwork, once a firmware is loaded
let lastThemeKey = "";
let downloadUrl = null;
let appsUrl = null;
let building = false;
let catalogue = null;  // NanoApps app list (nanoapps/apps.json)
let fontList = [];     // interface fonts (fonts/fonts.json)
const fontBytes = new Map(); // id -> the font file, checked against fonts.json

// ---------- appearance: light or dark page (the system's choice until toggled) ----------

$("#appearance").addEventListener("click", () => {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = dark ? "light" : "dark";
  try { localStorage.setItem("nano-builder.appearance", root.dataset.theme); } catch {}
});

// ---------- loading ----------

$("#pick").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  setControls(false);
  resetBuild();
  $("#verdict").innerHTML = "";
  const status = $("#status");
  try {
    status.textContent = "Reading the file…";
    loaded = null;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const r = await explore(bytes, (step) => { status.textContent = step + "…"; });
    showVerdict(file.name, r);
    status.textContent = "Loading the iPod's fonts…";
    await loadFonts(r);
    loaded = r;
    fileName = file.name;
    art = new Artwork(r.dbBytes, r.db.images);
    lastThemeKey = "";
    status.textContent = file.name;
    setControls(true);
    refreshIconPreviews();
    if (r.known?.nanoapps) state.nanoapps.enabled = true;
    syncNanoApps();
    syncSetup();
    showSetup(false);
    updateBuildPanel();
    render();
  } catch (err) {
    console.error(err);
    status.textContent = "";
    $("#verdict").innerHTML = `<span class="tag error" title="${escapeHtml(err.message)}">Couldn't read this file</span>`;
  }
});

function showVerdict(name, r) {
  const v = $("#verdict");
  if (r.known) {
    const label = (r.known.nanoapps ? "NanoApps 1.1.2" : "Stock 1.1.2") + (state.model ? ` · ${state.model} model` : "");
    v.innerHTML = `<span class="tag" title="${escapeHtml(r.known.label)}">${label}</span>`;
  } else {
    v.innerHTML = `<span class="tag warn" title="SHA-256 ${r.sha256}">Unknown file · preview only</span>`;
  }
}

function setControls(on) {
  for (const id of ["#theme-controls", "#font-controls", "#icon-controls", "#wall-controls", "#nanoapps-controls", "#preset-controls", "#build-controls"]) {
    $(id).disabled = !on;
  }
}

// ---------- current choices ----------

const currentTheme = () => (state.themeId === "custom" ? { name: "Custom", ...state.customTheme } : THEME_PRESETS[state.themeId]);

function wallpaperCanvas() {
  const w = state.wall;
  if (w.type === "image") return state.wallImage;
  if (w.type === "solid" || w.type === "gradient") {
    const c = new OffscreenCanvas(W, H);
    const ctx = c.getContext("2d");
    if (w.type === "solid") ctx.fillStyle = w.a;
    else { const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, w.a); g.addColorStop(1, w.b); ctx.fillStyle = g; }
    ctx.fillRect(0, 0, W, H);
    return c;
  }
  return null; // stock
}

// The Settings picker's thumbnail: the wallpaper scaled to fill w x h (cropping the excess).
function thumbnail(src, w, h) {
  const c = new OffscreenCanvas(w, h), ctx = c.getContext("2d");
  const k = Math.max(w / src.width, h / src.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, (w - src.width * k) / 2, (h - src.height * k) / 2, src.width * k, src.height * k);
  return ctx.getImageData(0, 0, w, h).data;
}

// ---------- rendering ----------

let pending = false;
function render(reset = true) {
  if (reset) resetBuild();
  if (!art || pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    const theme = currentTheme();
    const flat = state.flat && !theme.stock;
    const themeKey = JSON.stringify([theme, flat]);
    if (themeKey !== lastThemeKey) { art.clearThemed(); lastThemeKey = themeKey; }
    const iconStyle = glyphs ? currentIconStyle() : null;
    const s = {
      theme, flat, themeKey,
      icons: new Map(ICONS.map((i) => [i.key, iconStyle ? iconCanvasFor(i.key, iconStyle) : null])),
      wallpaper: wallpaperCanvas(),
      // Home screen pages: 8 stock apps plus any NanoApps, 6 to a page.
      pages: Math.ceil((8 + (state.nanoapps.enabled ? state.nanoapps.apps.size : 0)) / 6),
      fontFamily: state.font !== "stock" && fontBytes.has(state.font) ? `nb-${state.font}` : null,
    };
    try {
      for (const which of SCREENS) drawScreen($(`#pv-${which}`), which, art, s);
    } catch (err) {
      console.error(err);
      $("#preview-note").textContent = `The preview couldn't be drawn: ${err.message}`;
      $("#preview-note").hidden = false;
    }
    updateBuildPanel();
  });
}

// ---------- font ----------

// Each option is drawn in its own font. The preview uses the same files; the build then gives the
// chosen one Helvetica Bold's names and missing characters (sfnt.js), so the iPod picks it up.
async function loadFontList() {
  fontList = await (await fetch("fonts/fonts.json")).json();
  const opt = (id, label, kind, family) =>
    `<label class="font-option" title="${escapeHtml(kind)}"><input type="radio" name="font" value="${id}" ${id === state.font ? "checked" : ""}>` +
    `<span class="aa" style="font-family:${family}">Aa</span><span class="name">${escapeHtml(label)}</span></label>`;
  $("#font-options").innerHTML = opt("stock", "Helvetica", "The iPod's own font", "NanoHelvetica, Helvetica, Arial, sans-serif") +
    fontList.map((f) => opt(f.id, f.label, f.kind, `'nb-${f.id}', sans-serif`)).join("");
  await Promise.all(fontList.map(async (f) => {
    const bytes = new Uint8Array(await (await fetch(`fonts/${f.file}`)).arrayBuffer());
    if ((await sha256(bytes)) !== f.sha256) throw new Error(`fonts/${f.file} doesn't match fonts.json`);
    document.fonts.add(await new FontFace(`nb-${f.id}`, bytes, { weight: "700" }).load());
    fontBytes.set(f.id, bytes);
  }));
  render(false);
}

$("#font-options").addEventListener("change", (e) => { state.font = e.target.value; render(); });

function syncFont() {
  const radio = document.querySelector(`input[name="font"][value="${state.font}"]`);
  if (radio) radio.checked = true;
}

// ---------- theme colour ----------

function chip(top, bottom) {
  return `<span class="chip"><span style="background:${top}"></span><span style="background:${bottom}"></span></span>`;
}

function buildThemeSwatches() {
  const box = $("#theme-swatches");
  const items = Object.entries(THEME_PRESETS).map(([id, t]) => [id, t.name, t.stock ? chip("#dfe3e8", "#3a8ee6") : chip(t.light, t.dark)]);
  items.push(["custom", "Custom", chip("conic-gradient(red, yellow, lime, aqua, blue, magenta, red)", "#444")]);
  box.innerHTML = items.map(([id, name, c]) =>
    `<label class="swatch" title="${name}"><input type="radio" name="theme" value="${id}" ${id === state.themeId ? "checked" : ""}>${c}<span class="name">${name}</span></label>`).join("");
  box.addEventListener("change", (e) => {
    state.themeId = e.target.value;
    if (state.themeId !== "custom" && !THEME_PRESETS[state.themeId].stock) Object.assign(state.customTheme, THEME_PRESETS[state.themeId]);
    syncCustomTheme();
    render();
  });
  for (const k of ["dark", "light", "accent"]) {
    $(`#tc-${k}`).addEventListener("input", (e) => { state.customTheme[k] = e.target.value; render(); });
  }
  $("#flat").addEventListener("change", (e) => { state.flat = e.target.checked; render(); });
  syncCustomTheme();
}

function syncCustomTheme() {
  $("#theme-custom").hidden = state.themeId !== "custom";
  for (const k of ["dark", "light", "accent"]) $(`#tc-${k}`).value = state.customTheme[k];
  const stock = currentTheme().stock;
  $("#flat").checked = state.flat && !stock;
  $("#flat").disabled = !!stock;
}

// ---------- icons: glyph sheet + style -> every home-screen icon ----------

let glyphs = null;          // icons.js glyph set from the bundled sheet (icons/glyphs.png)
const iconCanvas = new Map();

const currentIconStyle = () => (state.icons.preset === "stock" ? null
  : state.icons.preset === "custom" ? state.icons.custom : ICON_PRESETS[state.icons.preset]);

function iconCanvasFor(key, style) {
  const k = `${key}|${styleKey(style)}`;
  if (!iconCanvas.has(k)) {
    const px = composeIcon(glyphs, key, style);
    iconCanvas.set(k, px ? toCanvas(px, 112, 112) : null);
  }
  return iconCanvas.get(k);
}

function drawInto(canvas, source) {
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (source) ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
}

// Draw just the icon's tile (its opaque bounding square), so the swatch is the tile edge to edge.
function drawTile(canvas, source) {
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!source) return;
  const { width: w, height: h } = source;
  const a = source.getContext("2d").getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (a[(y * w + x) * 4 + 3] < 128) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const side = Math.max(x1 - x0, y1 - y0) + 1;
  const cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2;
  ctx.drawImage(source, cx - side / 2, cy - side / 2, side, side, 0, 0, canvas.width, canvas.height);
}

function stockIconCanvas(key) {
  const icon = ICONS.find((i) => i.key === key);
  return icon && art?.has(icon.id) ? toCanvas(art.decoded(icon.id), 112, 112) : null;
}

function buildIconPresets() {
  const box = $("#icon-presets");
  box.innerHTML = "";
  for (const id of ["stock", ...Object.keys(ICON_PRESETS), "custom"]) {
    const name = id === "stock" ? "Stock" : id === "custom" ? "Custom" : ICON_PRESETS[id].name;
    const label = document.createElement("label");
    label.className = "icon-preset";
    label.title = name;
    // The selection ring follows the tile: round for Stock and Circle, rounded square otherwise.
    const corner = id === "stock" ? 1 : ICON_PRESETS[id]?.corner;
    if (corner != null) label.style.setProperty("--r", `${corner * 50}%`);
    label.innerHTML = `<input type="radio" name="icon-preset" value="${id}" ${id === state.icons.preset ? "checked" : ""} aria-label="${name}">`;
    if (id === "custom") {
      label.insertAdjacentHTML("beforeend", `<svg viewBox="1.6 1.6 20.8 20.8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
        <path d="M7 8.5h10M7 15.5h10"/><circle cx="10" cy="8.5" r="1.8" fill="currentColor"/><circle cx="14.5" cy="15.5" r="1.8" fill="currentColor"/></svg>`);
    } else {
      const c = document.createElement("canvas");
      c.width = c.height = 112;
      label.append(c);
    }
    box.append(label);
  }
  refreshIconPreviews();
}

// Swatches show the Music icon in each preset; the grid shows every icon the build will replace.
function refreshIconPreviews() {
  for (const c of document.querySelectorAll("#icon-presets canvas")) {
    const id = c.parentElement.querySelector("input").value;
    drawTile(c, id === "stock" ? stockIconCanvas("music") : glyphs && iconCanvasFor("music", ICON_PRESETS[id]));
  }
  const grid = $("#icon-grid");
  const style = currentIconStyle();
  grid.hidden = !style || !glyphs;
  if (grid.hidden) return;
  const keys = ICONS.map((i) => i.key);
  if (state.nanoapps.enabled && catalogue) for (const a of catalogue.apps) if (state.nanoapps.apps.has(a.id)) keys.push(`app-${a.id}`);
  grid.replaceChildren(...keys.map((k) => {
    const c = document.createElement("canvas");
    c.width = c.height = 112;
    c.title = glyphs.cells.get(k)?.label ?? k;
    drawTile(c, iconCanvasFor(k, style)); // tile edge to edge, so every icon sits square in its cell
    return c;
  }));
}

function syncIconControls() {
  $("#icon-custom").hidden = state.icons.preset !== "custom";
  const st = state.icons.custom;
  for (const r of document.querySelectorAll('input[name="ic-bg"]')) r.checked = r.value === st.background.mode;
  for (const r of document.querySelectorAll('input[name="ic-glyph"]')) r.checked = r.value === st.glyph.mode;
  $("#ic-bg-a").value = st.background.a;
  $("#ic-bg-b").value = st.background.b;
  $("#ic-bg-a").hidden = st.background.mode === "app";
  $("#ic-bg-b").hidden = st.background.mode !== "gradient";
  $("#ic-glyph-c").value = st.glyph.colour;
  $("#ic-glyph-c").hidden = st.glyph.mode === "app";
  $("#ic-corner").value = Math.round(st.corner * 100);
  $("#ic-tile").value = st.tile;
  $("#ic-scale").value = Math.round(st.scale * 100);
  $("#ic-rim").checked = st.rim > 0;
}

function iconsChanged() {
  syncIconControls();
  refreshIconPreviews();
  render();
}

$("#icon-presets").addEventListener("change", (e) => {
  const id = e.target.value;
  // Custom starts from whatever was showing.
  if (id === "custom" && state.icons.preset !== "custom") {
    const { name, ...base } = ICON_PRESETS[state.icons.preset] ?? ICON_PRESETS.graphite;
    state.icons.custom = structuredClone(base);
  }
  state.icons.preset = id;
  iconsChanged();
});
document.querySelectorAll('input[name="ic-bg"]').forEach((r) => r.addEventListener("change", (e) => { state.icons.custom.background.mode = e.target.value; iconsChanged(); }));
document.querySelectorAll('input[name="ic-glyph"]').forEach((r) => r.addEventListener("change", (e) => { state.icons.custom.glyph.mode = e.target.value; iconsChanged(); }));
$("#ic-bg-a").addEventListener("input", (e) => { state.icons.custom.background.a = e.target.value; iconsChanged(); });
$("#ic-bg-b").addEventListener("input", (e) => { state.icons.custom.background.b = e.target.value; iconsChanged(); });
$("#ic-glyph-c").addEventListener("input", (e) => { state.icons.custom.glyph.colour = e.target.value; iconsChanged(); });
$("#ic-corner").addEventListener("input", (e) => { state.icons.custom.corner = e.target.value / 100; iconsChanged(); });
$("#ic-tile").addEventListener("input", (e) => { state.icons.custom.tile = +e.target.value; iconsChanged(); });
$("#ic-scale").addEventListener("input", (e) => { state.icons.custom.scale = e.target.value / 100; iconsChanged(); });
$("#ic-rim").addEventListener("change", (e) => { state.icons.custom.rim = e.target.checked ? 0.24 : 0; iconsChanged(); });

async function loadIcons() {
  glyphs = await loadGlyphs();
  buildIconPresets();
  syncIconControls();
  render(false);
}

// App icons for the NanoApps download (null keeps NanoApps' own icon).
function appIconFor(id) {
  const style = currentIconStyle();
  return style && glyphs ? composeIcon(glyphs, `app-${id}`, style) : null;
}

// ---------- wallpaper ----------

document.querySelectorAll('input[name="wall"]').forEach((r) => r.addEventListener("change", (e) => {
  state.wall.type = e.target.value;
  syncWall();
  render();
}));
$("#wall-a").addEventListener("input", (e) => { state.wall.a = e.target.value; render(); });
$("#wall-b").addEventListener("input", (e) => { state.wall.b = e.target.value; render(); });
$("#wall-file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const bmp = await createImageBitmap(file);
    const c = new OffscreenCanvas(W, H);
    const ctx = c.getContext("2d");
    const k = Math.max(W / bmp.width, H / bmp.height); // cover: crop to fill
    const dw = bmp.width * k, dh = bmp.height * k;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, (W - dw) / 2, (H - dh) / 2, dw, dh);
    state.wallImage = c;
    $("#wall-file-name").textContent = file.name;
  } catch {
    $("#wall-file-name").textContent = "That file couldn't be opened as an image.";
    state.wallImage = null;
  }
  render();
});

function syncWall() {
  const t = state.wall.type;
  document.querySelector(`input[name="wall"][value="${t}"]`).checked = true;
  $("#wall-colours").hidden = t !== "solid" && t !== "gradient";
  $("#wall-b-wrap").hidden = t !== "gradient";
  $("#wall-image").hidden = t !== "image";
  // Pictures and gradients go into a wallpaper slot the iPod doesn't select by itself.
  $("#wall-note").hidden = t !== "image" && t !== "gradient";
  $("#wall-a").value = state.wall.a;
  $("#wall-b").value = state.wall.b;
}

// ---------- presets ----------

$("#save-preset").addEventListener("click", () => {
  const preset = {
    format: "nano-builder-theme",
    version: 1,
    theme: state.themeId === "custom" ? { custom: state.customTheme } : state.themeId,
    flatControls: state.flat,
    font: state.font,
    icons: state.icons.preset === "custom" ? { custom: state.icons.custom } : state.icons.preset,
    wallpaper: state.wall.type === "image" ? { type: "stock" } : state.wall,
    nanoapps: { enabled: state.nanoapps.enabled, apps: [...state.nanoapps.apps], sampleData: state.nanoapps.sampleData },
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(preset, null, 2)], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: "nano-theme.json" });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$("#load-preset").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    const p = JSON.parse(await file.text());
    if (p.format !== "nano-builder-theme") throw new Error("not a nano-builder preset");
    const isHex = (v) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
    if (typeof p.theme === "string" && THEME_PRESETS[p.theme]) state.themeId = p.theme;
    else if (p.theme?.custom && ["dark", "light", "accent"].every((k) => isHex(p.theme.custom[k]))) {
      state.themeId = "custom";
      Object.assign(state.customTheme, p.theme.custom);
    }
    if (typeof p.flatControls === "boolean") state.flat = p.flatControls;
    if (p.font === "stock" || fontList.some((f) => f.id === p.font)) state.font = p.font;
    // Older presets may have an appBackground; it's ignored (the firmware draws list rows itself).
    if (typeof p.icons === "string") {
      // "graphite" also covers presets saved before icons became composable.
      if (p.icons === "stock" || ICON_PRESETS[p.icons]) state.icons.preset = p.icons;
    } else if (p.icons?.custom?.background && p.icons.custom.glyph) {
      state.icons.preset = "custom";
      state.icons.custom = { ...state.icons.custom, ...p.icons.custom };
    }
    if (p.nanoapps && typeof p.nanoapps.enabled === "boolean") {
      state.nanoapps.enabled = p.nanoapps.enabled;
      if (Array.isArray(p.nanoapps.apps)) state.nanoapps.apps = new Set(p.nanoapps.apps.filter((id) => catalogue?.apps.some((a) => a.id === id)));
      if (typeof p.nanoapps.sampleData === "boolean") state.nanoapps.sampleData = p.nanoapps.sampleData;
      syncNanoApps();
    }
    if (p.wallpaper && ["stock", "solid", "gradient"].includes(p.wallpaper.type)) {
      state.wall.type = p.wallpaper.type;
      if (isHex(p.wallpaper.a)) state.wall.a = p.wallpaper.a;
      if (isHex(p.wallpaper.b)) state.wall.b = p.wallpaper.b;
    }
    document.querySelector(`input[name="theme"][value="${state.themeId}"]`).checked = true;
    const iconRadio = document.querySelector(`input[name="icon-preset"][value="${state.icons.preset}"]`);
    if (iconRadio) iconRadio.checked = true;
    syncIconControls();
    refreshIconPreviews();
    syncCustomTheme(); syncWall(); syncFont();
    render();
  } catch (err) {
    alert(`Couldn't load that preset: ${err.message}`);
  }
});

// ---------- build ----------

document.querySelectorAll('input[name="model"]').forEach((r) => {
  r.checked = r.value === state.model;
  r.addEventListener("change", (e) => {
    state.model = e.target.value;
    localStorage.setItem("nano-builder.model", state.model);
    resetBuild();
    syncSetup();
    if (loaded) showVerdict(fileName, loaded);
    updateBuildPanel();
  });
});

// ---------- setup: which iPod, NanoApps or not, where to get the matching firmware ----------

let nanoRelease = null;   // nanoapps/release.json, once loaded

function syncSetup() {
  for (const r of document.querySelectorAll('input[name="setup-na"]')) r.checked = (r.value === "1") === state.nanoapps.enabled;
  const a = $("#setup-download");
  $("#pick-label").setAttribute("aria-disabled", String(!state.model));
  $("#pick").disabled = !state.model;
  if (!state.model) {
    a.setAttribute("aria-disabled", "true");
    a.removeAttribute("href");
    a.textContent = "Download";
    $("#setup-source").textContent = "Choose your model first.";
    return;
  }
  const mb = (n) => `${Math.round(n / 1e6)} MB`;
  let file;
  if (state.nanoapps.enabled) {
    file = nanoRelease?.ipsw?.[state.model];
    $("#setup-source").textContent = file ? `from NanoApps on GitHub · ${mb(file.size)}` : "Loading NanoApps release…";
  } else {
    file = APPLE_IPSW;
    $("#setup-source").textContent = `from Apple · ${mb(file.size)}`;
  }
  a.setAttribute("aria-disabled", String(!file));
  if (file) { a.href = file.url; a.textContent = `Download ${file.file}`; } else a.removeAttribute("href");
}

function showSetup(on) {
  $("#setup").hidden = !on;
  document.querySelector(".screens").hidden = on || !loaded;
  $("#open-setup").hidden = on || !loaded;
  $("#setup-back").hidden = !loaded;
}

document.querySelectorAll('input[name="setup-na"]').forEach((r) => r.addEventListener("change", (e) => {
  state.nanoapps.enabled = e.target.value === "1";
  syncNanoApps();
  syncSetup();
}));
$("#open-setup").addEventListener("click", () => showSetup(true));
$("#setup-back").addEventListener("click", () => showSetup(false));

function buildBlocker() {
  if (!loaded) return "Load your firmware first.";
  if (!loaded.known?.buildable) return "This file can be previewed but not built. Use Apple's 1.1.2 file or a NanoApps release (see Setup).";
  if (!state.model) return "Choose your iPod model in Setup first.";
  if (state.wall.type === "image" && !state.wallImage) return "Choose a wallpaper image, or pick another wallpaper option.";
  return null;
}

function updateBuildPanel() {
  const blocker = buildBlocker();
  $("#build").disabled = !!blocker || building;
  $("#build-blocker").hidden = !blocker || !loaded;
  $("#build-blocker").textContent = blocker ?? "";
}

function resetBuild() {
  if (building) return;
  if (downloadUrl) { URL.revokeObjectURL(downloadUrl); downloadUrl = null; }
  if (appsUrl) { URL.revokeObjectURL(appsUrl); appsUrl = null; }
  $("#build-result").innerHTML = "";
  $("#build-status").textContent = "";
}

$("#build").addEventListener("click", async () => {
  if (buildBlocker() || building) return;
  resetBuild();
  building = true;
  setControls(false);
  updateBuildPanel();
  const status = $("#build-status");
  try {
    const theme = currentTheme();
    const iconStyle = currentIconStyle();
    const wall = wallpaperCanvas();
    const look = {
      theme,
      flat: state.flat && !theme.stock,
      icons: iconStyle ? new Map(ICONS.map((i) => [i.key, composeIcon(glyphs, i.key, iconStyle)])) : null,
      tap: iconStyle ? tapAlpha(iconStyle) : null,
      wallpaper: wall ? wall.getContext("2d").getImageData(0, 0, W, H).data : null,
      wallpaperThumb: wall ? thumbnail(wall, 117, 200) : null,
      wallpaperSolid: state.wall.type === "solid" ? hexRgb(state.wall.a) : null,
      font: state.font === "stock" ? null : { id: state.font, bytes: fontBytes.get(state.font) },
      model: state.model,
    };
    if (look.font && !look.font.bytes) throw new Error("The font hasn't loaded yet. Try again in a moment.");
    const t0 = performance.now();
    const { blob, report } = await buildTheme(loaded, look, (s) => { status.textContent = s + "…"; });
    const seconds = ((performance.now() - t0) / 1000).toFixed(1);
    downloadUrl = URL.createObjectURL(blob);
    const name = fileName.replace(/\.ipsw$/i, "") + `-${(theme.name ?? "theme").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${report.model}.ipsw`;
    const formats = Object.entries(report.byFormat).map(([f, n]) => `${n} × ${f}`).join(", ");
    const fontLabel = report.font ? fontList.find((f) => f.id === report.font.id)?.label ?? report.font.id : "";
    const fontNote = report.font ? `; font ${fontLabel}, with ${report.font.filled.toLocaleString()} characters it lacks taken from Helvetica Bold` : "";

    // NanoApps disk files: the chosen apps, picked from NanoApps' own release zip.
    let apps = null, appsName = "";
    if (state.nanoapps.enabled) {
      apps = await buildAppsZip(state.nanoapps, (s) => { status.textContent = s + "…"; }, appIconFor);
      if (apps) {
        appsUrl = URL.createObjectURL(apps.blob);
        appsName = `NanoApps-disk-${apps.apps}-apps.zip`;
      }
    }
    status.textContent = "";
    const parts = [apps?.apps ? `${apps.apps} apps` : "", apps ? `${apps.runtime} runtime` : "", apps?.sampleData ? "sample data" : ""].filter(Boolean).join(", ");
    $("#build-result").innerHTML = `
      <div class="done" title="${report.images.toLocaleString()} images${escapeHtml(fontNote)}; ${report.changedBytes.toLocaleString()} bytes changed (${formats}), all where intended; ${seconds} s. SHA-256 ${report.sha256}">
        <strong>Built and checked</strong></div>
      <div class="row">
        <a class="button primary" id="download" href="${downloadUrl}" download="${escapeHtml(name)}">Download IPSW</a>
        ${apps ? `<a class="button" id="download-apps" href="${appsUrl}" download="${escapeHtml(appsName)}" title="${escapeHtml(parts)} · NanoApps ${escapeHtml(apps.release.source_commit.slice(0, 7))}">Download apps</a>` : ""}
      </div>
      <details><summary>Install</summary>
        <ol>
          <li>In iTunes, hold <kbd>Shift</kbd> and click <strong>Check for Update</strong> (in Finder, hold <kbd>Option</kbd> and click <strong>Update</strong>). Don't use Restore: it erases the iPod.</li>
          <li>Choose <code>${escapeHtml(name)}</code>.</li>
          ${apps ? `<li>Unzip <code>${escapeHtml(appsName)}</code>, copy everything in it to the top of the iPod's disk, replacing what's there, then eject.</li>` : ""}
        </ol>
        To undo, update the same way with <a href="#" class="link" id="download-undo">your original IPSW</a>.
        Restoring instead erases the iPod and installs Apple's version for your model${state.model === "2012" ? " (1.0.4 on the 2012 model)" : ""}.
      </details>`;
    $("#download-undo").addEventListener("click", async (e) => {
      e.preventDefault();
      const link = e.currentTarget;
      if (link.dataset.busy) return;
      link.dataset.busy = "1";
      const label = link.textContent;
      link.textContent = "Preparing…";
      try {
        const blob = await originalForModel(loaded, state.model);
        const url = URL.createObjectURL(blob);
        const a = Object.assign(document.createElement("a"), { href: url, download: fileName.replace(/\.ipsw$/i, "") + `-original-${state.model}.ipsw` });
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } catch (err) {
        console.error(err);
        alert(err.message);
      } finally {
        link.textContent = label;
        delete link.dataset.busy;
      }
    });
  } catch (err) {
    console.error(err);
    status.textContent = "";
    $("#build-result").innerHTML = `<div class="error">${escapeHtml(err.message)}</div>`;
  } finally {
    building = false;
    setControls(true);
    updateBuildPanel();
  }
});

// ---------- start ----------

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

buildThemeSwatches();
syncWall();
loadFontList().catch((err) => console.warn("fonts", err));
loadIcons().catch((err) => console.warn("icons", err));
syncSetup();
loadCatalogue().catch((err) => console.warn("NanoApps catalogue", err));

// ---------- NanoApps: app picker; the build adds a disk download with the chosen apps ----------

async function loadCatalogue() {
  let release;
  ({ catalogue, release } = await loadNanoApps());
  nanoRelease = release;
  for (const [model, f] of Object.entries(release.ipsw ?? {})) {
    addKnown(f.sha256, { name: f.file, label: `NanoApps release for the ${model} model, software 1.1.2`, buildable: true, nanoapps: true, model });
  }
  state.nanoapps.apps = new Set(catalogue.defaults);
  const list = $("#apps-list");
  list.innerHTML = catalogue.groups.map((g) => `<h3>${escapeHtml(g)}</h3>` + catalogue.apps.filter((a) => a.group === g).map((a) =>
    `<label class="app"><input type="checkbox" value="${a.id}"><span class="dot" style="background:${a.colour}"></span>${escapeHtml(a.name)}</label>`).join("")).join("");
  syncNanoApps();
  syncSetup();
}

function syncNanoApps() {
  // The section only appears when NanoApps was chosen in setup (or a NanoApps IPSW was opened).
  $("#nanoapps-controls").hidden = !state.nanoapps.enabled;
  $("#na-data").checked = state.nanoapps.sampleData;
  $("#na-data-note").hidden = !state.nanoapps.sampleData;
  $("#na-base").hidden = !loaded || !!loaded.known?.nanoapps;
  if (!catalogue) return;
  for (const box of document.querySelectorAll("#apps-list input")) box.checked = state.nanoapps.apps.has(box.value);
  $("#apps-count").textContent = `${state.nanoapps.apps.size} of ${catalogue.apps.length} apps`;
  refreshIconPreviews();
  render(false); // home screen page count follows the app list
}

$("#apps-list").addEventListener("change", (e) => {
  if (e.target.checked) state.nanoapps.apps.add(e.target.value);
  else state.nanoapps.apps.delete(e.target.value);
  syncNanoApps();
});
$("#na-data").addEventListener("change", (e) => { state.nanoapps.sampleData = e.target.checked; $("#na-data-note").hidden = !e.target.checked; resetBuild(); });
$("#apps-all").addEventListener("click", () => { state.nanoapps.apps = new Set(catalogue.apps.map((a) => a.id)); syncNanoApps(); });
$("#apps-none").addEventListener("click", () => { state.nanoapps.apps.clear(); syncNanoApps(); });
