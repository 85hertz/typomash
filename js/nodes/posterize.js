'use strict';
// Posterize (Filter) – TypoMash node plugin. See README.md in this folder.

shared(() => {
registerNode('posterize', {
  label: 'Posterize', cat: 'Filter', inputs: ['in'],
  desc: 'Reduziert auf wenige Graustufen – Konturlinien-Effekt nach Blur.',
  params: [PS.i('steps', 'Stufen', 2, 16, 4)],
  process(ch, P, inp) {
    const r = inp(0, ch); if (!r) return null;
    const n = Math.max(2, P.steps) - 1;
    return R.map(r, v => Math.round(v * n) / n);
  },
});

I18N.add({
  "Reduziert auf wenige Graustufen – Konturlinien-Effekt nach Blur.": "Reduces to a few gray levels – contour-line effect after a blur.",
  "Stufen": "Steps",
});
});
