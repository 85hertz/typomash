'use strict';
// Levels (Filter) – TypoMash node plugin. See README.md in this folder.

shared(() => {
registerNode('levels', {
  label: 'Levels', cat: 'Filter', inputs: ['in'],
  desc: 'Tonwerte: Schwarz-/Weißpunkt, Gamma, Invertieren. Gut, um nach einem Blur die Kanten wieder zu härten.',
  params: [
    PS.f('lo', 'Schwarzpunkt', 0, 1, 0),
    PS.f('hi', 'Weißpunkt', 0, 1, 1),
    PS.f('gamma', 'Gamma', 0.1, 5, 1),
    PS.f('gain', 'Verstärkung', 0, 4, 1),
    PS.b('invert', 'Invertieren', false),
  ],
  process(ch, P, inp, env) {
    const r = inp(0, ch); if (!r) return null;
    const span = Math.max(1e-4, P.hi - P.lo), ig = 1 / P.gamma;
    const cell = P.invert ? R.cellMask(r, env.metrics) : null; // invert only inside the glyph cell
    return R.map(r, (v, k) => {
      v = clamp01((v - P.lo) / span);
      v = clamp01((ig === 1 || v === 0 ? v : Math.pow(v, ig)) * P.gain);
      return cell && cell[k] ? 1 - v : v;
    });
  },
});

I18N.add({
  "Tonwerte: Schwarz-/Weißpunkt, Gamma, Invertieren. Gut, um nach einem Blur die Kanten wieder zu härten.": "Tone levels: black/white point, gamma, invert. Good for hardening edges again after a blur.",
  "Schwarzpunkt": "Black point",
  "Weißpunkt": "White point",
  "Verstärkung": "Gain",
  "Invertieren": "Invert",
});
});
