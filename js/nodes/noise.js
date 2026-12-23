'use strict';
// Noise (Source) – TypoMash node plugin. See README.md in this folder.

shared(() => {
// where the glyph's pattern lies in the noise: noise position = font units * k + offset
function noiseSetup(P, ch, env) {
  const idx = env.charset.indexOf(ch);
  const k = idx >= 0 ? idx : ch.codePointAt(0);
  const sc = P.scale / 1000;
  return {
    ox: k * P.spread + P.drift * 0.7, oy: P.drift,
    // X/Y scale stretch the pattern (2 = twice as wide / tall); 1/1 = the original look
    kx: sc / (P.sx || 1), ky: sc / (P.sy || 1),
    oct: Math.round(P.octaves), seed: Math.round(P.seed) * 7919, algo: P.algo || 'value',
  };
}
const noiseTone = (v, P) => clamp01((v - 0.5) * P.contrast + 0.5 + (P.bright || 0));

registerNode('noise', {
  label: 'Noise', cat: 'Source', inputs: [], noMod: true,
  desc: 'Graustufen-Noise mit mehreren Algorithmen (Value, Perlin, Simplex, Zellen/Worley, Ridged, Turbulenz, Domain-Warp, Weiß). Skalierung X/Y streckt das Muster (2 = doppelt so breit bzw. hoch). Als Bild mischbar (z.B. Maske für Blend, Map für Displace) und über den N-Knopf als Modulationsquelle pro Glyph.',
  params: [
    PS.sel('algo', 'Algorithmus', NZ.ALGOS, 'value'),
    PS.f('scale', 'Frequenz', 0.2, 30, 4, 0.01),
    PS.f('sx', 'Skalierung X', 0.05, 10, 1, 0.01),
    PS.f('sy', 'Skalierung Y', 0.05, 10, 1, 0.01),
    PS.i('octaves', 'Oktaven', 1, 6, 3),
    PS.f('contrast', 'Kontrast', 0.1, 6, 1.5, 0.01),
    PS.f('bright', 'Helligkeit', -1, 1, 0, 0.01),
    PS.f('spread', 'Streuung pro Glyph', 0, 5, 0.73, 0.01),
    PS.f('drift', 'Drift', 0, 50, 0, 0.01),
    PS.f('width', 'Breite (Laufweite)', 100, 1500, 600, 1),
    PS.seed(),
  ],
  process(ch, P, inp, env) {
    const N = noiseSetup(P, ch, env), o = R.empty(P.width), c = R.cellRange(P.width, env.metrics);
    const xs = new Float64Array(c.i1 - c.i0), ys = new Float64Array(c.j1 - c.j0);
    for (let i = 0; i < xs.length; i++) xs[i] = R.ux(c.i0 + i) * N.kx + N.ox;
    for (let j = 0; j < ys.length; j++) ys[j] = R.uy(c.j0 + j) * N.ky + N.oy;
    const v = NZ.grid(N.algo, xs, ys, N.seed, N.oct);
    for (let j = c.j0, k = 0; j < c.j1; j++) for (let i = c.i0; i < c.i1; i++, k++) o.d[j * o.w + i] = noiseTone(v[k], P);
    return o;
  },
  sample(ch, P, env) {
    const N = noiseSetup(P, ch, env);
    return noiseTone(NZ.fbm(N.algo, P.width / 2 * N.kx + N.ox, pivotY(env) * N.ky + N.oy, N.seed, N.oct), P);
  },
});

I18N.add({
  "Graustufen-Noise mit mehreren Algorithmen (Value, Perlin, Simplex, Zellen/Worley, Ridged, Turbulenz, Domain-Warp, Weiß). Skalierung X/Y streckt das Muster (2 = doppelt so breit bzw. hoch). Als Bild mischbar (z.B. Maske für Blend, Map für Displace) und über den N-Knopf als Modulationsquelle pro Glyph.": "Grayscale noise with several algorithms (value, Perlin, simplex, cells/Worley, ridged, turbulence, domain warp, white). Scale X/Y stretches the pattern (2 = twice as wide or tall). Can be mixed as an image (e.g. mask for Blend, map for Displace) and used via the N button as a per-glyph modulation source.",
  "Frequenz": "Frequency",
  "Algorithmus": "Algorithm",
  "Skalierung X": "Scale X",
  "Skalierung Y": "Scale Y",
  "Oktaven": "Octaves",
  "Kontrast": "Contrast",
  "Helligkeit": "Brightness",
  "Streuung pro Glyph": "Spread per glyph",
  "Breite (Laufweite)": "Width (advance)",
});
I18N.add(NZ.EN);
});
