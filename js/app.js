'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const FONT_API = 'https://api.fontsource.org/v1/fonts';
const FONT_CDN = 'https://cdn.jsdelivr.net/fontsource/fonts';
const STORE_KEY = 'fontmosh-raster-patch-v1';

const state = {
  nodes: new Map(), links: [], nextId: 1, selected: null, display: null,
  pan: { x: 40, y: 40 }, zoom: 1, fontList: [], fontIndex: new Map(), fontByName: new Map(),
  assets: new Map(), // uploaded files (images) by key: { name, data: dataURL } – saved with the patch
};

// =================================================================== input ports
// A node has fixed inputs (T.inputs, ports 0, 1, …). With T.varInputs = { label, min, max } it gets a
// growing list instead: ports 0 … k-1 named "label 1 … k" (always one free port after the last
// connected one), and T.inputs become extra ports 100, 101, … shown below them (e.g. a mask).
function portList(n) {
  const T = NODE_TYPES[n.type];
  if (!T.varInputs) return T.inputs.map((name, i) => ({ port: i, name: t(name) }));
  const V = T.varInputs;
  let hi = -1;
  for (const l of state.links) if (l.to === n.id && l.port < 100) hi = Math.max(hi, l.port);
  const count = Math.min(V.max || 16, Math.max(V.min || 1, hi + 2));
  const out = [];
  for (let i = 0; i < count; i++) out.push({ port: i, name: t(V.label || 'in') + ' ' + (i + 1) });
  T.inputs.forEach((name, i) => out.push({ port: 100 + i, name: t(name) }));
  return out;
}
function portsHtml(n) {
  return portList(n).map(p => `<div class="port in" data-port="${p.port}"><span>${esc(p.name)}</span></div>`).join('');
}
// rebuild the input ports of nodes with a growing input list when their connections changed
function refreshPorts(n) {
  const html = portsHtml(n), ins = n.el.querySelector('.ins');
  if (ins.dataset.sig !== html) { ins.innerHTML = html; ins.dataset.sig = html; }
}

// =================================================================== assets (uploaded images)
// assetImage(key) returns { w, h, d: Uint8ClampedArray RGBA } once the image is decoded, else null.
// Decoding is async; when it finishes the whole graph is recomputed.
const assetPixels = new Map();
function assetImage(key) {
  if (!key || !state.assets.has(key)) return null;
  const hit = assetPixels.get(key);
  if (hit) return hit.ready ? hit.px : null;
  const rec = { ready: false, px: null };
  assetPixels.set(key, rec);
  const img = new Image();
  img.onload = () => {
    // SVGs without a size report 0 or 150 px: draw them large enough to stay crisp
    const svg = state.assets.get(key).data.startsWith('data:image/svg');
    let w = img.naturalWidth || 1024, h = img.naturalHeight || 1024;
    const k = Math.min((svg ? 1600 : 1400) / Math.max(w, h), svg ? 8 : 1);
    w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k));
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0, w, h);
    rec.px = { w, h, d: cx.getImageData(0, 0, w, h).data }; rec.ready = true;
    for (const n of state.nodes.values()) for (const p of NODE_TYPES[n.type].params) if (p.type === 'file' && n.params[p.id].v === key) touch(n.id);
  };
  img.onerror = () => { rec.ready = true; toast(t('Bild konnte nicht gelesen werden')); };
  img.src = state.assets.get(key).data;
  return null;
}

// read a png/jpg/svg file into the asset store; big bitmaps are scaled down to keep patches small
function uploadAsset(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onerror = () => reject(fr.error);
    fr.onload = () => {
      const data = fr.result, key = 'a' + G.hash(data).toString(36);
      const done = d => { state.assets.set(key, { name: file.name, data: d }); resolve(key); };
      if (data.startsWith('data:image/svg')) return done(data);
      const img = new Image();
      img.onerror = () => reject(new Error(t('Bild konnte nicht gelesen werden')));
      img.onload = () => {
        const max = 1200, k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        if (k === 1 && data.length < 1.5e6) return done(data);
        const cv = document.createElement('canvas');
        cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        done(cv.toDataURL('image/png'));
      };
      img.src = data;
    };
    fr.readAsDataURL(file);
  });
}

let dirty = true, thumbsDirty = true, reqCounter = 0;

// =================================================================== graph core
const fontKey = n => [n.params.family.v, n.params.weight.v, n.params.italic.v].join('|');

// keepFonts: Map fontKey -> loaded font state (reused on undo/redo instead of reloading)
function createNode(type, x, y, values, id, keepFonts) {
  const T = NODE_TYPES[type];
  if (!T) return null;
  const n = { id: id || state.nextId++, type, x, y, params: {}, state: {} };
  state.nextId = Math.max(state.nextId, n.id + 1);
  for (const p of T.params) n.params[p.id] = { v: p.def, mod: null };
  if (values) for (const k in values) if (n.params[k]) {
    const v = values[k];
    if (v && typeof v === 'object') { n.params[k].v = v.v; n.params[k].mod = v.mod || null; if (v.link) n.params[k].link = true; }
    else n.params[k].v = v;
  }
  // a plugin can translate values of an older version (e.g. a renamed or replaced parameter)
  if (values && T.migrate) T.migrate(values, n.params);
  // select values a plugin no longer offers (renamed options) fall back to the default
  for (const p of T.params) if (p.type === 'select' && !p.options.includes(n.params[p.id].v)) n.params[p.id].v = p.def;
  state.nodes.set(n.id, n);
  buildNodeEl(n);
  if (type === 'font') {
    const kept = keepFonts && keepFonts.get(fontKey(n));
    if (kept) { n.state.font = kept; updateNodeEl(n); }
    else loadSourceFont(n);
  }
  touch(n.id);
  return n;
}

// Deleting keeps the chain intact: whatever fed a deleted node (its first connected input) is
// wired to everything the deleted node fed – like pulling the node out of the cable.
// Several nodes in a row are bridged as a whole.
function deleteNodes(ids) {
  const del = new Set([...ids].filter(id => state.nodes.has(id)));
  if (!del.size) return;
  action(() => {
    const feed = id => { // first upstream node that is not deleted, following first connected inputs
      const seen = new Set();
      while (del.has(id) && !seen.has(id)) {
        seen.add(id);
        const ins = state.links.filter(l => l.to === id).sort((a, b) => a.port - b.port);
        if (!ins.length) return null;
        id = ins[0].from;
      }
      return del.has(id) ? null : id;
    };
    const bridges = [];
    for (const l of state.links) if (del.has(l.from) && !del.has(l.to)) {
      const src = feed(l.from);
      if (src != null) bridges.push({ from: src, to: l.to, port: l.port });
    }
    const newDisplay = del.has(state.display) ? feed(state.display) : state.display;
    const fed = [...downstream([...del])]; // before the links are gone
    state.links = state.links.filter(l => !del.has(l.from) && !del.has(l.to)).concat(bridges);
    for (const id of del) { state.nodes.get(id).el.remove(); state.nodes.delete(id); selSet.delete(id); }
    if (del.has(state.selected)) state.selected = null;
    if (del.has(state.display)) setDisplay(newDisplay != null ? newDisplay : ([...state.nodes.keys()].pop() || null));
    setSelection([...selSet]);
    renderInspector(); drawWires(); touch(fed);
  });
}
function deleteNode(id) { deleteNodes([id]); }

function reaches(a, b) { // is b reachable downstream from a?
  const seen = new Set(), stack = [a];
  while (stack.length) {
    const x = stack.pop();
    if (x === b) return true;
    if (seen.has(x)) continue;
    seen.add(x);
    for (const l of state.links) if (l.from === x) stack.push(l.to);
  }
  return false;
}

function connect(from, to, port) {
  if (from === to || reaches(to, from)) { toast(t('Zyklus nicht erlaubt')); return; }
  action(() => {
    state.links = state.links.filter(l => !(l.to === to && l.port === port));
    state.links.push({ from, to, port });
    drawWires(); touch(to);
  });
}

// Every change ends up here: results that are no longer valid are dropped, in the page (cache)
// as well as in the background workers (pool), and the next frame computes what is needed.
// touch()   : something global changed (raster resolution, new patch) -> recompute everything
// touch(id) : node id changed -> recompute it and everything downstream (links + N modulation);
//             also takes a list of ids
function touch(id) {
  const metricsChanged = updateMetrics();
  const ids = id === undefined || metricsChanged ? null : downstream([].concat(id)); // null = everything
  if (ids) cache.drop(ids); else cache.clear();
  pool.invalidate(ids);
  dirty = true; thumbsDirty = true; scheduleSave();
}

// ids plus every node fed by them via a wire or used as N-modulation source
// id plus every node feeding it via a wire or as N-modulation source (what the node needs)
function upstream(id) {
  const out = new Set([id]), stack = [id];
  while (stack.length) {
    const x = stack.pop(), n = state.nodes.get(x);
    if (!n) continue;
    const add = y => { if (!out.has(y) && state.nodes.has(y)) { out.add(y); stack.push(y); } };
    for (const l of state.links) if (l.to === x) add(l.from);
    for (const k in n.params) { const m = n.params[k].mod; if (m && m.on) add(m.src); }
  }
  return out;
}

function downstream(ids) {
  const out = new Set(ids), stack = [...ids];
  while (stack.length) {
    const x = stack.pop();
    for (const l of state.links) if (l.from === x && !out.has(l.to)) { out.add(l.to); stack.push(l.to); }
    for (const n of state.nodes.values()) {
      if (out.has(n.id)) continue;
      for (const k in n.params) { const m = n.params[k].mod; if (m && m.on && m.src === x) { out.add(n.id); stack.push(n.id); break; } }
    }
  }
  return out;
}

// metrics come from the first loaded Font node; many nodes depend on them (cell, pivot)
function updateMetrics() {
  const srcs = [...state.nodes.values()].filter(n => n.type === 'font' && n.state.font).sort((a, b) => a.id - b.id);
  if (!srcs.length) return false;
  const f = srcs[0].state.font, m = env.metrics;
  if (m.asc === f.asc && m.desc === f.desc && m.name === f.name) return false;
  env.metrics = { asc: f.asc, desc: f.desc, name: f.name };
  return true;
}

// ---- watchdog: a node that computes unusually long is paused (passes its input through) ----
// While the preview and the node thumbnails are computed, every node's own computing time is
// summed: per drawing pass here in the page, per change in pool.js (divided by the number of
// workers). Above WATCH_LIMIT_MS the node is paused and a message appears; "Fortsetzen" in the
// settings (or on the node) runs it again. The export is not watched.
const WATCH_LIMIT_MS = 3000;
Object.assign(watch, { on: false, pass: 0, paused: [], node: watchNode });
function watchNode(n, ms) {
  if (!watch.on) return;
  if (n.state.watchPass !== watch.pass) { n.state.watchPass = watch.pass; n.state.spent = 0; }
  n.state.spent += ms;
  if (n.state.spent > WATCH_LIMIT_MS && !n.paused) { n.paused = true; watch.paused.push(n); }
}
// after a drawing pass: show what was paused and draw again without it
function reportPaused() {
  const list = watch.paused.splice(0);
  if (!list.length) return;
  for (const n of list) { updateNodeEl(n); touch(n.id); }
  if (list.some(n => n.id === state.selected)) renderInspector();
  const names = list.map(n => `„${t(NODE_TYPES[n.type].label)}“ #${n.id}`).join(', ');
  toast(t('{0} rechnet ungewöhnlich lange (über {1} s) und wurde pausiert. Einstellungen verringern, dann in den Einstellungen „Fortsetzen“ klicken.', names, WATCH_LIMIT_MS / 1000), 9000);
}
function resumeNode(n) {
  if (!n.paused) return;
  n.paused = false; n.state.spent = 0; n.state.watchPass = -1;
  updateNodeEl(n); touch(n.id); scheduleSave();
  if (state.selected === n.id) renderInspector();
}


