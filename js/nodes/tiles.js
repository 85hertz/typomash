'use strict';
// Tiles (Glyph) – TypoMash node plugin. See README.md in this folder.
// Repeats its inputs as a grid of tiles inside the glyph cell. Any number of inputs can be
// connected (a new free input appears after the last connected one). The tiles cycle through
// the inputs in order – or, with a mask connected, the mask value at each tile's centre picks the
// input (dark = first input … bright = last), e.g. a Noise node for a random mix.

shared(() => {
registerNode('tiles', {
  label: 'Tiles', cat: 'Glyph',
  varInputs: { label: 'in', min: 2, max: 12 },   // ports 0 … k-1
  inputs: ['Maske'],                              // port 100
  desc: 'Kachelt die Eingänge im Glyphenfeld: Wiederholungen X × Y. Beliebig viele Eingänge – es erscheint immer ein freier Eingang nach dem letzten verbundenen. Die Kacheln laufen der Reihe nach durch die Eingänge (zeilenweise, spaltenweise oder zufällig). Ist eine Maske angeschlossen (z. B. Noise), wählt ihr Wert in der Kachelmitte den Eingang: dunkel = erster … hell = letzter. Die Laufweite kommt vom ersten Eingang.',
  params: [
    PS.i('nx', 'Wiederholungen X', 1, 32, 3),
    PS.i('ny', 'Wiederholungen Y', 1, 32, 3),
    PS.sel('order', 'Reihenfolge (ohne Maske)', ['zeilenweise', 'spaltenweise', 'zufällig'], 'zeilenweise'),
    PS.i('glyphShift', 'Versatz pro Glyph', 0, 16, 0),
    PS.f('rowShift', 'Reihenversatz', 0, 1, 0, 0.01),
    PS.f('gap', 'Abstand X (negativ = überlappen)', -400, 400, 0, 1),
    PS.f('gapY', 'Abstand Y (negativ = überlappen)', -400, 400, 0, 1),
    PS.seed(),
  ],
  process(ch, P, inp, env) {
    const ports = inp.ports.filter(p => p < 100);
    if (!ports.length) return null;
    const srcs = ports.map(p => inp(p, ch));
    const first = srcs.find(r => r);
    if (!first) return null;
    const mask = inp(100, ch);
    const m = env.metrics, A = first.adv, H = m.asc - m.desc;
    const nx = Math.max(1, Math.round(P.nx)), ny = Math.max(1, Math.round(P.ny)), cnt = srcs.length;
    const tw = A / nx, th = H / ny;
    // tile size = grid step minus the gap; a negative gap makes tiles bigger than the step → overlap
    const sw = tw - P.gap, sh = th - P.gapY;
    if (sw <= 0 || sh <= 0) return R.like(first, A);
    const gi = Math.max(0, env.charset.indexOf(ch)), start = gi * Math.round(P.glyphShift), seed = Math.round(P.seed);

    // which input fills tile (i, j) – memoised per tile
    const memo = new Map();
    const pick = (i, j) => {
      const key = i * 4096 + j;
      let k = memo.get(key);
      if (k !== undefined) return k;
      if (mask) {
        const cx = (i + 0.5 - j * P.rowShift) * tw, cy = m.asc - (j + 0.5) * th;
        // tile centre mapped proportionally into the mask's own cell (its advance may differ)
        const mx = mask.adv > 0 ? (cx / A) * mask.adv : cx;
        k = Math.min(cnt - 1, Math.max(0, Math.floor(R.sampleU(mask, mx, cy) * cnt)));
      } else {
        const n = P.order === 'spaltenweise' ? i * ny + j : P.order === 'zufällig' ? G.hash(seed, i, j, gi) % 1009 : j * nx + i;
        k = (((n + start) % cnt) + cnt) % cnt;
      }
      memo.set(key, k);
      return k;
    };

    // tile (i, j) is centred at ((i + .5 − j·rowShift)·tw, asc − (j + .5)·th) and is sw × sh big.
    // With overlap a pixel lies in several tiles: the brightest value wins.
    const hx = sw / 2 / tw, hy = sh / 2 / th;
    return R.fromCell((x, y) => {
      const vc = (m.asc - y) / th - 0.5;
      const j0 = Math.max(0, Math.ceil(vc - hy)), j1 = Math.min(ny - 1, Math.floor(vc + hy));
      let best = 0;
      for (let j = j0; j <= j1; j++) {
        const uc = x / tw + j * P.rowShift - 0.5;
        const fy = (vc - j + hy) / (2 * hy);                    // 0 = tile top … 1 = bottom
        for (let i = Math.ceil(uc - hx), i1 = Math.floor(uc + hx); i <= i1; i++) {
          const r = srcs[pick(i, j)];
          if (!r) continue;
          const fx = (uc - i + hx) / (2 * hx);                  // 0 = tile left … 1 = right
          // the tile shows the source's whole cell (its advance × ascender … descender), scaled
          const val = R.sampleU(r, fx * r.adv, m.asc - fy * H);
          if (val > best) best = val;
        }
      }
      return best;
    }, A, m);
  },
});

I18N.add({
  'Kachelt die Eingänge im Glyphenfeld: Wiederholungen X × Y. Beliebig viele Eingänge – es erscheint immer ein freier Eingang nach dem letzten verbundenen. Die Kacheln laufen der Reihe nach durch die Eingänge (zeilenweise, spaltenweise oder zufällig). Ist eine Maske angeschlossen (z. B. Noise), wählt ihr Wert in der Kachelmitte den Eingang: dunkel = erster … hell = letzter. Die Laufweite kommt vom ersten Eingang.':
    'Tiles the inputs inside the glyph cell: repetitions X × Y. Any number of inputs – a free input always appears after the last connected one. The tiles cycle through the inputs in order (by row, by column or random). With a mask connected (e.g. Noise), its value at each tile centre picks the input: dark = first … bright = last. The advance width comes from the first input.',
  'Maske': 'Mask',
  'Wiederholungen X': 'Repeats X',
  'Wiederholungen Y': 'Repeats Y',
  'Reihenfolge (ohne Maske)': 'Order (no mask)',
  'zeilenweise': 'by row',
  'spaltenweise': 'by column',
  'zufällig': 'random',
  'Versatz pro Glyph': 'Shift per glyph',
  'Reihenversatz': 'Row offset',
  'Abstand X (negativ = überlappen)': 'Gap X (negative = overlap)',
  'Abstand Y (negativ = überlappen)': 'Gap Y (negative = overlap)',
});
});
