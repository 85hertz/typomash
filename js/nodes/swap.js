'use strict';
// Glyph Swap (Glyph) – TypoMash node plugin. See README.md in this folder.

shared(() => {
registerNode('swap', {
  label: 'Glyph Swap', cat: 'Glyph', inputs: ['in'],
  desc: 'Vertauscht Zeichen: Versatz im Zeichensatz oder zufälliges Mischen.',
  params: [
    PS.f('offset', 'Versatz', -60, 60, 0, 1),
    PS.f('prob', 'Zufall', 0, 1, 0.2),
    PS.b('keepAdv', 'Original-Breite', true),
    PS.seed(),
  ],
  process(ch, P, inp, env) {
    const cs = env.charset, idx = cs.indexOf(ch);
    let tch = ch;
    if (idx >= 0) {
      let j = idx + Math.round(P.offset);
      const q = G.rng(G.hash(P.seed, ch));
      if (q() < P.prob) j = Math.floor(q() * cs.length);
      tch = cs[G.mod(j, cs.length)];
    }
    const own = inp(0, ch);
    if (tch === ch) return own;
    const g = inp(0, tch);
    if (!g) return own;
    if (P.keepAdv && own) { const d = (own.adv - g.adv) / 2; return R.warp(g, (x, y, o) => { o[0] = x - d; o[1] = y; return o; }, own.adv); }
    return g;
  },
});

I18N.add({
  "Vertauscht Zeichen: Versatz im Zeichensatz oder zufälliges Mischen.": "Swaps characters: offset within the character set or random shuffling.",
  "Versatz": "Offset",
  "Zufall": "Randomness",
  "Original-Breite": "Keep original width",
});
});
