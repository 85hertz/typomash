'use strict';
// The computing core: evaluates the node graph for one glyph at a time. Runs in the background
// workers (pool.js), or in the page itself where workers are not available.
// It reads the graph from the global `state` (nodes: Map id -> node, links) and never touches the page.

shared(() => {
  const env = { charset: CHARSET, metrics: { asc: 800, desc: -200 }, text: '' }; // text: preview text (for nodes with usesText)

  // Results cached per node: cache.node(id) -> Map(key -> value). Keys: ch (glyph result),
  // 'm'+ch (modulation sample), 'r'+ch (re-rasterized vector), 'v'+ch (thresholded vector).
  // A parameter change drops only the node and everything that depends on it.
  const cache = {
    m: new Map(),
    node(id) { let c = this.m.get(id); if (!c) this.m.set(id, (c = new Map())); return c; },
    clear() { this.m.clear(); },
    drop(ids) { for (const id of ids) this.m.delete(id); },
    forget(ch) { for (const c of this.m.values()) for (const k of [ch, 'm' + ch, 'r' + ch, 'v' + ch]) c.delete(k); },
  };

  function hasInputs(T) { return !!(T.varInputs || T.inputs.length); }
  function specOf(n, pid) { return NODE_TYPES[n.type].params.find(p => p.id === pid); }

  function paramVal(n, pid, ch) {
    const p = n.params[pid], spec = specOf(n, pid);
    if (spec.type !== 'float' && spec.type !== 'int') return p.v;
    if (!(p.mod && p.mod.on && ch !== undefined)) return p.v;
    const range = spec.max - spec.min;
    let v = p.v;
    const m = noiseSample(p.mod.src, ch);
    if (m !== null) v += (m - 0.5) * 2 * p.mod.depth * range;
    v = G.clamp(v, spec.min, spec.max);
    return spec.type === 'int' ? Math.round(v) : v;
  }

  // Per-glyph value [0,1] of a Noise node (cached like glyphs)
  function noiseSample(srcId, ch) {
    const c = cache.node(srcId), key = 'm' + ch;
    if (c.has(key)) return c.get(key);
    const src = state.nodes.get(srcId);
    let v = null;
    if (src && !src.bypass && NODE_TYPES[src.type].sample) {
      const T = NODE_TYPES[src.type], P = {};
      for (const s of T.params) P[s.id] = paramVal(src, s.id);
      v = T.sample(ch, P, env, src);
    }
    c.set(key, v);
    return v;
  }

  // Results are either rasters ({w,h,d,adv}) or vector glyphs ({adv,contours}, from Threshold).
  // Nodes never mutate their inputs, so cached results are shared, not cloned.
  const isVec = x => !!(x && x.contours);

  // watch.node(n, ms) is told the computing time of every node, without the nodes before it
  const watch = { child: 0, node: null };

  // reads the inputs of node id: inputsOf(id)(port, ch) -> raster or null
  function inputsOf(id, depth = 0) {
    const inp = (i, c) => {
      const l = state.links.find(l => l.to === id && l.port === i);
      if (!l) return null;
      const v = evalNode(l.from, c, depth + 1);
      return isVec(v) ? rasterOf(l.from, c, v) : v; // vector into a raster node: re-rasterize
    };
    inp.ports = state.links.filter(l => l.to === id).map(l => l.port).sort((a, b) => a - b); // connected ports
    return inp;
  }

  function evalNode(id, ch, depth = 0) {
    const c = cache.node(id);
    if (c.has(ch)) return c.get(ch);
    const n = state.nodes.get(id);
    if (!n || depth > 64) return null;
    const T = NODE_TYPES[n.type];
    const P = {};
    for (const s of T.params) P[s.id] = paramVal(n, s.id, T.noMod ? undefined : ch);
    const inp = inputsOf(id, depth);
    if (n.bypass || n.paused) { // disabled or paused: pass first input through unchanged (sources output nothing)
      const g = hasInputs(T) ? inp(0, ch) : null;
      c.set(ch, g);
      return g;
    }
    let g = null;
    const saved = watch.child, t0 = performance.now();
    watch.child = 0;
    try { g = T.process(ch, P, inp, env, n); if (isVec(g)) G.sanitize(g); }
    catch (e) { console.error(n.type, e); g = null; }
    const dt = performance.now() - t0;
    if (watch.node) watch.node(n, dt - watch.child);
    watch.child = saved + dt;
    c.set(ch, g);
    return g;
  }

  function rasterOf(id, ch, v) {
    const c = cache.node(id), key = 'r' + ch;
    if (!c.has(key)) c.set(key, R.fromGlyph(v));
    return c.get(key);
  }

  // final vector glyph of a node (rasters are thresholded at 0.5)
  function vectorOf(id, ch) {
    const v = evalNode(id, ch);
    if (!v) return null;
    if (isVec(v)) return v;
    const c = cache.node(id), key = 'v' + ch;
    if (!c.has(key)) c.set(key, R.toGlyph(v, 0.5, 2, false));
    return c.get(key);
  }

  // outline of a character in a font; null = the font does not have it
  // f: { ot: opentype font, s: scale to 1000 units, cache }. Workers get no opentype font, only
  // a cache filled with the outlines they need.
  function sourceGlyph(f, ch) {
    if (f.cache.has(ch)) return f.cache.get(ch);
    let g = null;
    if (!f.ot) return null;
    const gi = f.ot.charToGlyphIndex(ch);
    if (gi > 0 || ch === ' ') {
      const glyph = f.ot.glyphs.get(gi);
      if (glyph) g = { adv: (glyph.advanceWidth || 0) * f.s, contours: G.fromPath(glyph.path, f.s) };
    }
    f.cache.set(ch, g);
    return g;
  }

  // Compact form of vector glyphs for sending them between page and workers: a list of glyphs
  // (or null) becomes a few number arrays, which are handed over without copying.
  const CMD = 'MLQC', COORDS = [['x', 'y'], ['x', 'y'], ['x1', 'y1', 'x', 'y'], ['x1', 'y1', 'x2', 'y2', 'x', 'y']];
  function packGlyphs(list) {
    let nc = 0, np = 0, nv = 0;
    for (const g of list) if (g) for (const ct of g.contours) { nc++; np += ct.length; for (const c of ct) nv += COORDS[CMD.indexOf(c.t)].length; }
    const adv = new Float64Array(list.length), count = new Int32Array(list.length); // contours per glyph, -1 = null
    const len = new Int32Array(nc), cmd = new Uint8Array(np), val = new Float64Array(nv);
    let a = 0, b = 0, v = 0;
    list.forEach((g, i) => {
      count[i] = g ? g.contours.length : -1;
      if (!g) return;
      adv[i] = g.adv;
      for (const ct of g.contours) {
        len[a++] = ct.length;
        for (const c of ct) { const t = CMD.indexOf(c.t); cmd[b++] = t; for (const k of COORDS[t]) val[v++] = c[k]; }
      }
    });
    return { adv, count, len, cmd, val };
  }
  function unpackGlyphs(p) {
    const out = [];
    let a = 0, b = 0, v = 0;
    for (let i = 0; i < p.count.length; i++) {
      if (p.count[i] < 0) { out.push(null); continue; }
      const contours = [];
      for (let k = 0; k < p.count[i]; k++) {
        const ct = [];
        for (let e = b + p.len[a++]; b < e; b++) {
          const t = p.cmd[b];
          if (t < 2) { ct.push({ t: t ? 'L' : 'M', x: p.val[v], y: p.val[v + 1] }); v += 2; continue; }
          const c = { t: CMD[t] };
          for (const n of COORDS[t]) c[n] = p.val[v++];
          ct.push(c);
        }
        contours.push(ct);
      }
      out.push({ adv: p.adv[i], contours });
    }
    return out;
  }
  const buffersOf = o => Object.values(o).filter(ArrayBuffer.isView).map(a => a.buffer);

  Object.assign(globalThis, { env, cache, watch, hasInputs, specOf, isVec, inputsOf, evalNode, vectorOf, sourceGlyph, packGlyphs, unpackGlyphs, buffersOf });
});
