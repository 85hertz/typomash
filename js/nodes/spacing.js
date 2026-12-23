'use strict';
// Spacing (Glyph) – TypoMash node plugin. See README.md in this folder.

shared(() => {
registerNode('spacing', {
  label: 'Spacing', cat: 'Glyph', inputs: ['in'],
  desc: 'Laufweite und Grundlinie pro Glyph.',
  params: [
    PS.f('mul', 'Breite ×', 0, 3, 1),
    PS.f('add', 'Breite +', -500, 500, 0, 1),
    PS.f('rand', 'Breite Zufall', 0, 500, 0, 1),
    PS.f('base', 'Grundlinie Zufall', 0, 500, 0, 1),
    PS.seed(),
  ],
  process(ch, P, inp) {
    const r = inp(0, ch); if (!r) return null;
    const q = G.rng(G.hash(P.seed, ch));
    const w = (q() * 2 - 1) * P.rand, b = (q() * 2 - 1) * P.base;
    const adv = Math.max(0, r.adv * P.mul + P.add + w);
    return b ? R.warp(r, (x, y, o) => { o[0] = x; o[1] = y - b; return o; }, adv) : { ...r, adv };
  },
});

I18N.add({
  "Laufweite und Grundlinie pro Glyph.": "Advance width and baseline per glyph.",
  "Breite ×": "Width ×",
  "Breite +": "Width +",
  "Breite Zufall": "Width random",
  "Grundlinie Zufall": "Baseline random",
});
});
