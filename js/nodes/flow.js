'use strict';
// Fließen / Flow (Distort) – TypoMash node plugin. See README.md in this folder.
// The second input is read as a height map: where it has ink there is a valley, where it is
// empty a mountain ("Invertieren" swaps that). The ink
// of the first input behaves like a liquid on it: it runs downhill, gathers in the valleys and
// fills them up. "Weite" is how far it runs, "Tintenmenge" how much ink there is.

shared(() => {
  // The simulation runs on a grid of half the raster resolution (2 × 2 pixels per cell): ink
  // is soft anyway and it keeps the many iterations affordable.
  const S = 2;
  const DEPTH = 0.02;              // how much one unit of ink raises the surface (height 0…1)
  const fields = new WeakMap();    // height raster -> Map(key -> Float32Array height per cell)

  // smoothed height map on the coarse grid, cached per mask raster. The mask's cell is stretched
  // to the glyph's advance width (sources like Noise or Gradient have their own width).
  function terrain(m, valleyDark, smooth, adv) {
    let byKey = fields.get(m);
    if (!byKey) { byKey = new Map(); fields.set(m, byKey); }
    const sx = m.adv > 0 && adv > 0 ? m.adv / adv : 1, key = valleyDark + '|' + smooth + '|' + sx;
    if (byKey.has(key)) return byKey.get(key);
    const w = m.w, h = m.h;
    // ink (1) = valley: the height is 1 − value (inverted: the value itself)
    const hr = { w, h, d: new Float32Array(w * h), adv: m.adv };
    // stretched only sideways, so the source column and its weights are the same in every row
    const col = new Int32Array(w), a = new Float64Array(w), b = new Float64Array(w);
    for (let i = 0; i < w; i++) {
      const x = sx === 1 ? i : R.px(R.ux(i) * sx), c = Math.floor(x), t = x - c;
      col[i] = G.clamp(c, 0, w - 2);
      if (c === w - 1) b[i] = 1 - t;                                    // last column: nothing to its right
      else if (c === -1) a[i] = t;                                      // first column: nothing to its left
      else if (c >= 0 && c < w) { a[i] = 1 - t; b[i] = t; }
    }
    for (let j = 0, k = 0; j < h; j++) for (let i = 0; i < w; i++, k++) {
      const q = j * w + col[i], v = m.d[q] * a[i] + m.d[q + 1] * b[i];
      hr.d[k] = valleyDark ? 1 - v : v;
    }
    const Hf = smooth > 0 ? R.blur(hr, smooth / R.res, smooth / R.res).d : hr.d;
    const T = down(Hf, w, h);
    byKey.set(key, T);
    return T;
  }

  // average 2 × 2 pixels into one cell
  function down(src, w, h) {
    const W = Math.ceil(w / S), Hh = Math.ceil(h / S), o = new Float32Array(W * Hh);
    for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
      let sum = 0, n = 0;
      for (let b = 0; b < S; b++) for (let a = 0; a < S; a++) {
        const x = i * S + a, y = j * S + b;
        if (x < w && y < h) { sum += src[y * w + x]; n++; }
      }
      o[j * W + i] = n ? sum / n : 0;
    }
    return o;
  }

  // Ink as a liquid on the terrain: in every round each cell passes ink to its lower neighbours
  // (lower = terrain + ink already lying there), at most so much that the two surfaces level out.
  // So ink runs down the slopes, gathers in the valleys and fills them up from the bottom.
  function simulate(T, wat, W, Hh, rounds) {
    let a = new Float32Array(wat), b = new Float32Array(wat.length);
    // only the area that holds ink is computed; it grows by at most one cell per round
    let { i0, i1, j0, j1 } = R.bbox({ d: wat, w: W, h: Hh }) || { i0: 0, i1: -1, j0: 0, j1: -1 };
    for (let it = 0; it < rounds; it++) {
      b.set(a);
      for (let j = j0; j <= j1; j++) for (let i = i0, k = j * W + i0; i <= i1; i++, k++) {
        const wk = a[k];
        if (wk < 1e-5) continue;
        const sk = T[k] + wk * DEPTH;
        // how far the surface of each neighbour (left, right, above, below) lies below this one
        let l = 0, r = 0, u = 0, d = 0;
        if (i > 0) { l = sk - T[k - 1] - a[k - 1] * DEPTH; if (!(l > 0)) l = 0; }
        if (i < W - 1) { r = sk - T[k + 1] - a[k + 1] * DEPTH; if (!(r > 0)) r = 0; }
        if (j > 0) { u = sk - T[k - W] - a[k - W] * DEPTH; if (!(u > 0)) u = 0; }
        if (j < Hh - 1) { d = sk - T[k + W] - a[k + W] * DEPTH; if (!(d > 0)) d = 0; }
        const sum = l + r + u + d;
        if (sum === 0) continue;
        const m1 = l > r ? l : r, m2 = u > d ? u : d, lim = ((m1 > m2 ? m1 : m2) / DEPTH) * 0.25;
        const mv = wk < lim ? wk : lim;
        if (l) b[k - 1] += (mv * l) / sum;
        if (r) b[k + 1] += (mv * r) / sum;
        if (u) b[k - W] += (mv * u) / sum;
        if (d) b[k + W] += (mv * d) / sum;
        b[k] -= mv;
      }
      const t = a; a = b; b = t;
      if (i0 > 0) i0--; if (i1 < W - 1) i1++; if (j0 > 0) j0--; if (j1 < Hh - 1) j1++;
    }
    return a;
  }

  registerNode('flow', {
    label: 'Fließen', cat: 'Distort', inputs: ['in', 'Höhe'],
    desc: 'Der zweite Eingang (Höhe) wird als Höhenprofil gelesen: Wo er Tinte hat, liegt ein Tal, wo er leer ist, ein Berg. „Invertieren“ dreht das um. Die Tinte des ersten Eingangs verhält sich wie eine Flüssigkeit: Sie fließt bergab, sammelt sich in den Tälern und füllt sie auf. ' +
      '„Weite“ begrenzt, wie weit sie fließt, „Tintenmenge“ bestimmt, wie viel Tinte jedes Pixel mitbringt: mit mehr Tinte laufen die Täler weiter voll. „Glättung“ macht das Gelände weicher, die Läufe werden ruhiger. Ohne Höhe bleibt das Bild unverändert.',
    params: [
      PS.f('dist', 'Weite', 0, 1500, 80, 1),
      PS.f('amount', 'Tintenmenge', 0, 5, 1, 0.01),
      PS.b('invert', 'Invertieren', false),
      PS.f('smooth', 'Glättung', 0, 200, 30, 1),
    ],
    // older patches had a choice "Tal ist: dunkel / hell"; "hell" is the inverted height
    migrate(values, params) {
      const v = values.valley;
      if (v !== undefined && values.invert === undefined) params.invert.v = (v && typeof v === 'object' ? v.v : v) === 'hell';
    },
    process(ch, P, inp) {
      const r = inp(0, ch); if (!r) return null;
      const m = inp(1, ch);
      if (!m || P.dist <= 0 || P.amount <= 0) return r;
      const w = r.w, h = r.h, W = Math.ceil(w / S), Hh = Math.ceil(h / S);
      const T = terrain(m, !P.invert, P.smooth, r.adv);
      const wat = down(r.d, w, h);
      for (let k = 0; k < wat.length; k++) wat[k] *= P.amount;
      // on a slope ink moves about half a cell per round
      const res = simulate(T, wat, W, Hh, Math.max(1, Math.round((2 * P.dist) / (R.res * S))));
      // back to full resolution (bilinear between cell centres)
      const o = R.like(r), g = { w: W, h: Hh, d: res }, ink = R.bbox(g);
      if (!ink) return o;
      const i0 = Math.max(0, (ink.i0 - 1) * S), i1 = Math.min(w, (ink.i1 + 2) * S), j1 = Math.min(h, (ink.j1 + 2) * S);
      for (let j = Math.max(0, (ink.j0 - 1) * S); j < j1; j++) for (let i = i0; i < i1; i++) {
        const v = R.sample(g, (i + 0.5) / S - 0.5, (j + 0.5) / S - 0.5);
        o.d[j * w + i] = v > 1 ? 1 : v;
      }
      return o;
    },
  });

  I18N.add({
    'Fließen': 'Flow', 'Höhe': 'Height',
    'Der zweite Eingang (Höhe) wird als Höhenprofil gelesen: Wo er Tinte hat, liegt ein Tal, wo er leer ist, ein Berg. „Invertieren“ dreht das um. Die Tinte des ersten Eingangs verhält sich wie eine Flüssigkeit: Sie fließt bergab, sammelt sich in den Tälern und füllt sie auf. „Weite“ begrenzt, wie weit sie fließt, „Tintenmenge“ bestimmt, wie viel Tinte jedes Pixel mitbringt: mit mehr Tinte laufen die Täler weiter voll. „Glättung“ macht das Gelände weicher, die Läufe werden ruhiger. Ohne Höhe bleibt das Bild unverändert.':
      'The second input (height) is read as a height map: where it has ink there is a valley, where it is empty a mountain. "Invert" swaps that. The ink of the first input behaves like a liquid: it runs downhill, gathers in the valleys and fills them up. "Distance" limits how far it runs, "Ink amount" is how much ink every pixel carries: with more ink the valleys fill up further. "Smoothing" softens the terrain, so the runs get calmer. Without a height input the image stays unchanged.',
    'Weite': 'Distance', 'Tintenmenge': 'Ink amount', 'Invertieren': 'Invert', 'Glättung': 'Smoothing',
  });
});