// =================================================================== fonts
async function loadFontList() {
  try {
    const r = await fetch(FONT_API);
    const list = (await r.json()).filter(f => f.type === 'google' && f.subsets.includes('latin'));
    list.sort((a, b) => a.family.localeCompare(b.family));
    state.fontList = list;
    const dl = $('#fontlist');
    dl.innerHTML = list.map(f => `<option value="${esc(f.family)}">`).join('');
    for (const f of list) { state.fontIndex.set(f.id, f); state.fontByName.set(f.family.toLowerCase(), f); }
    if (state.selected && state.nodes.get(state.selected)?.type === 'font') renderInspector();
  } catch (e) {
    toast(t('Google-Fonts-Liste konnte nicht geladen werden (offline?)'));
  }
}

const fontFileCache = new Map();
function fetchFont(url) {
  if (!fontFileCache.has(url)) {
    fontFileCache.set(url, fetch(url).then(r => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.arrayBuffer();
    }).then(buf => opentype.parse(buf)).catch(e => { fontFileCache.delete(url); throw e; }));
  }
  return fontFileCache.get(url);
}

let fontCount = 0;
function setSourceFont(n, ot, name) {
  const s = 1000 / ot.unitsPerEm;
  n.state.font = { uid: ++fontCount, ot, s, name, cache: new Map(), rcache: new Map(), asc: ot.ascender * s, desc: ot.descender * s };
}

async function loadSourceFont(n) {
  const id = n.params.family.v;
  if (String(id).startsWith('@upload:')) {
    if (!n.state.font) { n.state.error = t('Upload nicht im Patch gespeichert – Datei neu laden'); updateNodeEl(n); }
    return;
  }
  const meta = state.fontIndex.get(id);
  const req = n.state.req = ++reqCounter;
  n.state.loading = true; n.state.error = null; updateNodeEl(n);
  try {
    let weight = +n.params.weight.v || 400;
    let style = n.params.italic.v ? 'italic' : 'normal';
    let subset = 'latin';
    if (meta) {
      if (!meta.weights.includes(weight)) weight = meta.weights.reduce((a, b) => Math.abs(b - 400) < Math.abs(a - 400) ? b : a);
      if (!meta.styles.includes(style)) style = 'normal';
      subset = meta.subsets.includes('latin') ? 'latin' : meta.defSubset;
      n.params.weight.v = weight;
    }
    const ot = await fetchFont(`${FONT_CDN}/${id}@latest/${subset}-${weight}-${style}.ttf`);
    if (req !== n.state.req) return;
    setSourceFont(n, ot, (meta ? meta.family : id) + ' ' + weight + (style === 'italic' ? 'i' : ''));
  } catch (e) {
    if (req !== n.state.req) return;
    n.state.font = null;
    n.state.error = t('Laden fehlgeschlagen: {0}', e.message || e);
  }
  n.state.loading = false;
  updateNodeEl(n); touch(n.id);
  if (state.selected === n.id) renderInspector();
}

function uploadFont(n) {
  const input = $('#fileFont');
  input.value = '';
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    try {
      const ot = opentype.parse(await file.arrayBuffer());
      const name = (ot.names.fontFamily && (ot.names.fontFamily.en || Object.values(ot.names.fontFamily)[0])) || file.name;
      n.state.req = ++reqCounter;
      setSourceFont(n, ot, name);
      n.params.family.v = '@upload:' + name;
      n.state.error = null;
    } catch (e) {
      toast(t('Font konnte nicht gelesen werden (WOFF2 wird nicht unterstützt): {0}', e.message));
    }
    updateNodeEl(n); touch(n.id); renderInspector();
  };
  input.click();
}

// =================================================================== editor
const graphEl = $('#graph'), world = $('#world'), wireLayer = $('#wireLayer');
let drag = null, mouse = { x: 0, y: 0 };

function applyView() { world.style.transform = `translate(${state.pan.x}px,${state.pan.y}px) scale(${state.zoom})`; }

// Strip layout: the settings panel sits at the bottom of the graph. If it covers the clicked
// node, the graph slides up (vertically only) just enough to show the node above the panel.
// Otherwise nothing moves – where the graph is scrolled stays the user's choice.
let focusAnim = 0;
const PANEL_GAP = 14;
function focusNodeForPanel(id) {
  const n = state.nodes.get(id);
  requestAnimationFrame(() => { // after the inspector has rendered and has its height
    if (!n || !isStrip() || panelPos || insp.offsetParent === null) return; // a moved panel stays where it is
    const gr = graphEl.getBoundingClientRect(), ir = insp.getBoundingClientRect(), nr = n.el.getBoundingClientRect();
    const covered = nr.bottom > ir.top - PANEL_GAP && nr.top < ir.bottom && nr.right > ir.left && nr.left < ir.right;
    if (!covered) return;
    const dx = 0;
    let dy = ir.top - PANEL_GAP - nr.bottom;
    if (nr.top + dy < gr.top + 8) dy = gr.top + 8 - nr.top;
    const sx = state.pan.x, sy = state.pan.y, t0 = performance.now(), me = ++focusAnim;
    const step = now => {
      if (me !== focusAnim) return;
      const k = Math.min(1, (now - t0) / 260), e = 1 - (1 - k) ** 3;
      state.pan.x = sx + dx * e; state.pan.y = sy + dy * e; applyView();
      if (k < 1) requestAnimationFrame(step); else scheduleSave();
    };
    requestAnimationFrame(step);
  });
}
function toWorld(cx, cy) {
  const r = graphEl.getBoundingClientRect();
  return { x: (cx - r.left - state.pan.x) / state.zoom, y: (cy - r.top - state.pan.y) / state.zoom };
}
function portPos(el) {
  const r = el.getBoundingClientRect();
  return toWorld(r.left + r.width / 2, r.top + r.height / 2);
}

function buildNodeEl(n) {
  const T = NODE_TYPES[n.type];
  const el = document.createElement('div');
  el.className = 'node cat-' + T.cat;
  el.dataset.id = n.id;
  el.innerHTML = `
    <div class="nhead"><span class="ntitle">${esc(t(T.label))}</span><span class="nbtns"><button class="byp" title="${esc(t('Deaktivieren / Bypass (Taste B)'))}">⏻</button><button class="blnd" title="${esc(t('Blind schalten: keine Miniatur, das Ergebnis läuft normal weiter (Taste M)'))}"><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.9" fill="currentColor"/><path class="slash" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" d="M2.5 14 13.5 2"/></svg></button><button class="flag" title="${esc(t('Als Ausgabe setzen (Vorschau + Export)'))}">◉</button><button class="del" title="${esc(t('Node löschen (Entf)'))}"><svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" d="M2.5 4h11M6.5 4V2.5h3V4M4 4l.8 9.5h6.4L12 4M6.8 6.5v4.5M9.2 6.5v4.5"/></svg></button></span></div>
    <div class="nbody">
      <div class="ins">${portsHtml(n)}</div>
      <canvas class="thumb" width="300" height="112"></canvas>
      <div class="port out"></div>
    </div>
    <div class="nstatus"></div>`;
  n.el = el;
  world.appendChild(el);
  positionNode(n);
  updateNodeEl(n);

  el.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const t = e.target;
    const onButton = !!t.closest('button'), onPort = t.classList.contains('port');
    // Shift+click on a node adds it to / removes it from the selection
    if (e.shiftKey && !onButton && !onPort) { toggleSelected(n.id); return; }
    // clicking a node that is part of a multi-selection keeps the selection (drag moves all)
    const inMulti = selSet.size > 1 && selSet.has(n.id);
    // grabbing a port (to pull a wire) leaves the selection as it is, so the settings panel
    // does not pop up over the target
    if (!inMulti && !onPort) select(n.id);
    if (t.classList.contains('flag')) { action(() => (state.display === n.id ? displayBack() : setDisplay(n.id))); return; }
    if (t.classList.contains('byp')) { toggleBypass(n); return; }
    if (t.classList.contains('blnd')) { toggleBlind([n]); return; }
    if (t.classList.contains('del')) { deleteNode(n.id); return; }
    if (t.classList.contains('out')) { beginAction(); drag = { kind: 'wire', from: n.id }; return; }
    if (t.classList.contains('in')) {
      const port = +t.dataset.port;
      const l = state.links.find(l => l.to === n.id && l.port === port);
      if (l) {
        beginAction(); // pulling a wire off + dropping it elsewhere = one undo step
        state.links = state.links.filter(x => x !== l);
        drag = { kind: 'wire', from: l.from, origTo: n.id, origPort: port };
        drawWires(); touch(n.id);
      }
      return;
    }
    const w = toWorld(e.clientX, e.clientY), ids = inMulti ? [...selSet] : [n.id];
    beginAction();
    drag = { kind: 'node', w0: w, moved: false, collapse: inMulti ? n.id : null,
      start: ids.map(id => { const m = state.nodes.get(id); return [m, m.x, m.y]; }) };
  });
}

function toggleBypass(n) {
  action(() => { n.bypass = !n.bypass; updateNodeEl(n); touch(n.id); });
}

// Blind: the node computes and draws no thumbnail. Its result is unchanged, so nothing is
// recomputed; nodes after it, the preview and the export still get it when they need it.
function toggleBlind(nodes) {
  action(() => { for (const n of nodes) { n.blind = !n.blind; updateNodeEl(n); } });
  thumbsDirty = true; scheduleSave();
}

function positionNode(n) { n.el.style.left = n.x + 'px'; n.el.style.top = n.y + 'px'; }

function updateNodeEl(n) {
  if (!n.el) return;
  const st = n.el.querySelector('.nstatus');
  st.classList.toggle('err', !!n.state.error);
  let txt = '';
  if (n.type === 'font') txt = n.state.loading ? t('lädt …') : n.state.error || (n.state.font ? n.state.font.name : '');
  else {
    const T = NODE_TYPES[n.type];
    const main = T.params.find(p => p.type === 'float' || p.type === 'select');
    const file = T.params.find(p => p.type === 'file');
    if (file) {
      const a = state.assets.get(n.params[file.id].v);
      txt = a ? a.name : t('keine Datei');
    } else if (main) {
      const v = n.params[main.id].v;
      txt = t(main.label) + ': ' + (typeof v === 'number' ? +v.toFixed(2) : t(v));
    }
    if (T.params.some(p => n.params[p.id].mod && n.params[p.id].mod.on)) txt += '  mod';
  }
  st.textContent = txt;
  if (n.bypass) st.textContent = t('deaktiviert (Bypass)');
  else if (n.paused) { st.textContent = t('pausiert – rechnet zu lange'); st.classList.add('err'); }
  n.el.classList.toggle('bypass', !!n.bypass);
  n.el.classList.toggle('paused', !!n.paused);
  n.el.classList.toggle('blind', !!n.blind);
  n.el.classList.toggle('display', state.display === n.id);
  n.el.classList.toggle('selected', selSet.has(n.id));
}

// Selection: selSet holds all selected nodes. state.selected is the one node whose parameters the
// inspector shows – only set when exactly one node is selected.
const selSet = new Set();
function setSelection(ids) {
  const old = new Set(selSet);
  selSet.clear();
  for (const id of ids) if (state.nodes.has(id)) selSet.add(id);
  const single = selSet.size === 1 ? [...selSet][0] : null;
  const same = old.size === selSet.size && [...old].every(id => selSet.has(id));
  state.selected = single;
  for (const id of new Set([...old, ...selSet])) { const n = state.nodes.get(id); if (n) updateNodeEl(n); }
  if (!same) renderInspector();
}
function select(id) { setSelection(id == null ? [] : [id]); }
function toggleSelected(id) {
  const ids = new Set(selSet);
  if (ids.has(id)) ids.delete(id); else ids.add(id);
  setSelection(ids);
}

