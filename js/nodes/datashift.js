'use strict';
// Data Shift (Glitch) – TypoMash node plugin. See README.md in this folder.

shared(() => {
registerNode('datashift', {
  label: 'Data Shift', cat: 'Glitch', inputs: ['in'],
  desc: 'Verschiebt den rohen Pixel-Datenstrom (wie Byte-Shift im Video). Drift pro Zeile erzeugt schräge Versätze.',
  params: [
    PS.f('shift', 'Shift (Pixel)', -400, 400, 12, 1),
    PS.f('drift', 'Drift pro Zeile', -5, 5, 0.3, 0.01),
    PS.f('mix', 'Mix', 0, 1, 1),
  ],
  process(ch, P, inp) {
    const r = inp(0, ch); if (!r) return null;
    const N = r.d.length, o = R.like(r);
    for (let row = 0, k = 0; row < r.h; row++) {
      const s = Math.round(P.shift + row * P.drift);
      let q = (((k + s) % N) + N) % N;
      for (let i = 0; i < r.w; i++, k++) {
        o.d[k] = r.d[k] + (r.d[q] - r.d[k]) * P.mix;
        if (++q === N) q = 0;
      }
    }
    return o;
  },
});

I18N.add({
  "Verschiebt den rohen Pixel-Datenstrom (wie Byte-Shift im Video). Drift pro Zeile erzeugt schräge Versätze.": "Shifts the raw pixel data stream (like a byte shift in video). Drift per row creates slanted offsets.",
  "Shift (Pixel)": "Shift (pixels)",
  "Drift pro Zeile": "Drift per row",
});
});
