'use strict';
// Blend (Mix) – TypoMash node plugin. See README.md in this folder.

shared(() => {
registerNode('blend', {
  label: 'Blend', cat: 'Mix', inputs: ['A', 'B', 'Maske'],
  desc: 'Mischt zwei Graustufenbilder. Mit Maske (3. Eingang) wird pro Pixel gemischt – z.B. Gradient oder Noise als weiche Überblendung. Nur im Modus „mix“ wandert auch die Laufweite von A nach B, alle anderen Modi behalten die Breite von A.',
  params: [
    PS.f('mix', 'Mix A→B', 0, 1, 0.5),
    PS.sel('mode', 'Modus', ['mix', 'add', 'multiply', 'screen', 'difference', 'subtract', 'max', 'min'], 'mix'),
  ],
  process(ch, P, inp, env) {
    const a = inp(0, ch), b = inp(1, ch), m = inp(2, ch);
    if (!a || !b) return a || b;
    const f = {
      mix: (x, y) => y, add: (x, y) => Math.min(1, x + y), multiply: (x, y) => x * y,
      screen: (x, y) => 1 - (1 - x) * (1 - y), difference: (x, y) => Math.abs(x - y),
      subtract: (x, y) => Math.max(0, x - y), max: Math.max, min: Math.min,
    }[P.mode];
    // only 'mix' crossfades the advance (following the mask in the glyph centre);
    // all other modes treat B as an effect on A and keep A's advance
    let adv = a.adv;
    if (P.mode === 'mix') {
      const ta = m ? P.mix * R.sampleU(m, a.adv / 2, pivotY(env)) : P.mix;
      adv = a.adv + (b.adv - a.adv) * ta;
    }
    const o = R.like(a, adv);
    for (let k = 0; k < o.d.length; k++) {
      const t = m ? P.mix * m.d[k] : P.mix;
      const x = a.d[k];
      o.d[k] = x + (f(x, b.d[k]) - x) * t;
    }
    return o;
  },
});

I18N.add({
  "Maske": "Mask",
  "Mischt zwei Graustufenbilder. Mit Maske (3. Eingang) wird pro Pixel gemischt – z.B. Gradient oder Noise als weiche Überblendung. Nur im Modus „mix“ wandert auch die Laufweite von A nach B, alle anderen Modi behalten die Breite von A.": "Mixes two grayscale images. With a mask (3rd input) mixing happens per pixel – e.g. Gradient or Noise as a soft crossfade. Only in \"mix\" mode does the advance also move from A to B; all other modes keep the width of A.",
  "Modus": "Mode",
});
});
