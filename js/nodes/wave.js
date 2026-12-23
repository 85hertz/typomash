'use strict';
// Wave (Distort) – TypoMash node plugin. See README.md in this folder.

shared(() => {
registerNode('wave', {
  label: 'Wave', cat: 'Distort', inputs: ['in'],
  desc: 'Sinus-Verschiebung der Pixel.',
  params: [
    PS.f('ampX', 'Amplitude X', -300, 300, 40, 1),
    PS.f('ampY', 'Amplitude Y', -300, 300, 0, 1),
    PS.f('freq', 'Frequenz', 0, 20, 2, 0.01),
    PS.f('phase', 'Phase', 0, 6.283, 0, 0.01),
  ],
  process(ch, P, inp) {
    const r = inp(0, ch); if (!r) return null;
    const k = (P.freq * Math.PI * 2) / 1000;
    return R.warp(r, (x, y, o) => { o[0] = x - P.ampX * Math.sin(y * k + P.phase); o[1] = y - P.ampY * Math.sin(x * k + P.phase); return o; });
  },
});

I18N.add({
  "Sinus-Verschiebung der Pixel.": "Sine displacement of the pixels.",
  "Frequenz": "Frequency",
});
});