// Previously active output nodes (most recent last). Clicking ◉ on the active output node
// switches back to the last one that still exists.
const displayHist = [];
function setDisplay(id) {
  if (state.display != null && state.display !== id) {
    const i = displayHist.indexOf(state.display);
    if (i >= 0) displayHist.splice(i, 1);
    displayHist.push(state.display);
    if (displayHist.length > 50) displayHist.shift();
  }
  const prev = state.nodes.get(state.display);
  state.display = id;
  if (prev) updateNodeEl(prev);
  const n = state.nodes.get(id);
  if (n) updateNodeEl(n);
  dirty = true; thumbsDirty = true; scheduleSave();
}

function displayBack() {
  while (displayHist.length) {
    const id = displayHist.pop();
    if (id !== state.display && state.nodes.has(id)) {
      setDisplay(id);
      displayHist.pop(); // setDisplay remembered the node we just left – going back must not ping-pong
      return;
    }
  }
}

function wirePath(a, b) {
  const dx = Math.max(40, Math.abs(b.x - a.x) * 0.5);
  return `M${a.x},${a.y} C${a.x + dx},${a.y} ${b.x - dx},${b.y} ${b.x},${b.y}`;
}

function drawWires(temp) {
  for (const n of state.nodes.values()) if (NODE_TYPES[n.type].varInputs) refreshPorts(n);
  let html = '';
  state.links.forEach((l, i) => {
    const a = state.nodes.get(l.from), b = state.nodes.get(l.to);
    if (!a || !b) return;
    const pa = portPos(a.el.querySelector('.port.out'));
    const pe = b.el.querySelector(`.port.in[data-port="${l.port}"]`);
    if (!pe) return;
    const pb = portPos(pe);
    const d = wirePath(pa, pb);
    html += `<g class="link"><path class="hit" data-link="${i}" d="${d}"/><path class="wire" d="${d}"/></g>`;
  });
  // dashed modulation wires: noise node -> modulated node (header)
  const modPairs = new Set();
  for (const n of state.nodes.values()) for (const k in n.params) {
    const m = n.params[k].mod;
    if (m && m.on && state.nodes.has(m.src)) modPairs.add(m.src + '>' + n.id);
  }
  for (const pr of modPairs) {
    const [s, t] = pr.split('>').map(Number);
    const a = state.nodes.get(s), b = state.nodes.get(t);
    const pa = portPos(a.el.querySelector('.port.out'));
    const pb = toWorld(b.el.getBoundingClientRect().left + 4, b.el.getBoundingClientRect().top + 10);
    html += `<path class="wire mod" d="${wirePath(pa, pb)}"/>`;
  }
  if (temp) html += `<path class="wire temp" d="${wirePath(temp.a, temp.b)}"/>`;
  wireLayer.innerHTML = html;
}

wireLayer.addEventListener('pointerdown', e => {
  const i = e.target.dataset.link;
  if (i === undefined) return;
  e.stopPropagation();
  if (e.button !== 0) return; // right button: handled by contextmenu (insert node)
  action(() => { const to = state.links[+i].to; state.links.splice(+i, 1); drawWires(); touch(to); });
});

// right-click on a wire: add-menu, the new node is inserted into that connection
wireLayer.addEventListener('contextmenu', e => {
  const i = e.target.dataset.link;
  if (i === undefined) return;
  e.preventDefault(); e.stopPropagation();
  const link = state.links[+i], w = toWorld(e.clientX, e.clientY);
  showMenu(e.clientX, e.clientY, { x: w.x - 84, y: w.y - 30 }, false, link);
});

const selBox = document.createElement('div');
selBox.id = 'selbox';
graphEl.appendChild(selBox);

graphEl.addEventListener('pointerdown', e => {
  hideMenu();
  if (e.button === 0 && e.shiftKey) { // Shift + drag on the background: rubber-band selection
    drag = { kind: 'box', sx: e.clientX, sy: e.clientY, base: new Set(selSet) };
    return;
  }
  if (e.button === 1 || e.button === 0) {
    focusAnim++; drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, px: state.pan.x, py: state.pan.y };
    graphEl.classList.add('panning');
  }
});

window.addEventListener('pointermove', e => {
  mouse = { x: e.clientX, y: e.clientY };
  if (!drag) return;
  if (drag.kind === 'pan') {
    state.pan.x = drag.px + e.clientX - drag.sx;
    state.pan.y = drag.py + e.clientY - drag.sy;
    applyView();
  } else if (drag.kind === 'node') {
    const w = toWorld(e.clientX, e.clientY), dx = w.x - drag.w0.x, dy = w.y - drag.w0.y;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 2 / state.zoom) return;
    drag.moved = true;
    for (const [m, x, y] of drag.start) { m.x = Math.round(x + dx); m.y = Math.round(y + dy); positionNode(m); }
    drawWires();
  } else if (drag.kind === 'box') {
    const r = graphEl.getBoundingClientRect();
    const x0 = Math.min(drag.sx, e.clientX), y0 = Math.min(drag.sy, e.clientY);
    const x1 = Math.max(drag.sx, e.clientX), y1 = Math.max(drag.sy, e.clientY);
    Object.assign(selBox.style, { display: 'block', left: x0 - r.left + 'px', top: y0 - r.top + 'px', width: x1 - x0 + 'px', height: y1 - y0 + 'px' });
    const a = toWorld(x0, y0), b = toWorld(x1, y1), hits = [];
    for (const m of state.nodes.values()) {
      const w = m.el.offsetWidth, h = m.el.offsetHeight;
      if (m.x < b.x && m.x + w > a.x && m.y < b.y && m.y + h > a.y) hits.push(m.id);
    }
    setSelection([...drag.base, ...hits]);
  } else if (drag.kind === 'wire') {
    const a = state.nodes.get(drag.from);
    drawWires({ a: portPos(a.el.querySelector('.port.out')), b: toWorld(e.clientX, e.clientY) });
  }
});

window.addEventListener('pointerup', e => {
  if (!drag) return;
  if (drag.kind === 'wire') {
    const t = document.elementFromPoint(e.clientX, e.clientY);
    const port = t && t.closest('.port.in');
    if (port) {
      const to = +port.closest('.node').dataset.id, p = +port.dataset.port;
      // wire pulled off an input and dropped on another occupied input of the same node:
      // the two connections swap places
      const other = drag.origTo === to && drag.origPort !== p && state.links.find(l => l.to === to && l.port === p);
      if (other) other.port = drag.origPort;
      connect(drag.from, to, p);
    }
    drawWires();
  }
  if (drag.kind === 'pan') {
    scheduleSave();
    // a plain click on the background ends a multi-selection
    // (strip layout: also a single selection, which closes the settings panel)
    if (Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) < 3 && (selSet.size > 1 || (isStrip() && selSet.size))) select(null);
  }
  if (drag.kind === 'box') selBox.style.display = 'none';
  if (drag.kind === 'node' && !drag.moved && drag.collapse != null) select(drag.collapse); // click without moving
  if (drag.kind === 'node' && !drag.moved && isStrip() && selSet.size === 1) focusNodeForPanel(state.selected);
  const ended = drag.kind === 'node' || drag.kind === 'wire';
  graphEl.classList.remove('panning');
  drag = null;
  if (ended) endAction();
});

// a wire drag that ends without a pointerup (pointer cancelled, window loses focus) is dropped
// nowhere, so the preview computes again
const cancelWireDrag = () => {
  if (!drag || drag.kind !== 'wire') return;
  drag = null; drawWires(); endAction();
};
window.addEventListener('pointercancel', cancelWireDrag);
window.addEventListener('blur', cancelWireDrag);

graphEl.addEventListener('wheel', e => {
  e.preventDefault();
  const before = toWorld(e.clientX, e.clientY);
  state.zoom = G.clamp(state.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), 0.15, 2);
  const r = graphEl.getBoundingClientRect();
  state.pan.x = e.clientX - r.left - before.x * state.zoom;
  state.pan.y = e.clientY - r.top - before.y * state.zoom;
  applyView();
}, { passive: false });

graphEl.addEventListener('contextmenu', e => { e.preventDefault(); showMenu(e.clientX, e.clientY, toWorld(e.clientX, e.clientY), false); });


// =================================================================== copy / paste / duplicate
// Ctrl+C copies the selected nodes with their parameters and the connections between them,
// Ctrl+V pastes them at the mouse position, Ctrl+D duplicates them in place (slightly offset).
// The clipboard lives in localStorage, so it also works across reloads and browser tabs.
const CLIP_KEY = STORE_KEY + '-clip';
function nodeData(n) {
  return { id: n.id, type: n.type, x: n.x, y: n.y, bypass: !!n.bypass, ...(n.blind ? { blind: true } : {}),
    params: Object.fromEntries(Object.entries(n.params).map(([k, p]) => [k, { v: p.v, mod: p.mod ? { ...p.mod } : null, link: !!p.link }])) };
}
function copyNodes(ids) {
  const set = new Set(ids);
  const clip = {
    nodes: [...set].map(id => nodeData(state.nodes.get(id))),
    links: state.links.filter(l => set.has(l.from) && set.has(l.to)).map(l => ({ ...l })),
    inLinks: state.links.filter(l => !set.has(l.from) && set.has(l.to)).map(l => ({ ...l })),
    assets: Object.fromEntries([...set].flatMap(id => { const n = state.nodes.get(id);
      return NODE_TYPES[n.type].params.filter(p => p.type === 'file' && state.assets.has(n.params[p.id].v)).map(p => [n.params[p.id].v, state.assets.get(n.params[p.id].v)]); })),
  };
  return clip;
}
// insert a clipboard; at = world position for the top-left of the group (or null = offset copy);
// keepInputs: also reconnect inputs that came from nodes outside the copied group
function pasteNodes(clip, at, keepInputs) {
  if (!clip || !clip.nodes || !clip.nodes.length) return;
  const keep = new Map();
  for (const n of state.nodes.values()) if (n.type === 'font' && n.state.font) keep.set(fontKey(n), n.state.font);
  for (const [k, a] of Object.entries(clip.assets || {})) if (!state.assets.has(k)) state.assets.set(k, a);
  const x0 = Math.min(...clip.nodes.map(n => n.x)), y0 = Math.min(...clip.nodes.map(n => n.y));
  const dx = at ? Math.round(at.x - x0) : 40, dy = at ? Math.round(at.y - y0) : 40;
  const map = new Map();
  action(() => {
    for (const nd of clip.nodes) {
      if (!NODE_TYPES[nd.type]) continue;
      const n = createNode(nd.type, nd.x + dx, nd.y + dy, nd.params, undefined, keep);
      if (!n) continue;
      if (nd.bypass) n.bypass = true;
      if (nd.blind) n.blind = true;
      map.set(nd.id, n.id);
    }
    // modulation sources: copied ones point to their copies, others stay (if they still exist)
    for (const id of map.values()) {
      const n = state.nodes.get(id);
      for (const k in n.params) {
        const m = n.params[k].mod;
        if (!m) continue;
        if (map.has(m.src)) m.src = map.get(m.src);
        else if (!state.nodes.has(m.src)) n.params[k].mod = null;
      }
      updateNodeEl(n);
    }
    for (const l of clip.links) if (map.has(l.from) && map.has(l.to)) state.links.push({ from: map.get(l.from), to: map.get(l.to), port: l.port });
    if (keepInputs) for (const l of clip.inLinks || []) if (state.nodes.has(l.from) && map.has(l.to)) state.links.push({ from: l.from, to: map.get(l.to), port: l.port });
    setSelection([...map.values()]);
    drawWires(); touch([...map.values()]);
  });
  return map.size;
}
function copySelection() {
  if (!selSet.size) return false;
  const clip = copyNodes([...selSet]);
  try { localStorage.setItem(CLIP_KEY, JSON.stringify(clip)); } catch (e) { /* too big: keep in memory only */ }
  window.__fmClip = clip;
  toast(t('{0} Node(s) kopiert', clip.nodes.length));
  return true;
}
function pasteClipboard() {
  let clip = window.__fmClip;
  try { clip = JSON.parse(localStorage.getItem(CLIP_KEY)) || clip; } catch (e) { /* ignore */ }
  if (!clip) return;
  const r = graphEl.getBoundingClientRect();
  const over = mouse.x >= r.left && mouse.x <= r.right && mouse.y >= r.top && mouse.y <= r.bottom;
  pasteNodes(clip, over ? toWorld(mouse.x, mouse.y) : null, false);
}
function duplicateSelection() {
  if (!selSet.size) return;
  pasteNodes(copyNodes([...selSet]), null, true);
}

