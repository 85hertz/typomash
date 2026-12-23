'use strict';
// Image (Source) – TypoMash node plugin. See README.md in this folder.
// Brings a PNG, JPG or SVG in as a greyscale image. Every glyph gets the same picture, placed in
// its cell (advance width × ascender…descender). Use it as a source, a mask or a Displace map,
// or repeat it with Tiles.

shared(() => {
// greyscale value per texel (0 … 1), cached per image and value mode
const imageValues = new Map();
function imageValueGrid(key, px, mode) {
  const ck = key + '|' + mode;
  if (imageValues.has(ck)) return imageValues.get(ck);
  const n = px.w * px.h, v = new Float32Array(n), d = px.d;
  for (let k = 0, q = 0; k < n; k++, q += 4) {
    const a = d[q + 3] / 255, lum = (0.2126 * d[q] + 0.7152 * d[q + 1] + 0.0722 * d[q + 2]) / 255;
    v[k] = mode === 'Deckkraft' ? a : mode === 'Helligkeit' ? lum * a : (1 - lum) * a;
  }
  imageValues.set(ck, v);
  return v;
}

registerNode('image', {
  label: 'Image', cat: 'Source', inputs: [], noMod: true,
  desc: 'Lädt ein PNG, JPG oder SVG als Graustufenbild. Jede Glyphe bekommt dasselbe Bild in ihrer Zelle (Breite × Ober- bis Unterlänge) – als Quelle, Maske oder Map, oder gekachelt mit Tiles. „Tinte“: dunkle, deckende Stellen werden zu Schrift (schwarzes Logo auf Weiß oder Transparent); „Helligkeit“: helle Stellen; „Deckkraft“: alles, was nicht transparent ist.',
  params: [
    { id: 'file', label: 'Bild', type: 'file', def: '', accept: '.png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml' },
    PS.sel('value', 'Wert', ['Tinte', 'Helligkeit', 'Deckkraft'], 'Tinte'),
    PS.b('invert', 'Invertieren', false),
    PS.sel('fit', 'Einpassen', ['einpassen', 'füllen', 'strecken'], 'einpassen'),
    PS.f('width', 'Breite (Laufweite)', 100, 1500, 600, 1),
    PS.f('scale', 'Skalierung', 0.1, 5, 1, 0.01),
    PS.f('offX', 'Versatz X', -1000, 1000, 0, 1),
    PS.f('offY', 'Versatz Y', -1000, 1000, 0, 1),
  ],
  process(ch, P, inp, env, node) {
    const px = assetImage(P.file);
    if (!px) return null;
    const m = env.metrics;
    // same picture for every glyph: compute once per setting
    const ck = [P.file, P.value, P.invert, P.fit, P.width, P.scale, P.offX, P.offY, R.res, m.asc, m.desc].join('|');
    if (node.state.img && node.state.img.key === ck) return node.state.img.r;

    const vals = imageValueGrid(P.file, px, P.value);
    const cw = P.width, chh = m.asc - m.desc;
    let s = P.fit === 'füllen' ? Math.max(cw / px.w, chh / px.h) : Math.min(cw / px.w, chh / px.h);
    let sx = s, sy = s;
    if (P.fit === 'strecken') { sx = cw / px.w; sy = chh / px.h; }
    sx *= P.scale; sy *= P.scale;
    const iw = px.w * sx, ih = px.h * sy;                     // image size in font units
    const left = (cw - iw) / 2 + P.offX, top = m.asc - (chh - ih) / 2 + P.offY;
    const W = px.w, H = px.h;
    const r = R.fromCell((x, y) => {
      const u = (x - left) / sx - 0.5, v = (top - y) / sy - 0.5; // texel coordinates
      if (u < -0.5 || v < -0.5 || u > W - 0.5 || v > H - 0.5) return 0;
      const i0 = Math.max(0, Math.min(W - 1, Math.floor(u))), j0 = Math.max(0, Math.min(H - 1, Math.floor(v)));
      const i1 = Math.min(W - 1, i0 + 1), j1 = Math.min(H - 1, j0 + 1);
      const fu = Math.max(0, Math.min(1, u - i0)), fv = Math.max(0, Math.min(1, v - j0));
      const a = vals[j0 * W + i0] + (vals[j0 * W + i1] - vals[j0 * W + i0]) * fu;
      const b = vals[j1 * W + i0] + (vals[j1 * W + i1] - vals[j1 * W + i0]) * fu;
      const val = a + (b - a) * fv;
      return P.invert ? 1 - val : val;
    }, cw, m);
    node.state.img = { key: ck, r };
    return r;
  },
});

I18N.add({
  'Lädt ein PNG, JPG oder SVG als Graustufenbild. Jede Glyphe bekommt dasselbe Bild in ihrer Zelle (Breite × Ober- bis Unterlänge) – als Quelle, Maske oder Map, oder gekachelt mit Tiles. „Tinte“: dunkle, deckende Stellen werden zu Schrift (schwarzes Logo auf Weiß oder Transparent); „Helligkeit“: helle Stellen; „Deckkraft“: alles, was nicht transparent ist.':
    'Loads a PNG, JPG or SVG as a greyscale image. Every glyph gets the same picture in its cell (width × ascender to descender) – as a source, mask or map, or repeated with Tiles. "Ink": dark, opaque areas become type (a black logo on white or transparent); "Brightness": bright areas; "Opacity": everything that is not transparent.',
  'Bild': 'Image',
  'Wert': 'Value',
  'Tinte': 'Ink',
  'Helligkeit': 'Brightness',
  'Deckkraft': 'Opacity',
  'Invertieren': 'Invert',
  'Einpassen': 'Fit',
  'einpassen': 'contain',
  'füllen': 'cover',
  'strecken': 'stretch',
  'Breite (Laufweite)': 'Width (advance)',
  'Skalierung': 'Scale',
  'Versatz X': 'Offset X',
  'Versatz Y': 'Offset Y',
});
});
