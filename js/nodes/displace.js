'use strict';
// Displace (Distort) – TypoMash node plugin. See README.md in this folder.

shared(() => {
registerNode('displace', {
  label: 'Displace', cat: 'Distort', inputs: ['in', 'map', 'Maske'],
  desc: 'Verschiebt Pixel anhand einer Map (Graustufen, 0.5 = keine Bewegung). Ohne Map wird internes Noise benutzt. Die Maske (3. Eingang) steuert die Stärke pro Pixel: weiß = volle Verschiebung, schwarz = keine.',
  params: [
    PS.f('ax', 'Stärke X', -400, 400, 60, 1),
    PS.f('ay', 'Stärke Y', -400, 400, 60, 1),
    PS.f('scale', 'Noise-Frequenz (ohne Map)', 0.2, 30, 4, 0.01),
    PS.seed(),
  ],
  process(ch, P, inp) {
    const r = inp(0, ch); if (!r) return null;
    const m = inp(1, ch);
    const sc = P.scale / 1000, seed = Math.round(P.seed) * 7919;
    const mk = inp(2, ch), w = mk ? (x, y) => clamp01(R.sampleU(mk, x, y)) : () => 1;
    if (m) return R.warp(r, (x, y, o) => {
      const s = w(x, y), v = R.sampleU(m, x, y) - 0.5;
      o[0] = x - v * 2 * P.ax * s; o[1] = y - v * 2 * P.ay * s; return o;
    });
    // internal noise: one field per direction, computed for all pixels at once
    const field = (ox, oy, seed) => NZ.grid('value', Float64Array.from({ length: r.w }, (_, i) => R.ux(i) * sc + ox),
      Float64Array.from({ length: r.h }, (_, j) => R.uy(j) * sc + oy), seed, 3, new Float64Array(r.w * r.h));
    const nx = field(0, 0, seed), ny = field(31.7, 11.3, seed + 1);
    let k = 0; // R.warp visits the pixels row by row
    return R.warp(r, (x, y, o) => {
      const s = w(x, y);
      o[0] = x - (nx[k] - 0.5) * 2 * P.ax * s; o[1] = y - (ny[k] - 0.5) * 2 * P.ay * s; k++; return o;
    });
  },
});

I18N.add({
  "Maske": "Mask",
  "Verschiebt Pixel anhand einer Map (Graustufen, 0.5 = keine Bewegung). Ohne Map wird internes Noise benutzt. Die Maske (3. Eingang) steuert die Stärke pro Pixel: weiß = volle Verschiebung, schwarz = keine.": "Moves pixels according to a map (grayscale, 0.5 = no movement). Without a map, internal noise is used. The mask (3rd input) controls the amount per pixel: white = full displacement, black = none.",
  "Stärke X": "Amount X",
  "Stärke Y": "Amount Y",
  "Noise-Frequenz (ohne Map)": "Noise frequency (no map)",
});
});