window.addEventListener('keydown', e => {
  if (e.key === 'F1') { e.preventDefault(); helpOpen() ? closeHelp() : openHelp(); return; }
  if (helpOpen()) { if (e.key === 'Escape') closeHelp(); return; } // the help window takes the keys while open
  const tag = document.activeElement && document.activeElement.tagName;
  if (tag === 'TEXTAREA' || (tag === 'INPUT' && document.activeElement.type !== 'range' && document.activeElement.type !== 'checkbox')) return; // text fields keep their own undo
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
  if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); return; }
  if (tag === 'INPUT' || tag === 'SELECT') return;
  if ((e.key === 'Delete' || e.key === 'Backspace') && selSet.size) { deleteNodes([...selSet]); e.preventDefault(); }
  if ((e.key === 'b' || e.key === 'B') && !mod && selSet.size) {
    action(() => { for (const id of selSet) { const n = state.nodes.get(id); n.bypass = !n.bypass; updateNodeEl(n); touch(id); } });
  }
  if (k === 'm' && !mod && selSet.size) toggleBlind([...selSet].map(id => state.nodes.get(id)));
  if (mod && k === 'a') { e.preventDefault(); setSelection([...state.nodes.keys()]); return; }
  if (mod && k === 'c' && !e.shiftKey) { if (copySelection()) e.preventDefault(); return; }
  if (mod && k === 'v' && !e.shiftKey) { e.preventDefault(); pasteClipboard(); return; }
  if (mod && k === 'd') { e.preventDefault(); duplicateSelection(); return; }
  if (e.key === 'Tab') { e.preventDefault(); showMenu(mouse.x, mouse.y, toWorld(mouse.x, mouse.y), true); }
  if (e.key === 'Escape') { if (!menu.classList.contains('hidden')) hideMenu(); else if (isStrip() && selSet.size) select(null); }
  if (e.key === '?') { openHelp(); return; }
  if ((e.key === 'h' || e.key === 'H') && !mod) fitView();
});

// zoom + pan so that all nodes fit into the graph area
function fitView() {
  const ns = [...state.nodes.values()];
  if (!ns.length) return;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of ns) {
    x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y);
    x1 = Math.max(x1, n.x + n.el.offsetWidth); y1 = Math.max(y1, n.y + n.el.offsetHeight);
  }
  const r = graphEl.getBoundingClientRect(), pad = 40, padBottom = 50; // keep clear of the hint line
  const zw = (r.width - pad * 2) / Math.max(1, x1 - x0), zh = (r.height - pad - padBottom) / Math.max(1, y1 - y0);
  state.zoom = G.clamp(Math.min(zw, zh), 0.15, 1.5);
  state.pan.x = (r.width - (x1 - x0) * state.zoom) / 2 - x0 * state.zoom;
  state.pan.y = pad + (r.height - pad - padBottom - (y1 - y0) * state.zoom) / 2 - y0 * state.zoom;
  applyView(); drawWires(); scheduleSave();
}
$('#btnFit').addEventListener('pointerdown', e => e.stopPropagation()); // no canvas pan
$('#btnFit').onclick = fitView;

// ---------- add menu
const menu = $('#menu');
function showMenu(cx, cy, wpos, autowire, link) {
  let html = '';
  // one block per category; the blocks flow into several columns (CSS columns on .menu)
  for (const cat of CATEGORIES) {
    html += `<div class="mgroup"><div class="cat">${esc(t(cat))}</div>`;
    for (const [k, T] of Object.entries(NODE_TYPES)) if (T.cat === cat)
      html += `<div class="item" data-type="${k}" title="${esc(t(T.desc || ''))}"><span class="dot" style="background:var(--c-${cat.toLowerCase()})"></span>${esc(t(T.label))}</div>`;
    html += '</div>';
  }
  menu.innerHTML = html;
  menu.classList.remove('hidden');
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.min(cx, innerWidth - r.width - 8) + 'px';
  menu.style.top = Math.min(cy, innerHeight - r.height - 8) + 'px';
  menu.onclick = ev => {
    const it = ev.target.closest('.item');
    if (!it) return;
    hideMenu();
    addNodeSmart(it.dataset.type, wpos, autowire, link);
  };
}
function hideMenu() { menu.classList.add('hidden'); }

function addNodeSmart(type, wpos, autowire, link) {
  return action(() => addNodeInner(type, wpos, autowire, link));
}

function addNodeInner(type, wpos, autowire, link) {
  const sel = state.nodes.get(state.selected);
  let pos = wpos;
  if (!pos && sel) pos = { x: sel.x + 210, y: sel.y };
  if (!pos) pos = toWorld(graphEl.getBoundingClientRect().left + 100, graphEl.getBoundingClientRect().top + 100);
  const n = createNode(type, Math.round(pos.x), Math.round(pos.y));
  if (link && state.links.includes(link)) {
    // take over the connection: source -> new node (first input) -> original target input
    state.links = state.links.filter(l => l !== link);
    if (hasInputs(NODE_TYPES[type])) state.links.push({ from: link.from, to: n.id, port: 0 });
    state.links.push({ from: n.id, to: link.to, port: link.port });
  } else if (autowire && sel && hasInputs(NODE_TYPES[type])) {
    // insert after the selected node: take over its outgoing links
    const outs = state.links.filter(l => l.from === sel.id);
    outs.forEach(l => { l.from = n.id; });
    connect(sel.id, n.id, 0);
    if (state.display === sel.id) setDisplay(n.id);
  }
  select(n.id);
  drawWires(); touch(n.id);
}

// =================================================================== inspector
const insp = $('#inspector');

// ---------- movable settings panel
// Dragging the panel by its head (strip layout) detaches it: it then stays open where it was put
// and only changes its content with the selected node. The ✕ in its head puts it back to the
// default (docked at the bottom, open only while a node is selected). Position is kept per browser.
const PANEL_KEY = 'typomash-panel';
let panelPos = null;
try { panelPos = JSON.parse(localStorage.getItem(PANEL_KEY)); } catch (e) { panelPos = null; }
const closeBtn = () => (panelPos ? `<button data-a="unpin" class="iclose" title="${esc(t('Schließen – zurück an den Standardplatz'))}">✕</button>` : '');
function clampPanel() {
  if (!panelPos || !insp.offsetParent) return;
  const W = insp.offsetParent.clientWidth, H = insp.offsetParent.clientHeight;
  panelPos.w = Math.max(FLOAT_MIN_W, Math.min(panelPos.w, W - 16));
  panelPos.x = Math.max(0, Math.min(panelPos.x, W - panelPos.w));
  panelPos.y = Math.max(0, Math.min(panelPos.y, H - 48));
}
function applyPanelPos() {
  insp.classList.toggle('floating', !!panelPos);
  if (panelPos) {
    clampPanel();
    insp.style.left = panelPos.x + 'px'; insp.style.top = panelPos.y + 'px'; insp.style.width = panelPos.w + 'px';
  } else insp.style.left = insp.style.top = insp.style.width = '';
}
function savePanelPos() { try { if (panelPos) localStorage.setItem(PANEL_KEY, JSON.stringify(panelPos)); else localStorage.removeItem(PANEL_KEY); } catch (e) { /* ignore */ } }
const FLOAT_W = 440, FLOAT_MIN_W = 220, EDGE = 7;   // floating panel: start width, min width, resize edge
(() => {
  let mv = null;
  // which edge of a floating panel the pointer is on (for resizing the width): 'l', 'r' or ''
  const edgeAt = e => {
    if (!panelPos) return '';
    const r = insp.getBoundingClientRect();
    return e.clientX - r.left < EDGE ? 'l' : r.right - e.clientX < EDGE ? 'r' : '';
  };
  insp.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !isStrip()) return;
    const r = insp.getBoundingClientRect(), pr = insp.offsetParent.getBoundingClientRect();
    const edge = edgeAt(e);
    // drag by the head or by the grip strip along the top edge; resize at the left/right edge
    const grip = e.target === insp && e.clientY - r.top < 16;
    if (!edge && !grip && (!e.target.closest('.ihead') || e.target.closest('button, input, select, textarea'))) return;
    mv = { sx: e.clientX, sy: e.clientY, x0: r.left - pr.left, y0: r.top - pr.top, w: r.width, id: e.pointerId, moved: false, edge,
      grabX: e.clientX - r.left };
    insp.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  insp.addEventListener('pointermove', e => {
    if (!mv) {
      insp.classList.toggle('edge', !!edgeAt(e));
      insp.classList.toggle('gripping', e.target === insp && e.clientY - insp.getBoundingClientRect().top < 16);
      return;
    }
    if (e.pointerId !== mv.id) return;
    const dx = e.clientX - mv.sx, dy = e.clientY - mv.sy;
    if (!mv.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    if (!mv.moved) {
      mv.moved = true; insp.classList.add('moving');
      if (!panelPos) {
        // detach: the floating panel is one column and narrower; keep the grab point under the pointer
        const g = Math.min(mv.grabX, FLOAT_W - 60);
        mv.x0 = mv.x0 + mv.grabX - g; mv.w = FLOAT_W;
        panelPos = { x: mv.x0, y: mv.y0, w: FLOAT_W };
        renderInspector();
      }
    }
    if (mv.edge === 'r') panelPos.w = Math.max(FLOAT_MIN_W, mv.w + dx);
    else if (mv.edge === 'l') { const w = Math.max(FLOAT_MIN_W, mv.w - dx); panelPos.x = mv.x0 + mv.w - w; panelPos.w = w; }
    else { panelPos.x = mv.x0 + dx; panelPos.y = mv.y0 + dy; }
    applyPanelPos();
  });
  const end = e => {
    if (!mv || e.pointerId !== mv.id) return;
    if (mv.moved) savePanelPos();
    mv = null; insp.classList.remove('moving');
  };
  insp.addEventListener('pointerup', end);
  insp.addEventListener('pointercancel', end);
  insp.addEventListener('lostpointercapture', end);
  insp.addEventListener('pointerleave', () => { if (!mv) insp.classList.remove('edge', 'gripping'); });
  insp.addEventListener('click', e => {
    if (!e.target.closest('[data-a="unpin"]')) return;
    panelPos = null; savePanelPos(); applyPanelPos(); renderInspector();
  });
  window.addEventListener('resize', () => { if (panelPos) applyPanelPos(); });
  applyPanelPos();
})();

