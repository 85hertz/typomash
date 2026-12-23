'use strict';
// Node plugin API for the raster variant.
// Every node lives in its own file in js/nodes/ and calls registerNode(type, definition).
// process(ch, P, inp, env, node) returns a raster (see raster.js), except Threshold which returns a
// vector glyph. Inputs are never mutated. All size parameters are in font units (1000 = 1 em),
// independent of the raster resolution.

shared(() => {
const CHARSET = Array.from(
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,:;!?'\"-–—_()[]{}/\\|&@#%*+=<>$€§°^~`ÄÖÜäöüßÀÁÂÉÈÊËÎÏÔÛÙÚÇàáâéèêëîïôûùúçñÑ"
);

const PS = {
  f: (id, label, min, max, def, step = 0.01) => ({ id, label, type: 'float', min, max, def, step }),
  i: (id, label, min, max, def) => ({ id, label, type: 'int', min, max, def, step: 1 }),
  seed: () => ({ id: 'seed', label: 'Seed', type: 'int', min: 0, max: 9999, def: 1, step: 1, seed: true }),
  sel: (id, label, options, def) => ({ id, label, type: 'select', options, def }),
  b: (id, label, def) => ({ id, label, type: 'bool', def }),
};

const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);

// Mask input helper: renders the effect at N+1 strengths (0 … 1) via make(f) and picks per pixel
// by the mask value (white = full effect, black = none). smooth: crossfade between neighbouring
// levels (continuous look); otherwise the nearest level is used (hard steps, e.g. for pixel blocks).
function maskLevels(r, m, N, make, smooth = true) {
  const lv = [r];
  for (let s = 1; s <= N; s++) lv.push(make(s / N));
  const o = R.like(r), same = m.w === r.w && m.h === r.h;
  for (let j = 0, k = 0; j < r.h; j++) for (let i = 0; i < r.w; i++, k++) {
    const t = clamp01(same ? m.d[k] : R.sampleU(m, R.ux(i), R.uy(j))) * N;
    if (!smooth) { o.d[k] = lv[Math.round(t)].d[k]; continue; }
    const a = Math.min(N - 1, Math.floor(t)), f = t - a;
    o.d[k] = lv[a].d[k] + (lv[a + 1].d[k] - lv[a].d[k]) * f;
  }
  return o;
}
const pivotY = env => (env.metrics.asc + env.metrics.desc) / 2;

const NODE_TYPES = {};
const CATEGORIES = ['Source', 'Filter', 'Distort', 'Glitch', 'Mix', 'Glyph', 'Output'];

// Register a node type. Plugins register in load order (js/nodes/index.js), which is also the
// order inside each category of the add-menu. A new category is appended to the menu.
function registerNode(type, def) {
  const bad = m => { console.error('[node plugin] ' + type + ': ' + m); return false; };
  if (!/^[a-zA-Z][\w-]*$/.test(type)) return bad('invalid type name');
  if (NODE_TYPES[type]) return bad('type registered twice');
  if (!def || typeof def.process !== 'function') return bad('process(ch, P, inp, env, node) missing');
  if (!def.label || !def.cat) return bad('label and cat are required');
  def.inputs = def.inputs || [];
  def.params = def.params || [];
  for (const p of def.params) if (!p.id || !p.type) return bad('parameter without id/type');
  NODE_TYPES[type] = def;
  if (!CATEGORIES.includes(def.cat)) CATEGORIES.push(def.cat);
  return true;
}

Object.assign(globalThis, { CHARSET, PS, clamp01, maskLevels, pivotY, NODE_TYPES, CATEGORIES, registerNode });
});
