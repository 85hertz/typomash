'use strict';
// Background computing: the glyphs are computed by several workers (one per processor core, see
// COUNT), so the page itself never waits. The page only draws what has arrived; until a glyph is
// ready, its last version stays visible.
//
// - A job is one character: the worker evaluates the whole chain for it (engine.js) and returns
//   the output glyph and, for the first letters of the text, the thumbnails of all nodes.
// - Every character has a home worker, whose cache keeps the results of the nodes before a change.
// - Every change gets a number (tick). verOf(id) is the last change that affected a node; a
//   result is up to date if its job started at or after it. Outdated characters are computed
//   again, longest waiting first, always with the newest settings. So nothing has to be
//   cancelled while a slider moves, and every letter gets its turn.
// - Nodes that need all glyphs at once ("Gleiche Breite") define `collect` (see nodes/README.md):
//   their values are collected from all workers first, then handed to every worker.
// - If workers are not available or a node type is not known to them (a plugin without
//   shared()), pool.active() is false and the page computes everything itself.

// ------------------------------------------------------------------ in the worker
function poolWorker() {
  const fonts = new Map(), images = new Map();
  let spent = new Map();                                // node id -> own computing time of this job
  globalThis.assetImage = key => images.get(key) || null;
  watch.node = (n, ms) => spent.set(n.id, (spent.get(n.id) || 0) + ms);

  // takes over the page's graph; node.state (a node's own caches) survives
  function sync(s) {
    for (const f of s.fonts) {
      let o = fonts.get(f.uid);
      if (!o) fonts.set(f.uid, (o = { s: f.s, name: f.name, asc: f.asc, desc: f.desc, cache: new Map(), rcache: new Map() }));
      const glyphs = unpackGlyphs(f.glyphs);
      f.chars.forEach((c, i) => o.cache.set(c, glyphs[i]));
    }
    for (const uid of [...fonts.keys()]) if (!s.nodes.some(n => n.font === uid)) fonts.delete(uid);
    for (const [key, px] of s.images) images.set(key, px);
    env.metrics = s.metrics; env.text = s.text;
    if (R.res !== s.res) { R.res = s.res; for (const f of fonts.values()) f.rcache.clear(); }
    const old = state.nodes;
    state.nodes = new Map();
    for (const { id, type, params, bypass, paused, font } of s.nodes) {
      let n = old.get(id);
      if (!n || n.type !== type) n = { id, type, state: {} };
      Object.assign(n, { params, bypass, paused });
      if (type === 'font') n.state.font = fonts.get(font) || null;
      state.nodes.set(id, n);
    }
    state.links = s.links;
    for (const [id, values] of s.collected) { const n = state.nodes.get(id); if (n) n.state.collected = new Map(values); }
    if (s.drop === 'all') cache.clear(); else cache.drop(s.drop);
    for (const ch of s.forget) cache.forget(ch);
  }

  function run({ ch, out, collect, forget }) {
    const answer = { res: [] }, buffers = [];
    if (collect != null) answer.value = NODE_TYPES[state.nodes.get(collect).type].collect.value(inputsOf(collect)(0, ch));
    for (const o of out) {
      const g = o.kind === 'v' ? vectorOf(o.node, ch) : evalNode(o.node, ch);
      if (!g) { answer.res.push(null); continue; }
      const packed = isVec(g) ? { vec: packGlyphs([g]) } : { img: R.crop(g) };
      buffers.push(...buffersOf(packed.vec || packed.img));
      answer.res.push(packed);
    }
    if (forget) cache.forget(ch);
    return [answer, buffers];
  }

  onmessage = ({ data }) => {
    spent = new Map();
    let answer = { res: data.job.out.map(() => null), value: null }, buffers = [];
    try {
      if (data.sync) sync(data.sync);
      [answer, buffers] = run(data.job);
    } catch (e) { console.error('[worker]', e); }
    answer.spent = [...spent];
    postMessage(answer, buffers);
  };
  postMessage({ ready: true, types: Object.keys(NODE_TYPES) });
}