function renderInspector() {
  const n = state.nodes.get(state.selected);
  // a moved (floating) panel stays open without a node: it gets a head to drag and close it
  const emptyHead = () => (panelPos ? `<div class="ihead"><div class="title">${esc(t('Einstellungen'))}</div>${closeBtn()}</div>` : '');
  if (!n && selSet.size > 1) { insp.innerHTML = emptyHead() + `<div class="empty">${esc(t('{0} Nodes ausgewählt – ziehen verschiebt alle, Entf löscht alle. Parameter erscheinen, wenn eine einzelne Node ausgewählt ist.', selSet.size))}</div>`; return; }
  if (!n) { insp.innerHTML = emptyHead() + `<div class="empty">${esc(t('Node auswählen, um Parameter zu bearbeiten.'))}</div>`; return; }
  const T = NODE_TYPES[n.type];
  insp.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'ihead';
  head.innerHTML = `<div class="title">${esc(t(T.label))} <small>#${n.id}</small></div>
    ${n.type !== 'font' ? `<button data-a="mosh" title="${esc(t('Parameter zufällig setzen'))}">🎲 Mash</button>` : ''}
    <button data-a="reset">Reset</button><button data-a="del">${esc(t('Löschen'))}</button>${closeBtn()}`;
  head.onclick = e => {
    const a = e.target.dataset.a;
    if (a === 'mosh') { action(() => moshNode(n)); renderInspector(); }
    if (a === 'reset') action(() => { for (const p of T.params) if (p.type !== 'font' && p.type !== 'file') { n.params[p.id].v = p.def; n.params[p.id].mod = null; } if (n.type === 'font') loadSourceFont(n); updateNodeEl(n); touch(n.id); renderInspector(); });
    if (a === 'del') deleteNode(n.id);
  };
  insp.appendChild(head);
  if (n.paused) {
    const b = document.createElement('div');
    b.className = 'ipaused';
    b.innerHTML = `<span>${esc(t('Diese Node ist pausiert, weil sie ungewöhnlich lange gerechnet hat. Sie gibt ihren ersten Eingang unverändert weiter. Verringere am besten die aufwendigen Einstellungen und klicke dann auf „Fortsetzen“.'))}</span><button>${esc(t('▶ Fortsetzen'))}</button>`;
    b.querySelector('button').onclick = () => resumeNode(n);
    insp.appendChild(b);
  }
  if (T.desc) { const d = document.createElement('div'); d.className = 'idesc'; d.textContent = t(T.desc); insp.appendChild(d); }
  const pairs = xyPairs(T);
  for (const spec of T.params) insp.appendChild(paramRow(n, spec, pairs.get(spec.id)));
}

// "… X" directly followed by "… Y" (both numbers) form a pair that can be linked with the chain
// button on the X row. The flag lives on the X parameter (p.link) and is saved with the patch.
function xyPairs(T) {
  const m = new Map(), ps = T.params;
  for (let i = 0; i + 1 < ps.length; i++) {
    const a = ps[i], b = ps[i + 1];
    const num = s => s.type === 'float' || s.type === 'int';
    if (num(a) && num(b) && / X$/.test(a.label) && b.label === a.label.replace(/X$/, 'Y')) {
      m.set(a.id, { x: a, y: b, isX: true });
      m.set(b.id, { x: a, y: b, isX: false });
    }
  }
  return m;
}
const LINK_SVG = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" d="M6.5 9.5l3-3M7 4.5l1-1a2.5 2.5 0 0 1 3.5 3.5l-1 1M9 11.5l-1 1A2.5 2.5 0 0 1 4.5 9l1-1"/></svg>';

