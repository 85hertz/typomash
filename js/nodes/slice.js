'use strict';
// Slice Shift (Glitch) – TypoMash node plugin. See README.md in this folder.

shared(() => {
registerNode('slice', {
  label: 'Slice Shift', cat: 'Glitch', inputs: ['in'],
  desc: 'Streifen werden zufällig verschoben – Scanline-Glitch.',
  params: [
    PS.i('slices', 'Streifen', 1, 80, 14),
    PS.f('offset', 'Versatz', 0, 600, 120, 1),
    PS.f('prob', 'Wahrscheinlichkeit', 0, 1, 0.5),
    PS.sel('axis', 'Richtung', ['horizontal', 'vertikal'], 'horizontal'),
    PS.b('perGlyph', 'Pro Glyph anders', false),
    PS.seed(),
  ],
  process(ch, P, inp, env) {
    const r = inp(0, ch); if (!r) return null;
    const n = Math.max(1, Math.round(P.slices)), key = P.perGlyph ? ch : '', memo = new Map();
    const off = b => {
      if (!memo.has(b)) { const q = G.rng(G.hash(P.seed, b, key)); const a = q(), o = q() * 2 - 1; memo.set(b, a < P.prob ? o * P.offset : 0); }
      return memo.get(b);
    };
    const lo = env.metrics.desc, h = (env.metrics.asc - lo) / n, w = Math.max(1, r.adv) / n;
    return P.axis === 'horizontal'
      ? R.warp(r, (x, y, o) => { o[0] = x - off(Math.floor((y - lo) / h)); o[1] = y; return o; })
      : R.warp(r, (x, y, o) => { o[0] = x; o[1] = y - off(Math.floor(x / w)); return o; });
  },
});

I18N.add({
  "Streifen werden zufällig verschoben – Scanline-Glitch.": "Stripes are shifted randomly – scanline glitch.",
  "Streifen": "Slices",
  "Versatz": "Offset",
  "Wahrscheinlichkeit": "Probability",
  "Richtung": "Direction",
  "vertikal": "vertical",
  "Pro Glyph anders": "Different per glyph",
});
});