// ------------------------------------------------------------------ in the page
const pool = (() => {
  // one core stays free for the page; more than 8 workers cost memory and hardly help, since a
  // text rarely has more than 20 different letters
  const COUNT = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
  const START_LIMIT_MS = 5000;

  const p = { on: false, starting: false, count: COUNT, fresh: false };
  let workers = [], types = new Set(), settle;
  p.settled = new Promise(r => { settle = r; });    // resolves once it is clear whether workers run

  let tick = 1, allVer = 1, ver = new Map();        // see the top of this file
  const verOf = id => Math.max(allVer, ver.get(id) || 0);
  const results = new Map();                        // key -> { tick, at, g }
  const shown = new Map();                          // character -> glyph drawn last
  const home = new Map();                           // character -> index of its worker
  let collected = new Map();                        // node id -> { sig, values, run, since }
  let preview = { id: null, kind: 'g', chars: [] }; // what the preview shows
  let exp = null;                                   // running export: { id, chars, … }
  let open = true;                                  // there may be something to compute
  let since = 0;                                    // computing without a break since
  const keyOf = (id, ch, kind) => kind + id + '|' + ch;
  const upToDate = (id, key) => { const r = results.get(key); return !!r && r.tick >= verOf(id); };

  p.active = () => p.on && [...state.nodes.values()].every(n => types.has(n.type));

  // ---------- start and failure
  p.start = () => {
    p.starting = true;
    try {
      if (typeof OffscreenCanvas === 'undefined') throw new Error('no OffscreenCanvas');
      const src = ["'use strict';", 'const I18N = { add() {} }, t = s => s, state = { nodes: new Map(), links: [] };', ...SHARED, `(${poolWorker})();`].join('\n');
      const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      for (let i = 0; i < COUNT; i++) {
        const w = { i, port: new Worker(url), ready: false, job: null, stale: true, text: null, drop: 'all', forget: [], fonts: new Map(), images: new Set(), collected: new Map() };
        w.port.onmessage = e => (e.data.ready ? onReady(w, e.data.types) : onAnswer(w, e.data));
        w.port.onerror = e => fail(e.message);
        workers.push(w);
      }
      setTimeout(() => { if (!p.on) fail('start took too long'); }, START_LIMIT_MS);
    } catch (e) { fail(e.message); }
  };
  function onReady(w, names) {
    w.ready = true;
    if (!workers.every(x => x.ready)) return;
    types = new Set(names);
    p.on = true; p.starting = false; open = true;
    settle(); redrawAll();
  }
  // back to computing in the page
  function fail(why) {
    if (!p.starting && !p.on) return;
    console.warn('[pool] computing in the page instead of background workers: ' + why);
    for (const w of workers) w.port.terminate();
    workers = []; p.on = p.starting = false;
    if (exp) endExport(null);
    settle(); redrawAll();
  }
  const redrawAll = () => { dirty = thumbsDirty = true; };

  // ---------- changes
  // ids = nodes whose results are no longer valid (including everything fed by them); null = all
  p.invalidate = ids => {
    tick++;
    if (!ids) { allVer = tick; ver = new Map(); collected = new Map(); } else for (const id of ids) ver.set(id, tick);
    for (const w of workers) {
      if (!ids) w.drop = 'all'; else if (w.drop !== 'all') for (const id of ids) w.drop.add(id);
      w.stale = true;
    }
    open = true;
  };
  // undo / redo load the whole graph again: save() before, restore() after with the nodes that
  // really changed keeps the results of all others
  p.save = () => ({ allVer, ver, collected, drops: workers.map(w => (w.drop === 'all' ? 'all' : new Set(w.drop))) });
  p.restore = (s, changed) => {
    ({ allVer, ver, collected } = s);
    workers.forEach((w, i) => { w.drop = s.drops[i]; });
    p.invalidate(changed);
  };

  // everything a worker needs to know since its last job
  let packs = new WeakMap();                          // font -> Map(characters -> packed outlines)
  function syncFor(w) {
    const chars = [...new Set([...env.charset, ...env.text, ...(exp ? exp.chars : [])])];
    const fonts = [], images = [], used = new Set();
    for (const n of state.nodes.values()) {
      const f = n.state.font;
      if (f && !used.has(f.uid)) {
        used.add(f.uid);
        let sent = w.fonts.get(f.uid);
        if (!sent) w.fonts.set(f.uid, (sent = new Set()));
        const miss = chars.filter(c => !sent.has(c));
        if (miss.length) {
          let byChars = packs.get(f), key = miss.join('');
          if (!byChars) packs.set(f, (byChars = new Map()));
          if (!byChars.has(key)) byChars.set(key, packGlyphs(miss.map(c => sourceGlyph(f, c))));
          fonts.push({ uid: f.uid, s: f.s, name: f.name, asc: f.asc, desc: f.desc, chars: miss, glyphs: byChars.get(key) });
          for (const c of miss) sent.add(c);
        }
      }
      for (const spec of NODE_TYPES[n.type].params) if (spec.type === 'file') {
        const key = n.params[spec.id].v, px = assetImage(key);
        if (px && !w.images.has(key)) { images.push([key, px]); w.images.add(key); }
      }
    }
    for (const uid of [...w.fonts.keys()]) if (!used.has(uid)) w.fonts.delete(uid); // the worker drops them too
    const values = [];
    for (const [id, c] of collected) if (c.values && w.collected.get(id) !== c.values) { values.push([id, [...c.values]]); w.collected.set(id, c.values); }
    const s = {
      nodes: [...state.nodes.values()].map(n => ({ id: n.id, type: n.type, params: n.params, bypass: !!n.bypass, paused: !!n.paused, font: n.state.font ? n.state.font.uid : 0 })),
      links: state.links, metrics: env.metrics, text: env.text, res: R.res,
      fonts, images, collected: values, drop: w.drop === 'all' ? 'all' : [...w.drop], forget: w.forget,
    };
    w.drop = new Set(); w.forget = []; w.stale = false; w.text = env.text;
    return s;
  }

  // ---------- what the page asks for
  p.beginPreview = (id, kind) => { preview = { id, kind, chars: [] }; open = true; };
  // glyph for the preview: up to date, or the last known version, or undefined (never computed)
  p.previewGlyph = ch => {
    if (!preview.chars.includes(ch)) preview.chars.push(ch);
    const r = results.get(keyOf(preview.id, ch, preview.kind));
    if (r) shown.set(ch, r.g);
    return shown.get(ch);
  };
  p.thumbGlyph = (id, ch) => { const r = results.get(keyOf(id, ch, 'g')); return r && r.g; };
  p.thumbReady = (id, ch) => upToDate(id, keyOf(id, ch, 'g'));

  // progress { done, total } once a letter has been waiting for more than `ms`, until all are done
  let waiting = false;
  p.progress = ms => {
    if (!since) { waiting = false; return null; }
    const now = performance.now();
    let done = 0, total = preview.chars.length;
    for (const ch of preview.chars) {
      const key = keyOf(preview.id, ch, preview.kind), r = results.get(key);
      if (upToDate(preview.id, key)) done++;
      else if (now - Math.max(since, r ? r.at : 0) > ms) waiting = true;
    }
    for (const c of collected.values()) if (c.run) { done += c.run.got.size; total += c.run.total; }
    return waiting ? { done, total } : null;
  };

  // ---------- jobs
  // spreads characters evenly over the workers; most keep their home
  function spread(chars) {
    const load = workers.map(() => []);
    const least = () => load.reduce((a, l, i) => (l.length < load[a].length ? i : a), 0);
    for (const ch of chars) if (home.has(ch)) load[home.get(ch)].push(ch);
    for (const ch of chars) if (!home.has(ch)) { const i = least(); home.set(ch, i); load[i].push(ch); }
    for (;;) {
      const to = least(), from = load.reduce((a, l, i) => (l.length > load[a].length ? i : a), 0);
      if (load[from].length - load[to].length < 2) return;
      const ch = load[from].pop();
      load[to].push(ch); home.set(ch, to);
      workers[from].forget.push(ch); workers[from].stale = true;
    }
  }

  // nodes with `collect` that feed the wanted nodes, sources first
  function collectors(wanted) {
    const ids = [...state.nodes.values()].filter(n => {
      const C = NODE_TYPES[n.type].collect;
      return C && !n.bypass && !n.paused && (!C.when || C.when(pid => n.params[pid].v));
    }).map(n => n.id);
    if (!ids.length) return [];
    const need = new Set();
    for (const id of wanted) for (const x of upstream(id)) need.add(x);
    return ids.filter(id => need.has(id)).sort((a, b) => upstream(a).size - upstream(b).size);
  }

  // hands the next jobs to all idle workers; look = something may have to be computed since the
  // last call (`open` saves going through everything in every frame while nothing happens)
  p.pump = look => {
    if (look) open = true;
    if (!open || !p.active() || (drag && drag.kind === 'wire')) return; // nothing is computed while a wire is dragged
    const idle = workers.filter(w => !w.job);
    if (!idle.length) return;

    // 1. outdated results per character
    const jobs = new Map(), main = new Set();
    const want = (id, ch, kind, only) => {
      const key = keyOf(id, ch, kind);
      if (upToDate(id, key)) return;
      let j = jobs.get(ch);
      if (!j) jobs.set(ch, (j = { ch, out: [], age: Infinity, only, order: jobs.size }));
      const r = results.get(key);
      j.age = Math.min(j.age, r ? r.tick : 0);
      j.out.push({ node: id, kind, key });
    };
    const display = state.nodes.has(state.display) ? state.display : null;
    if (display != null) for (const ch of preview.chars) { main.add(ch); want(display, ch, preview.kind); }
    const thumbs = thumbNodes(), chars = thumbChars();
    for (const ch of chars) { main.add(ch); for (const n of thumbs) want(n.id, ch, 'g'); }
    if (exp) for (const ch of exp.chars) want(exp.id, ch, 'v', !main.has(ch));

    // 2. nodes that need all glyphs: start or continue collecting
    const blocked = new Set(), rest = new Set(exp ? exp.chars : []); // blocked = values still missing
    let run = null;
    const gather = collectors([...(display != null ? [display] : []), ...thumbs.map(n => n.id), ...(exp ? [exp.id] : [])]);
    for (const id of gather) if (!(collected.get(id) || {}).values) for (const x of downstream([id])) blocked.add(x);
    for (const id of gather) {
      const ins = state.links.filter(l => l.to === id);
      const sig = JSON.stringify(ins.map(l => [l.port, l.from, verOf(l.from)]));
      let c = collected.get(id);
      if (!c) collected.set(id, (c = { sig: null, values: null, run: null, since: 0 }));
      const need = NODE_TYPES[state.nodes.get(id).type].collect.chars(env);
      for (const ch of need) rest.add(ch);
      if (!c.run && c.sig !== sig && !run) {
        // the last values must have been shown once before collecting again, otherwise the
        // preview would stand still as long as a slider moves
        const seen = !c.values || display == null || blocked.has(display) || preview.chars.every(ch => { const r = results.get(keyOf(display, ch, preview.kind)); return r && r.tick >= c.since; });
        if (seen) c.run = { id, sig, left: [...need], got: new Map(), total: need.length };
      }
      if (!run) run = c.run || (c.sig !== sig ? { left: [] } : null); // later ones wait for this one
    }
    for (const [ch, j] of jobs) { j.out = j.out.filter(o => !blocked.has(o.node)); if (!j.out.length) jobs.delete(ch); }

    // 3. everybody takes the most urgent job of their own characters
    spread(main);
    for (const ch of main) rest.delete(ch);
    spread(rest);
    const busy = new Set(workers.filter(w => w.job).map(w => w.job.ch));
    for (const w of idle) {
      const k = run ? run.left.findIndex(ch => home.get(ch) === w.i) : -1;
      if (k >= 0) { const [ch] = run.left.splice(k, 1); send(w, { ch, out: [], run }); continue; }
      let best = null;
      for (const j of jobs.values()) {
        if (home.get(j.ch) !== w.i || busy.has(j.ch)) continue;
        if (!best || !!j.only < !!best.only || (!!j.only === !!best.only && (j.age < best.age || (j.age === best.age && j.order < best.order)))) best = j;
      }
      if (best) { busy.add(best.ch); send(w, { ch: best.ch, out: best.out, only: best.only, forget: best.only && !(run || collected.size) }); }
    }

    if (workers.some(w => w.job)) { if (!since) since = performance.now(); return; }
    // all done
    since = 0; open = false;
    for (const n of state.nodes.values()) n.state.spentVer = -1;
    if (results.size > 400) { // results nobody asks for any more
      const keep = new Set();
      if (display != null) for (const ch of preview.chars) keep.add(keyOf(display, ch, preview.kind));
      for (const n of state.nodes.values()) for (const ch of chars) keep.add(keyOf(n.id, ch, 'g'));
      for (const key of [...results.keys()]) if (!keep.has(key)) results.delete(key);
    }
  };

  function send(w, job) {
    const msg = { job: { ch: job.ch, out: job.out.map(o => ({ node: o.node, kind: o.kind })), collect: job.run ? job.run.id : null, forget: !!job.forget } };
    if (w.stale || w.text !== env.text) msg.sync = syncFor(w);
    job.tick = tick;
    w.job = job;
    w.port.postMessage(msg);
  }

  function onAnswer(w, a) {
    const job = w.job;
    w.job = null; open = true;
    if (job.run) {
      const c = collected.get(job.run.id), run = job.run;
      if (c && c.run === run) {
        run.got.set(job.ch, a.value);
        if (run.got.size === run.total) {
          c.run = null; c.sig = run.sig;
          const flat = m => JSON.stringify([...m].sort((x, y) => (x[0] < y[0] ? -1 : 1)));
          if (!c.values || flat(c.values) !== flat(run.got)) { c.values = run.got; p.invalidate(downstream([run.id])); }
          c.since = tick;
        }
      }
    }
    const at = performance.now();
    job.out.forEach((o, i) => {
      const old = results.get(o.key), r = a.res[i];
      if (old && old.tick > job.tick) return;
      results.set(o.key, { tick: job.tick, at, g: !r ? null : r.vec ? unpackGlyphs(r.vec)[0] : r.img });
    });
    p.fresh = true;
    if (!job.only) for (const [id, ms] of a.spent) {
      // watchdog (see watchNode): what counts is the waiting time, so the sum over all workers
      // is divided by their number
      const n = state.nodes.get(id), v = verOf(id);
      if (!n || job.tick < v) continue;
      if (n.state.spentVer !== v) { n.state.spentVer = v; n.state.spent = 0; }
      n.state.spent += ms;
      if (n.state.spent / workers.length > WATCH_LIMIT_MS && !n.paused) { n.paused = true; watch.paused.push(n); }
    }
    reportPaused();
    if (exp) exportStep();
    p.pump();
  }

  // ---------- export: vector glyphs of node id for all chars; onProgress(done, char)
  // resolves with a Map character -> glyph, or null if it was cancelled or the workers failed
  p.compute = (id, chars, onProgress) => new Promise(resolve => {
    exp = { id, chars: new Set(chars), onProgress, resolve };
    open = true;
    p.pump(); exportStep();
  });
  function exportStep() {
    let done = 0, next = '';
    for (const ch of exp.chars) if (upToDate(exp.id, keyOf(exp.id, ch, 'v'))) done++; else if (!next) next = ch;
    if (done === exp.chars.size) endExport(new Map([...exp.chars].map(ch => [ch, results.get(keyOf(exp.id, ch, 'v')).g])));
    else exp.onProgress(done, next);
  }
  function endExport(glyphs) {
    const { id, chars, resolve } = exp;
    exp = null;
    for (const ch of chars) if (id !== preview.id || !preview.chars.includes(ch)) results.delete(keyOf(id, ch, 'v'));
    open = true;
    resolve(glyphs);
  }
  p.cancelExport = () => { if (exp) endExport(null); };

  // for tests and the console
  p.idle = () => !open && !workers.some(w => w.job);
  p.stats = () => ({ workers: workers.length, results: results.size, tick, collected: [...collected].map(([id, c]) => [id, !!c.values, !!c.run]) });
  return p;
})();