function paramRow(n, spec, pair) {
  const p = n.params[spec.id];
  const wrap = document.createElement('div');
  const row = document.createElement('div');
  row.className = 'prow';
  row.dataset.pid = spec.id;
  wrap.appendChild(row);
  const changed = () => { updateNodeEl(n); touch(n.id); };

  if (spec.type === 'float' || spec.type === 'int') {
    row.innerHTML = `<label title="${esc(t(spec.label))}">${esc(t(spec.label))}</label>
      <input type="range" min="${spec.min}" max="${spec.max}" step="${spec.step}" value="${p.v}">
      <input type="number" class="num" min="${spec.min}" max="${spec.max}" step="${spec.step}" value="${p.v}">
      ${spec.seed ? `<button class="dice" title="${esc(t('Neuer Zufallswert'))}">🎲</button>`
        : pair && pair.isX ? `<button class="link ${p.link ? 'on' : ''}" title="${esc(t('X und Y verknüpfen: beide ändern sich gemeinsam'))}">${LINK_SVG}</button>`
        : pair && n.params[pair.x.id].link ? '<span class="linkmark" aria-hidden="true"></span>' : '<span></span>'}
      ${NODE_TYPES[n.type].noMod ? '' : `<button class="mod ${p.mod && p.mod.on ? 'on' : ''}" title="${esc(t('Pro Glyph mit einer Quelle (Noise, Gradient, Font) modulieren'))}">mod</button>`}`;
    const [range, num] = row.querySelectorAll('input');
    const set = v => {
      v = spec.type === 'int' ? Math.round(+v) : +v; if (!Number.isFinite(v)) return;
      const delta = v - p.v;
      p.v = v; range.value = v; num.value = v;
      // linked pair: the partner moves by the same amount (keeps any offset between the two)
      if (pair && n.params[pair.x.id].link && delta) {
        const os = pair.isX ? pair.y : pair.x, op = n.params[os.id];
        let w = G.clamp(op.v + delta, os.min, os.max);
        if (os.type === 'int') w = Math.round(w); else w = +w.toFixed(4);
        op.v = w;
        const orow = insp.querySelector(`.prow[data-pid="${os.id}"]`);
        if (orow) orow.querySelectorAll('input').forEach(el => { el.value = w; });
      }
      changed();
    };
    range.oninput = () => set(range.value);
    num.onchange = () => set(num.value);
    const linkBtn = row.querySelector('button.link');
    if (linkBtn) linkBtn.onclick = () => { action(() => { p.link = !p.link; }); renderInspector(); };
    const dice = row.querySelector('button.dice');
    if (dice) dice.onclick = () => set(Math.floor(Math.random() * 10000));
    const noiseNodes = [...state.nodes.values()].filter(x => NODE_TYPES[x.type].sample);
    const modBtn = row.querySelector('button.mod');
    if (modBtn) modBtn.onclick = () => {
      if (!(p.mod && p.mod.on) && !noiseNodes.length) { toast(t('Erst eine Quelle anlegen: Noise, Gradient oder Font (Rechtsklick → Source)')); return; }
      if (p.mod) p.mod.on = !p.mod.on;
      else p.mod = { on: true, src: noiseNodes[0].id, depth: 0.5 };
      if (p.mod.on && !state.nodes.has(p.mod.src)) p.mod.src = noiseNodes[0].id;
      changed(); drawWires(); renderInspector();
    };
    if (p.mod && p.mod.on) {
      const mr = document.createElement('div');
      mr.className = 'modrow';
      mr.innerHTML = `<span>↳ Mod</span><span>${esc(t('Quelle'))}</span>
        <select>${noiseNodes.map(x => `<option value="${x.id}" ${x.id === p.mod.src ? 'selected' : ''}>${esc(t(NODE_TYPES[x.type].label))} #${x.id}</option>`).join('')}</select>
        <span>${esc(t('Tiefe'))}</span><input type="range" min="-1" max="1" step="0.01" value="${p.mod.depth}" title="${esc(t('negativ = invertiert'))}">`;
      mr.querySelector('select').onchange = e => { p.mod.src = +e.target.value; changed(); drawWires(); };
      mr.querySelector('input').oninput = e => { p.mod.depth = +e.target.value; changed(); };
      wrap.appendChild(mr);
    }
  } else if (spec.type === 'select') {
    row.innerHTML = `<label>${esc(t(spec.label))}</label><div class="wide"><select>${spec.options.map(o => `<option value="${esc(o)}" ${o === p.v ? 'selected' : ''}>${esc(t(o))}</option>`).join('')}</select></div>`;
    row.querySelector('select').onchange = e => { p.v = e.target.value; changed(); };
  } else if (spec.type === 'bool') {
    row.innerHTML = `<label>${esc(t(spec.label))}</label><div class="wide"><input type="checkbox" ${p.v ? 'checked' : ''}></div>`;
    row.querySelector('input').onchange = e => {
      p.v = e.target.checked;
      if (n.type === 'font') loadSourceFont(n); else changed();
    };
  } else if (spec.type === 'file') {
    const a = state.assets.get(p.v);
    row.innerHTML = `<label>${esc(t(spec.label))}</label>
      <div class="wide"><button>${esc(t('⬆ Datei laden …'))}</button><span class="fname">${esc(a ? a.name : t('keine Datei'))}</span></div>`;
    row.querySelector('button').onclick = () => {
      const input = document.createElement('input');
      input.type = 'file'; input.accept = spec.accept || '';
      input.onchange = async () => {
        const f = input.files[0]; if (!f) return;
        try { const key = await uploadAsset(f); action(() => { p.v = key; changed(); }); renderInspector(); }
        catch (e) { toast(t('Bild konnte nicht gelesen werden') + ': ' + e.message); }
      };
      input.click();
    };
  } else if (spec.type === 'font') {
    const id = String(p.v);
    const meta = state.fontIndex.get(id);
    const shown = id.startsWith('@upload:') ? t('{0} (Datei)', id.slice(8)) : meta ? meta.family : id;
    row.innerHTML = `<label>${esc(t(spec.label))}</label>
      <div class="wide"><input class="text" value="${esc(shown)}" placeholder="${esc(t('Google Font suchen …'))}" autocomplete="off"></div>
      <button title="${esc(t('Zufällige Google Font'))}">🎲</button>`;
    const extra = document.createElement('div');
    extra.className = 'prow';
    extra.innerHTML = `<label></label><div class="wide"><button>${esc(t('⬆ Eigene Font-Datei laden'))}</button><span style="color:var(--dim);align-self:center">${state.fontList.length ? state.fontList.length + ' Google Fonts' : esc(t('Liste lädt …'))}</span></div>`;
    wrap.appendChild(extra);
    const input = row.querySelector('input');
    const pick = f => { p.v = f.id; loadSourceFont(n); renderInspector(); };
    attachFontPicker(input, pick);
    row.querySelector('button').onclick = () => {
      if (!state.fontList.length) return;
      pick(state.fontList[Math.floor(Math.random() * state.fontList.length)]);
    };
    extra.querySelector('button').onclick = () => uploadFont(n);
  } else if (spec.type === 'weight') {
    const meta = state.fontIndex.get(String(n.params.family.v));
    const weights = meta ? meta.weights : [100, 200, 300, 400, 500, 600, 700, 800, 900];
    row.innerHTML = `<label>${esc(t(spec.label))}</label><div class="wide"><select>${weights.map(w => `<option ${w === +p.v ? 'selected' : ''}>${w}</option>`).join('')}</select></div>`;
    row.querySelector('select').onchange = e => { p.v = +e.target.value; loadSourceFont(n); };
  }
  return wrap;
}

// Searchable font list (replaces <datalist>, which filters by the current value and
// shows nothing when the field already holds a font name, or isn't shown at all in some browsers)
const fontPop = document.createElement('div');
fontPop.className = 'fontpick hidden';
document.body.appendChild(fontPop);
function attachFontPicker(input, pick) {
  const current = input.value;
  let hits = [], hi = 0;
  const render = () => {
    const q = input.value.trim().toLowerCase();
    const all = state.fontList;
    hits = (q && input.value !== current ? all.filter(f => f.family.toLowerCase().includes(q)) : all).slice(0, 300);
    hi = 0;
    fontPop.innerHTML = all.length
      ? (hits.length ? hits.map((f, i) => `<div class="fp-item" data-i="${i}">${esc(f.family)}<span>${esc(f.category || '')}</span></div>`).join('') : `<div class="fp-empty">${esc(t('Keine Treffer'))}</div>`)
      : `<div class="fp-empty">${esc(t('Schriftliste lädt …'))}</div>`;
    const r = input.getBoundingClientRect();
    fontPop.style.left = r.left + 'px';
    fontPop.style.width = Math.max(220, r.width) + 'px';
    // measure the list while visible (a hidden list has no height), then open it on the side
    // with room for it: below if it fits there, otherwise on the side with more space (e.g. upwards
    // from the settings panel at the bottom of the window)
    fontPop.style.maxHeight = 'none'; fontPop.style.top = '0px';
    fontPop.classList.remove('hidden');
    const need = Math.min(320, fontPop.offsetHeight);
    const below = innerHeight - r.bottom - 10, above = r.top - 10;
    const down = below >= need || below >= above;
    const h = Math.min(need, down ? below : above);
    fontPop.style.maxHeight = h + 'px';
    fontPop.style.top = (down ? r.bottom + 2 : r.top - 2 - h) + 'px';
    mark();
  };
  const mark = () => fontPop.querySelectorAll('.fp-item').forEach((el, i) => el.classList.toggle('hi', i === hi));
  const close = () => fontPop.classList.add('hidden');
  input.onfocus = () => { input.select(); render(); };
  input.oninput = render;
  input.onblur = () => setTimeout(() => { close(); input.value = current; }, 150);
  input.onkeydown = e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      hi = Math.max(0, Math.min(hits.length - 1, hi + (e.key === 'ArrowDown' ? 1 : -1)));
      mark();
      const el = fontPop.querySelector(`.fp-item[data-i="${hi}"]`);
      if (el) el.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') { e.preventDefault(); if (hits[hi]) { close(); pick(hits[hi]); } }
    else if (e.key === 'Escape') { input.blur(); }
  };
  fontPop.onmousedown = e => {
    const it = e.target.closest('.fp-item');
    if (!it) return;
    e.preventDefault();
    close();
    pick(hits[+it.dataset.i]);
  };
}

function moshNode(n) {
  const T = NODE_TYPES[n.type];
  for (const s of T.params) {
    if (s.type === 'float' || s.type === 'int') {
      let v;
      if (s.seed) v = Math.floor(Math.random() * 10000);
      else {
        // biased toward the lower end of each range so results stay readable-ish
        const zero = G.clamp(0, s.min, s.max);
        const r = Math.random() ** 1.6 * (Math.random() < 0.5 && s.min < 0 ? -1 : 1);
        v = r >= 0 ? zero + (s.max - zero) * r : zero + (zero - s.min) * r;
      }
      n.params[s.id].v = s.type === 'int' ? Math.round(v) : +v.toFixed(3);
    }
  }
  // linked X/Y pairs stay linked: Y gets the same random value as X
  for (const [id, pr] of xyPairs(T)) if (pr.isX && n.params[id].link) n.params[pr.y.id].v = G.clamp(n.params[id].v, pr.y.min, pr.y.max);
  updateNodeEl(n); touch(n.id);
}

// =================================================================== preview
const pv = $('#preview'), pvSize = $('#pvSize'), pvPoints = $('#pvPoints'), pvGrid = $('#pvGrid'), pvInvert = $('#pvInvert'), pvRes = $('#pvRes');
pvRes.addEventListener('change', () => { R.res = +pvRes.value; touch(); });
const textEl = $('#text');
[pvSize, pvPoints, pvGrid, pvInvert].forEach(el => el.addEventListener('input', () => { dirty = true; scheduleSave(); }));
// nodes that depend on the preview text (usesText, e.g. a wave running across the text) are
// recomputed when it changes
function syncText() {
  if (env.text === textEl.value) return;
  env.text = textEl.value;
  for (const n of state.nodes.values()) if (NODE_TYPES[n.type] && NODE_TYPES[n.type].usesText) touch(n.id);
}
textEl.addEventListener('input', () => { syncText(); dirty = true; thumbsDirty = true; scheduleSave(); });
env.text = textEl.value;

const pvScroll = $('#pvScroll'), pvSpacer = $('#pvSpacer');
pvScroll.addEventListener('scroll', () => { dirty = true; }, { passive: true });

// drag to scroll: hold the mouse button on the preview and pull the text around
(() => {
  let pan = null;
  pvScroll.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.pointerType === 'touch') return;      // touch scrolls natively
    const r = pvScroll.getBoundingClientRect();
    // leave the scrollbars alone
    if (e.clientX - r.left >= pvScroll.clientWidth || e.clientY - r.top >= pvScroll.clientHeight) return;
    if (pvScroll.scrollWidth <= pvScroll.clientWidth && pvScroll.scrollHeight <= pvScroll.clientHeight) return;
    pan = { x: e.clientX, y: e.clientY, sl: pvScroll.scrollLeft, st: pvScroll.scrollTop, id: e.pointerId };
    pvScroll.setPointerCapture(e.pointerId);
    pvScroll.classList.add('grabbing');
    e.preventDefault();
  });
  pvScroll.addEventListener('pointermove', e => {
    if (!pan || e.pointerId !== pan.id) return;
    pvScroll.scrollLeft = pan.sl - (e.clientX - pan.x);
    pvScroll.scrollTop = pan.st - (e.clientY - pan.y);
  });
  const end = e => {
    if (!pan || e.pointerId !== pan.id) return;
    pan = null; pvScroll.classList.remove('grabbing');
  };
  pvScroll.addEventListener('pointerup', end);
  pvScroll.addEventListener('pointercancel', end);
  pvScroll.addEventListener('lostpointercapture', end);
})();

// Layout: preview as a horizontal strip on top, graph below, inspector as a floating panel
// over the graph (body.layout-strip, set in index.html).
const isStrip = () => document.body.classList.contains('layout-strip');

// Strip layout: the preview box is exactly as high as the text (plus the scrollbar), so the
// strip shrinks and grows with the size slider. A height change triggers one more render.
function fitStrip(contentH) {
  let want = '';
  if (isStrip()) want = Math.ceil(contentH) + (pvScroll.offsetHeight - pvScroll.clientHeight) + 'px';
  if (pvScroll.style.height !== want) { pvScroll.style.height = want; dirty = true; }
}

// The canvas covers only the visible part of the scroll box (sticky). Layout runs over the whole
// text / glyph grid, the spacer gives the box its full size, and only visible glyphs are drawn.
// Classic layout: lines wrap and the box scrolls down. Strip layout: no wrapping, it scrolls sideways.
function renderPreview() {
  const dpr = devicePixelRatio || 1;
  const W = pvScroll.clientWidth, H = pvScroll.clientHeight;
  if (pv.style.height !== H + 'px') pv.style.height = H + 'px';
  if (pv.style.width !== W + 'px') pv.style.width = W + 'px';
  if (pv.width !== Math.round(W * dpr) || pv.height !== Math.round(H * dpr)) { pv.width = Math.round(W * dpr); pv.height = Math.round(H * dpr); }
  const ctx = pv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const inv = pvInvert.checked;
  const bg = inv ? '#0d0d0f' : '#f4f1ea';
  // wash in the preview's own background colour, laid over the glyphs while the preview is paused
  $('#previewWrap').style.setProperty('--pv-wash', inv ? 'rgba(13, 13, 15, .62)' : 'rgba(244, 241, 234, .62)');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const setSize = (w, h) => { pvSpacer.style.width = Math.ceil(w) + 'px'; pvSpacer.style.height = Math.ceil(h) + 'px'; };
  const id = state.display;
  if (!id || !state.nodes.get(id)) {
    setSize(1, 1); fitStrip(60);
    ctx.fillStyle = '#888'; ctx.font = '14px monospace'; ctx.fillText(t('Kein Ausgabe-Node (◉) gesetzt'), 20, 30); return;
  }

  const strip = isStrip();
  const size = +pvSize.value, s = size / 1000;
  const { asc, desc } = env.metrics;
  const lh = (asc - desc) * s * 1.1, pad = 20;
  const bw = pvPoints.checked; // S/W preview: show thresholded result (0.5) for raster nodes
  // Glyph to draw: null = the font does not have it. With background computing this is what has
  // arrived so far: the last version of the glyph, or undefined if there is none yet (left blank).
  const back = pool.active();
  if (back) pool.beginPreview(id, bw ? 'v' : 'g');
  const get = ch => (back ? pool.previewGlyph(ch) : bw ? vectorOf(id, ch) : evalNode(id, ch));
  const items = [], missing = [], labels = [];
  let glyphCount = 0, x0 = 0, y0 = 0;
  const view = () => { x0 = pvScroll.scrollLeft; y0 = pvScroll.scrollTop; }; // after sizing (clamped)

  if (pvGrid.checked) {
    const cell = size * 1.15, rowH = cell + 14, N = CHARSET.length;
    let cols, rows;
    if (strip) { rows = 1; cols = N; } // strip: one row, scrolls sideways
    else { cols = Math.max(1, Math.floor((W - pad * 2) / cell)); rows = Math.ceil(N / cols); }
    setSize(strip ? pad * 2 + cols * cell : 1, pad * 2 + rows * rowH);
    fitStrip(pad * 2 + rows * rowH);
    view();
    CHARSET.forEach((ch, i) => {
      const cx = pad + (i % cols) * cell - x0, cy = pad + Math.floor(i / cols) * rowH - y0;
      if (cy + rowH < 0 || cy > H || cx + cell < 0 || cx > W) return; // only evaluate visible cells
      labels.push({ ch, x: cx, y: cy + 10 });
      const g = get(ch);
      if (g) items.push({ g, x: cx + (cell - g.adv * s) / 2, y: cy + 14 + asc * s * 0.95 });
    });
    glyphCount = N;
  } else {
    const all = [];
    let x = pad, y = pad + asc * s, maxX = 0;
    // classic: wrap at word boundaries (a word wider than the line breaks between glyphs)
    for (const word of textEl.value.split(/(\s)/)) {
      if (word === '\n') { x = pad; y += lh; continue; }
      if (!word) continue;
      const gs = Array.from(word).map(ch => get(ch));
      const wordW = gs.reduce((w, g) => w + (g ? g.adv * s : 500 * s), 0);
      const wrap = !strip && !/\s/.test(word);
      if (wrap && x + wordW > W - pad && x > pad) { x = pad; y += lh; }
      for (const g of gs) {
        const adv = g ? g.adv * s : 500 * s;
        if (wrap && x + adv > W - pad && x > pad) { x = pad; y += lh; }
        all.push({ g, x, y, adv });
        x += adv;
        if (x > maxX) maxX = x;
      }
    }
    setSize(strip ? maxX + pad : 1, y - desc * s + pad);
    fitStrip(y - desc * s + pad);
    glyphCount = all.filter(it => it.g).length;
    view();
    for (const it of all) {
      const xx = it.x - x0, yy = it.y - y0;
      if (yy - asc * s > H || yy - desc * s < 0 || xx > W || xx + it.adv * 2 < 0) continue;
      if (it.g) items.push({ g: it.g, x: xx, y: yy }); else if (it.g === null) missing.push({ x: xx, y: yy });
    }
  }
  ctx.fillStyle = inv ? '#555' : '#bbb'; ctx.font = '10px monospace';
  for (const l of labels) ctx.fillText(l.ch, l.x, l.y);
  ctx.strokeStyle = '#c33';
  for (const m of missing) ctx.strokeRect(m.x + 2, m.y - asc * s * 0.7, 500 * s - 4, asc * s * 0.7);
  drawItems(ctx, items, s, inv ? [244, 241, 234] : [17, 17, 17]);
  const kind = t(items.length && !isVec(items[0].g) ? 'Graustufen' : 'Konturen');
  pvInfo.head = t('#{0} {1} · {2} Glyphen', id, t(NODE_TYPES[state.nodes.get(id).type].label), glyphCount);
  pvInfo.kind = kind;
  showInfo();
}

// info line above the preview; while letters are still being computed in the background for
// longer than BUSY_MS, it shows how many are done
const BUSY_MS = 250;
const pvInfo = { el: $('#pvInfo'), head: '', kind: '' };
function showInfo() {
  const p = pool.active() && pool.progress(BUSY_MS);
  const text = !pvInfo.head ? '' : pvInfo.head + ' · ' + (p ? t('rechnet … {0}/{1}', p.done, p.total) : pvInfo.kind);
  if (pvInfo.el.textContent !== text) pvInfo.el.textContent = text;
  const tip = pool.active() ? t('Die Berechnung läuft im Hintergrund auf {0} Prozessorkern(en).', pool.count) : '';
  if (pvInfo.el.title !== tip) pvInfo.el.title = tip;
}

// draws vector glyphs as one filled path and rasters as alpha images
function drawItems(ctx, items, s, rgb) {
  ctx.fillStyle = `rgb(${rgb.join(',')})`;
  ctx.beginPath();
  for (const it of items) if (isVec(it.g)) G.tracePath(ctx, it.g, it.x, it.y, s);
  ctx.fill('nonzero');
  ctx.imageSmoothingEnabled = true;
  for (const it of items) if (!isVec(it.g)) {
    const im = R.toImage(it.g, rgb);
    if (im) ctx.drawImage(im.cv, it.x + im.x * s, it.y - im.y * s, im.w * s, im.h * s);
  }
}

// Thumbnails show the first letters of the text.
function thumbChars() {
  const chars = Array.from(textEl.value.replace(/\s+/g, '')).slice(0, 3);
  return chars.length ? chars : ['A', 'g'];
}
// Only the output node and what flows into it is computed. Every other node (behind the
// output or on a side branch) keeps its last thumbnail, dimmed, until it is needed again;
// a node that has never had a thumbnail (e.g. just added) is drawn once.
const neededNodes = () => (state.display != null && state.nodes.has(state.display) ? upstream(state.display) : null); // null = all
function thumbNodes() {
  const need = neededNodes();
  return [...state.nodes.values()].filter(n => !n.blind && (!need || need.has(n.id) || !n.state.thumbDrawn));
}

function renderThumbs(onlyId) {
  const chars = thumbChars(), back = pool.active();
  const { asc, desc } = env.metrics;
  const need = neededNodes();
  const nodes = onlyId != null ? [state.nodes.get(onlyId)].filter(Boolean) : state.nodes.values();
  for (const n of nodes) {
    const cv = n.el.querySelector('.thumb');
    if (n.blind) { // no thumbnail; forget the old one, so it is drawn again when switched back
      if (n.state.thumbDrawn !== false) cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
      n.state.thumbDrawn = false; n.state.thumbGlyphs = null;
      n.el.classList.remove('stale');
      continue;
    }
    const live = !need || need.has(n.id);
    n.el.classList.toggle('stale', !live);
    if (!live && n.state.thumbDrawn) continue;
    let gs;
    if (back) { // the old thumbnail stays until all of its letters have arrived
      gs = chars.map(c => pool.thumbGlyph(n.id, c));
      if (gs.includes(undefined)) continue;
      n.state.thumbDrawn = chars.every(c => pool.thumbReady(n.id, c));
      const old = n.state.thumbGlyphs;
      if (old && old.length === gs.length && gs.every((g, i) => g === old[i])) continue;
      n.state.thumbGlyphs = gs;
    } else {
      n.state.thumbDrawn = true; n.state.thumbGlyphs = null;
      gs = chars.map(c => evalNode(n.id, c));
    }
    const ctx = cv.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    let s = (cv.height * 0.8) / (asc - desc);
    const total = gs.reduce((a, g) => a + (g ? g.adv : 500), 0) * s;
    if (total > cv.width * 0.95) s *= (cv.width * 0.95) / total;
    let x = (cv.width - gs.reduce((a, g) => a + (g ? g.adv : 500), 0) * s) / 2;
    const y = cv.height * 0.1 + asc * s;
    const items = [];
    for (const g of gs) { if (g) items.push({ g, x, y }); x += (g ? g.adv : 500) * s; }
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, cv.width, cv.height); ctx.clip();
    drawItems(ctx, items, s, [216, 218, 223]);
    ctx.restore();
  }
}

// =================================================================== loop
let frame = 0;
// Normally the glyphs are computed in the background (pool.js) and a frame only draws what has
// arrived. The rest of this section is for browsers without background workers, where computing
// a glyph blocks the page:
// Slider drag on a heavy patch: when a drawing pass takes longer than DRAG_LIVE_MS while a
// slider in the settings is held, the large preview pauses (icon in its corner) and only the
// thumbnail of the node being edited follows the slider. On release everything is drawn again.
// To avoid the hitch at the start, every full preview pass remembers each node's own computing
// time (n.state.cost). Pressing a slider estimates the cost of a change to that node as the sum
// over the node and everything after it up to the output; above DRAG_LIVE_MS the preview pauses
// right away. The costs are refreshed by every full pass, so a simpler patch goes live again.
const DRAG_LIVE_MS = 150;
const DRAG_IDLE_MS = 500;  // slider held but not moved this long: compute the preview anyway
const dragRender = { held: false, lite: false, lastMove: 0 };
const pvPaused = $('#pvPaused');
function editCost(id) {
  if (state.display == null || !state.nodes.has(state.display)) return 0;
  const need = upstream(state.display);
  let ms = 0;
  for (const x of downstream([id])) {
    const n = state.nodes.get(x);
    if (n && need.has(x) && !n.bypass && !n.paused) ms += n.state.cost || 0;
  }
  return ms;
}
// the preview is paused while a slow slider is held and was moved within the last DRAG_IDLE_MS
const previewHeld = () => dragRender.lite && performance.now() - dragRender.lastMove < DRAG_IDLE_MS;
document.addEventListener('pointerdown', e => {
  if (!(e.target.matches && e.target.matches('#inspector input[type=range]'))) return;
  dragRender.held = true; dragRender.lastMove = performance.now();
  dragRender.lite = !pool.active() && state.selected != null && editCost(state.selected) > DRAG_LIVE_MS;
}, true);
document.addEventListener('input', e => {
  if (dragRender.held && e.target.matches && e.target.matches('#inspector input[type=range]')) dragRender.lastMove = performance.now();
}, true);
const endSliderDrag = () => {
  if (!dragRender.held) return;
  dragRender.held = false;
  if (dragRender.lite) { dragRender.lite = false; dirty = true; thumbsDirty = true; }
};
window.addEventListener('pointerup', endSliderDrag, true);
window.addEventListener('pointercancel', endSliderDrag, true);
window.addEventListener('blur', endSliderDrag);

function loop() {
  frame++;
  if (pool.starting) ; // a moment after the start: not yet clear who computes
  else if (pool.active()) loopBackground();
  else loopInPage();
  requestAnimationFrame(loop);
}

function loopBackground() {
  pvPaused.classList.add('hidden');
  if (pool.fresh) { pool.fresh = false; dirty = thumbsDirty = true; } // new glyphs have arrived
  const drawn = dirty || thumbsDirty;
  if (dirty) { renderPreview(); dirty = false; }
  if (thumbsDirty) { renderThumbs(); thumbsDirty = false; }
  pool.pump(drawn);
  showInfo();
}

function loopInPage() {
  const held = previewHeld();
  if (pvPaused.classList.contains('hidden') === held) pvPaused.classList.toggle('hidden', !held);
  // nothing is computed while a wire is being dragged; it catches up after the drop
  if ((dirty || thumbsDirty) && !(drag && drag.kind === 'wire')) {
    watch.on = true; watch.pass++;
    const t0 = performance.now();
    try {
      if (held) {
        // preview paused: only the edited node's own thumbnail; the rest waits for the release
        // (or for the slider to rest for DRAG_IDLE_MS)
        if (thumbsDirty && state.selected != null) renderThumbs(state.selected);
      } else {
        const full = dirty;
        if (dirty) { renderPreview(); dirty = false; }
        if (thumbsDirty) { renderThumbs(); thumbsDirty = false; }
        // remember each recomputed node's own time of this full pass (for the drag estimate)
        if (full) for (const n of state.nodes.values()) if (n.state.watchPass === watch.pass) n.state.cost = n.state.spent;
      }
    } finally { watch.on = false; }
    if (dragRender.held && !dragRender.lite && performance.now() - t0 > DRAG_LIVE_MS) {
      dragRender.lite = true; dragRender.lastMove = performance.now();
      pvPaused.classList.remove('hidden');
    }
    reportPaused();
  }
}
new ResizeObserver(() => { dirty = true; }).observe(pvScroll);

// =================================================================== export
function glyphName(ch) {
  if (ch === ' ') return 'space';
  if (/^[A-Za-z]$/.test(ch)) return ch;
  return 'uni' + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
}

// progress overlay (#exportProg): bar, label, cancel button
const prog = {
  el: $('#exportProg'), cancelled: false,
  show() { this.cancelled = false; this.el.classList.remove('hidden'); $('#btnExport').disabled = true; },
  set(frac, text) { this.el.querySelector('.bar i').style.width = (frac * 100).toFixed(1) + '%'; this.el.querySelector('.ptext').textContent = text; },
  hide() { this.el.classList.add('hidden'); $('#btnExport').disabled = false; },
};
$('#exportProg button').onclick = () => { prog.cancelled = true; pool.cancelExport(); };
const nextTick = () => new Promise(r => setTimeout(r, 0)); // setTimeout: keeps running in a background tab

let exporting = false;
async function exportFont() {
  if (exporting) return;
  const id = state.display;
  if (!id) { toast(t('Kein Ausgabe-Node gesetzt')); return; }
  exporting = true;
  const pausedN = [...state.nodes.values()].filter(n => n.paused);
  if (pausedN.length) toast(t('Hinweis: {0} pausierte Node(s) werden beim Export übersprungen.', pausedN.length), 6000);
  const chars = [...new Set([' ', ...CHARSET, ...Array.from(textEl.value.replace(/\s/g, ''))])];
  const glyphs = [new opentype.Glyph({ name: '.notdef', advanceWidth: 500, path: new opentype.Path() })];
  const used = new Set(['.notdef']);
  prog.show();
  prog.set(0, t('Glyphen berechnen … {0} / {1}', 0, chars.length));
  await nextTick();
  try {
    await pool.settled;
    // all glyphs from the background workers; null if there are none (or they failed on the way):
    // then the loop computes them itself. Rasters without Threshold node are cut at 0.5.
    const ready = pool.active() && !prog.cancelled ? await pool.compute(id, chars, (done, ch) =>
      prog.set(done / chars.length * 0.9, t('Glyphen berechnen … {0} / {1}  ·  „{2}“', done, chars.length, ch))) : null;
    let slice = performance.now();
    for (let i = 0; i < chars.length; i++) {
      if (prog.cancelled) { toast(t('Export abgebrochen')); return; }
      const ch = chars[i];
      let g = ready ? ready.get(ch) : vectorOf(id, ch);
      const name = glyphName(ch);
      if (!used.has(name)) {
        if (!g && ch === ' ') g = { adv: 250, contours: [] };
        if (g) {
          used.add(name);
          glyphs.push(new opentype.Glyph({ name, unicode: ch.codePointAt(0), advanceWidth: Math.max(0, Math.round(g.adv)), path: G.toOpenTypePath(g) }));
        }
      }
      // hand control back to the browser about every 40 ms so the bar repaints
      if (!ready && performance.now() - slice > 40) {
        prog.set((i + 1) / chars.length * 0.9, t('Glyphen berechnen … {0} / {1}  ·  „{2}“', i + 1, chars.length, ch));
        await nextTick();
        slice = performance.now();
      }
    }
    prog.set(0.92, t('Font-Datei schreiben …'));
    await nextTick();

    const base = (env.metrics.name || 'Font').replace(/[^A-Za-z0-9 ]/g, '').trim() || 'Font';
    const stamp = Date.now().toString(36).slice(-4).toUpperCase();
    const family = `Mosh ${base} ${stamp}`;
    const font = new opentype.Font({
      familyName: family, styleName: 'Regular', unitsPerEm: 1000,
      ascender: Math.round(env.metrics.asc), descender: Math.round(env.metrics.desc), glyphs,
      designer: 'TypoMash', description: 'Generated with TypoMash',
    });
    const blob = new Blob([font.toArrayBuffer()], { type: 'font/otf' });
    prog.set(1, t('Fertig'));
    download(blob, family.replace(/\s+/g, '-') + '.otf');
    toast(t('Exportiert: {0} ({1} Glyphen)', family, glyphs.length - 1));
  } catch (e) {
    console.error(e);
    toast(t('Export fehlgeschlagen: {0}', e.message));
  } finally {
    exporting = false;
    prog.hide();
  }
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// =================================================================== save / load
function serialize() {
  return {
    v: 1, display: state.display, pan: state.pan, zoom: state.zoom, text: textEl.value,
    preview: { size: +pvSize.value, points: pvPoints.checked, grid: pvGrid.checked, invert: pvInvert.checked, res: R.res },
    nodes: [...state.nodes.values()].map(n => ({
      id: n.id, type: n.type, x: n.x, y: n.y, bypass: !!n.bypass, ...(n.paused ? { paused: true } : {}), ...(n.blind ? { blind: true } : {}),
      params: Object.fromEntries(Object.entries(n.params).map(([k, p]) => [k, p.link ? { v: p.v, mod: p.mod, link: true } : { v: p.v, mod: p.mod }])),
    })),
    links: state.links,
    assets: usedAssets(),
  };
}
function usedAssets() {
  const out = {};
  for (const n of state.nodes.values()) for (const p of NODE_TYPES[n.type].params)
    if (p.type === 'file' && state.assets.has(n.params[p.id].v)) out[n.params[p.id].v] = state.assets.get(n.params[p.id].v);
  return out;
}

function loadPatch(d, keepFonts) {
  for (const n of state.nodes.values()) n.el.remove();
  state.nodes.clear(); state.links = []; state.selected = null; selSet.clear(); state.display = null; state.nextId = 1;
  if (d.text != null) textEl.value = String(d.text).replace(/\s*[\r\n]+\s*/g, ' '); // one line (older patches had line breaks)
  env.text = textEl.value;
  if (d.pan) state.pan = d.pan;
  if (d.zoom) state.zoom = d.zoom;
  if (d.preview) { pvSize.value = d.preview.size; pvPoints.checked = d.preview.points; pvGrid.checked = d.preview.grid; pvInvert.checked = !!d.preview.invert; if (d.preview.res) { R.res = d.preview.res; pvRes.value = String(d.preview.res); } }
  applyView();
  for (const [k, a] of Object.entries(d.assets || {})) state.assets.set(k, a);
  for (const nd of d.nodes || []) {
    const n = createNode(nd.type, nd.x, nd.y, nd.params, nd.id, keepFonts);
    if (n && nd.bypass) { n.bypass = true; updateNodeEl(n); }
    if (n && nd.paused) { n.paused = true; updateNodeEl(n); }
    if (n && nd.blind) { n.blind = true; updateNodeEl(n); }
  }
  state.links = (d.links || []).filter(l => state.nodes.has(l.from) && state.nodes.has(l.to));
  setDisplay(state.nodes.has(d.display) ? d.display : null);
  renderInspector();
  requestAnimationFrame(() => drawWires());
  touch();
}

let saveTimer = null, saveWarned = false;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    recordHistory();
    try { localStorage.setItem(STORE_KEY, JSON.stringify(serialize())); saveWarned = false; }
    catch (e) { if (!saveWarned) { saveWarned = true; toast(t('Autosave voll (Bilder zu groß) – bitte „Speichern“ nutzen')); } }
  }, 400);
}

// =================================================================== undo / redo
// Snapshots of the graph (nodes, params, links, output flag). Recorded on the debounced save,
// so one slider drag = one step. Text, view and preview settings are not part of the history.
const undoStack = [], redoStack = [];
let lastSnap = null, restoring = false;

function graphSnap() {
  const s = serialize();
  return JSON.stringify({ nodes: s.nodes, links: s.links, display: s.display });
}

// Discrete actions (add/delete/connect/…) become exactly one undo step of their own:
// a pending slider change is recorded first, the action's result right after.
// Nested actions (e.g. addNodeSmart -> connect) count as one step.
function flushHistory() { clearTimeout(saveTimer); recordHistory(); }
function commitNow() { flushHistory(); scheduleSave(); }
let actDepth = 0;
function beginAction() { if (actDepth++ === 0) flushHistory(); }
function endAction() { if (actDepth > 0 && --actDepth === 0) commitNow(); }
function action(fn) { beginAction(); try { return fn(); } finally { endAction(); } }

function recordHistory() {
  if (restoring) return;
  const cur = graphSnap();
  if (lastSnap !== null && cur !== lastSnap) {
    undoStack.push(lastSnap);
    if (undoStack.length > 200) undoStack.shift();
    redoStack.length = 0;
  }
  lastSnap = cur;
  updateUndoButtons();
}

// what a node's result depends on (besides its sources): everything but its position
function nodeSigs(nodes, links) {
  const ins = new Map();
  for (const l of links) ins.set(l.to, (ins.get(l.to) || []).concat(l.port + ':' + l.from));
  return new Map(nodes.map(n => [n.id, JSON.stringify([n.type, n.params, !!n.bypass, !!n.paused, (ins.get(n.id) || []).sort()])]));
}

function applySnap(snap) {
  restoring = true;
  const keep = new Map();
  for (const n of state.nodes.values()) if (n.type === 'font' && n.state.font) keep.set(fontKey(n), n.state.font);
  const sel = [...selSet], g = JSON.parse(snap), cur = serialize();
  const results = new Map(cache.m), kept = pool.save(), old = new Map(state.nodes), metrics = env.metrics;
  loadPatch({ ...cur, nodes: g.nodes, links: g.links, display: g.display }, keep);
  // results of nodes that are the same before and after are still valid: only what the step
  // changed, and everything fed by it, is computed again
  if (env.metrics === metrics) {
    const was = nodeSigs(cur.nodes, cur.links), now = nodeSigs(g.nodes, g.links);
    const fontOf = n => n && n.state.font;
    const changed = downstream([...new Set([...was.keys(), ...now.keys()])]
      .filter(id => was.get(id) !== now.get(id) || fontOf(state.nodes.get(id)) !== fontOf(old.get(id))));
    for (const [id, n] of state.nodes) {
      if (changed.has(id) || !results.has(id)) continue;
      cache.m.set(id, results.get(id));
      n.state.cost = old.get(id).state.cost;
    }
    pool.restore(kept, changed);
  }
  setSelection(sel);
  lastSnap = snap;
  restoring = false;
  updateUndoButtons();
}

function undo() {
  clearTimeout(saveTimer); recordHistory(); // capture a change made in the last 400 ms
  if (!undoStack.length) return;
  redoStack.push(lastSnap);
  applySnap(undoStack.pop());
  scheduleSave();
}

function redo() {
  clearTimeout(saveTimer); recordHistory();
  if (!redoStack.length) return;
  undoStack.push(lastSnap);
  applySnap(redoStack.pop());
  scheduleSave();
}

function updateUndoButtons() {
  $('#btnUndo').disabled = !undoStack.length;
  $('#btnRedo').disabled = !redoStack.length;
}

const DEFAULT_PATCH = {
  text: 'Datamosh\nTypography', zoom: 0.8, pan: { x: 30, y: 40 }, display: 6,
  nodes: [
    { id: 1, type: 'font', x: 0, y: 0, params: { family: 'playfair-display', weight: 700 } },
    { id: 2, type: 'font', x: 0, y: 180, params: { family: 'rubik-mono-one', weight: 400 } },
    { id: 3, type: 'gradient', x: 0, y: 360, params: { mode: 'linear', angle: 0, size: 700, pos: 0 } },
    { id: 4, type: 'blend', x: 230, y: 160, params: { mix: 1, mode: 'mix' } },
    { id: 5, type: 'blur', x: 460, y: 160, params: { rx: 30, ry: 30 } },
    { id: 6, type: 'threshold', x: 690, y: 160, params: { thr: 0.5, smooth: 2 } },
  ],
  links: [
    { from: 1, to: 4, port: 0 }, { from: 2, to: 4, port: 1 }, { from: 3, to: 4, port: 2 },
    { from: 4, to: 5, port: 0 }, { from: 5, to: 6, port: 0 },
  ],
};

// =================================================================== toolbar
function toast(msg, ms = 3500) {
  const t = $('#toast');
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast.tm); toast.tm = setTimeout(() => t.classList.add('hidden'), ms);
}

$('#btnUndo').onclick = undo;
$('#btnRedo').onclick = redo;

// "Neu": empty graph with a random Google Font -> Threshold (text and preview settings stay)
function newPatch() {
  if (!confirm(t('Neues Raster anlegen?\n\nAlle Nodes und Verbindungen werden entfernt (mit Strg+Z rückgängig zu machen). Text und Vorschau-Einstellungen bleiben.'))) return;
  const fallback = ['playfair-display', 'rubik-mono-one', 'inter', 'roboto-slab', 'abril-fatface', 'space-grotesk', 'bodoni-moda', 'archivo-black'];
  const list = state.fontList;
  let family, weight = 400;
  if (list.length) {
    const f = list[Math.floor(Math.random() * list.length)];
    family = f.id;
    const ws = (f.weights || []).map(Number);
    if (ws.length && !ws.includes(400)) weight = ws.reduce((a, b) => (Math.abs(b - 400) < Math.abs(a - 400) ? b : a));
  } else family = fallback[Math.floor(Math.random() * fallback.length)];
  action(() => {
    loadPatch({
      ...serialize(), zoom: 1, pan: { x: 60, y: 80 }, display: 2,
      nodes: [
        { id: 1, type: 'font', x: 0, y: 0, params: { family, weight } },
        { id: 2, type: 'threshold', x: 260, y: 0, params: { thr: 0.5, smooth: 2 } },
      ],
      links: [{ from: 1, to: 2, port: 0 }],
    });
    select(1);
  });
  toast(t('Neues Raster · {0}', (state.fontIndex.get(family) || {}).family || family));
}
$('#btnNew').onclick = newPatch;

// =================================================================== language
const I18N_ROOTS = () => [$('#top'), $('#hint'), $('#btnFit'), $('.textrow'), $('.pv-controls'), $('#exportProg'), $('#pvPaused')];
function setLang(l) {
  I18N.lang = l;
  try { localStorage.setItem('fontmosh-lang', l); } catch (e) { /* ignore */ }
  applyLang();
}
function applyLang() {
  applyStaticI18n(I18N_ROOTS(), ['pvInfo', 'btnLang']);
  const b = $('#btnLang');
  b.textContent = I18N.lang === 'de' ? 'EN' : 'DE';
  b.title = I18N.lang === 'de' ? 'Switch to English' : 'Auf Deutsch umschalten';
  // node elements: titles, button tooltips, input names (in place, wires stay)
  for (const n of state.nodes.values()) {
    const T = NODE_TYPES[n.type];
    n.el.querySelector('.ntitle').textContent = t(T.label);
    n.el.querySelector('.byp').title = t('Deaktivieren / Bypass (Taste B)');
    n.el.querySelector('.blnd').title = t('Blind schalten: keine Miniatur, das Ergebnis läuft normal weiter (Taste M)');
    n.el.querySelector('.flag').title = t('Als Ausgabe setzen (Vorschau + Export)');
    n.el.querySelector('.del').title = t('Node löschen (Entf)');
    const ins = n.el.querySelector('.ins'); ins.innerHTML = portsHtml(n); ins.dataset.sig = ins.innerHTML;
    updateNodeEl(n);
  }
  hideMenu();
  renderInspector();
  dirty = true;
}
$('#btnLang').onclick = () => setLang(I18N.lang === 'de' ? 'en' : 'de');
$('#btnHelp').onclick = openHelp;
$('#help .hclose').onclick = closeHelp;
$('#help').addEventListener('pointerdown', e => { if (e.target.id === 'help') closeHelp(); }); // click beside the panel
$('#btnExport').onclick = exportFont;
$('#btnSave').onclick = () => download(new Blob([JSON.stringify(serialize(), null, 1)], { type: 'application/json' }), 'typomash-patch.json');
$('#btnLoad').onclick = () => $('#filePatch').click();
$('#filePatch').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try { loadPatch(JSON.parse(await f.text())); toast(t('Patch geladen')); } catch (err) { toast(t('Patch ungültig: {0}', err.message)); }
  e.target.value = '';
};
document.addEventListener('pointerdown', e => { if (!menu.contains(e.target)) hideMenu(); });

// =================================================================== boot
// start once all node plugins are loaded (js/nodes/index.js)
NODES_READY.then(function boot() {
  pool.start();
  applyView();
  applyStaticI18n(I18N_ROOTS(), ['pvInfo', 'btnLang']);
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STORE_KEY)); } catch (e) { /* ignore */ }
  loadPatch(saved && saved.nodes && saved.nodes.length ? saved : DEFAULT_PATCH);
  applyLang();
  loadFontList();
  requestAnimationFrame(loop);
});
