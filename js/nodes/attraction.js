'use strict';
// Attraction (Distort) – TypoMash node plugin. See README.md in this folder.
// The ink of the second input is mass. It forms a gravity field, and the ink of the first input
// is pulled along that field. The field is summed on a coarse grid (every field cell attracts
// every grid point), then interpolated per pixel. The pull is traced in several small steps, so
// pixels follow curved paths towards the masses instead of jumping in a straight line.

shared(() => {
  const N = 40;                   // field grid N × N over the raster area
  const fields = new WeakMap();   // field raster -> Map(key -> { fx, fy, max })

  function field(m, falloff, soft, range) {
    let byKey = fields.get(m);
    if (!byKey) { byKey = new Map(); fields.set(m, byKey); }
    const key = falloff + '|' + soft + '|' + range;
    if (byKey.has(key)) return byKey.get(key);

    // 1. mass per coarse cell (centre of each cell in font units)
    const cell = R.SPAN / N, mass = new Float32Array(N * N), cxs = new Float32Array(N), cys = new Float32Array(N);
    for (let i = 0; i < N; i++) { cxs[i] = R.X0 + (i + 0.5) * cell; cys[i] = R.Y1 - (i + 0.5) * cell; }
    const cellOf = Int32Array.from({ length: Math.max(m.w, m.h) }, (_, i) => Math.min(N - 1, Math.floor(((i + 0.5) * R.res) / cell)));
    for (let j = 0, q = 0; j < m.h; j++) {
      const row = cellOf[j] * N;
      for (let i = 0; i < m.w; i++, q++) { const v = m.d[q]; if (v > 0.01) mass[row + cellOf[i]] += v; }
    }
    const empty = !mass.some(v => v > 0);

    // 2. force at every grid point: sum of mass * d / (|d|² + soft²)^((falloff+1)/2),
    //    faded out smoothly towards `range`. Fade and distance term depend only on how many
    //    cells apart the two are, so they are computed once per cell offset.
    const fx = new Float32Array(N * N), fy = new Float32Array(N * N), e = (falloff + 1) / 2, s2 = soft * soft, R2 = range * range;
    const fade = new Float64Array(N * N), dist = new Float64Array(N * N);
    for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) {
      const dx = a * cell, dy = b * cell, d2 = dx * dx + dy * dy;
      fade[b * N + a] = d2 >= R2 ? 0 : 1 - d2 / R2;   // range: masses further away don't pull
      dist[b * N + a] = Math.pow(d2 + s2, e);
    }
    const reach = Math.min(N, Math.ceil(range / cell));
    let max = 0, maxX = 0, maxY = 0;
    for (let gj = 0; gj < N; gj++) for (let gi = 0; gi < N; gi++) {
      const x = cxs[gi], y = cys[gj];
      let ax = 0, ay = 0;
      const a0 = Math.max(0, gi - reach), a1 = Math.min(N - 1, gi + reach), b1 = Math.min(N - 1, gj + reach);
      for (let kj = Math.max(0, gj - reach); kj <= b1; kj++) for (let ki = a0; ki <= a1; ki++) {
        const ms = mass[kj * N + ki];
        if (ms === 0) continue;
        const q = (kj > gj ? kj - gj : gj - kj) * N + (ki > gi ? ki - gi : gi - ki), t = fade[q];
        if (t === 0) continue;
        const f = ms * t * t / dist[q];
        ax += (cxs[ki] - x) * f; ay += (cys[kj] - y) * f;
      }
      const g = gj * N + gi;
      fx[g] = ax; fy[g] = ay;
      maxX = Math.max(maxX, Math.abs(ax)); maxY = Math.max(maxY, Math.abs(ay));
      // normalise on the glyph area only: at the raster border all mass lies on one side,
      // and that edge pull would otherwise dwarf the field where the letters are
      if (x > -100 && x < 1100 && y > -300 && y < 1000) { const l = Math.hypot(ax, ay); if (l > max) max = l; }
    }
    const res = { fx, fy, max, maxX, maxY, empty };
    byKey.set(key, res);
    return res;
  }

  // bilinear field lookup in font units
  const CELL = R.SPAN / N, LAST = N - 1.001;
  function at(F, x, y, o) {
    let gx = (x - R.X0) / CELL - 0.5, gy = (R.Y1 - y) / CELL - 0.5;
    gx = gx < 0 ? 0 : gx > LAST ? LAST : gx;
    gy = gy < 0 ? 0 : gy > LAST ? LAST : gy;
    const i = gx | 0, j = gy | 0, tx = gx - i, ty = gy - j, sx = 1 - tx, sy = 1 - ty, k = j * N + i, { fx, fy } = F;
    o[0] = (fx[k] * sx + fx[k + 1] * tx) * sy + (fx[k + N] * sx + fx[k + N + 1] * tx) * ty;
    o[1] = (fy[k] * sx + fy[k + 1] * tx) * sy + (fy[k + N] * sx + fy[k + N + 1] * tx) * ty;
  }

  registerNode('attraction', {
    label: 'Attraction', cat: 'Distort', inputs: ['in', 'Feld'],
    desc: 'Die dunklen Pixel des zweiten Eingangs (Feld) wirken wie Massen und ziehen die Pixel des ersten Eingangs an, ' +
      'wie Himmelskörper in einem Gravitationsfeld. Negative Anziehung stößt ab. Ohne Feld bleibt das Bild unverändert.',
    params: [
      PS.f('pull', 'Anziehung', -300, 300, 80, 1),
      PS.f('falloff', 'Abfall (1 = weit, 3 = nah)', 0.5, 3, 2, 0.01),
      PS.f('range', 'Reichweite', 50, 1600, 250, 1),
      PS.f('soft', 'Weichheit', 10, 400, 80, 1),
      PS.i('steps', 'Schritte', 1, 12, 6),
    ],
    process(ch, P, inp) {
      const r = inp(0, ch); if (!r) return null;
      const m = inp(1, ch);
      if (!m || !P.pull) return r;
      const F = field(m, P.falloff, P.soft, P.range);
      if (F.empty || !F.max) return r;
      // normalised so the strongest point of the field moves pixels by `pull` font units
      const n = Math.max(1, Math.round(P.steps)), k = P.pull / F.max / n, v = [0, 0];
      // ink moves at most by the strongest pull, so pixels further away from it stay empty
      const ink = R.bbox(r); if (!ink) return R.like(r);
      const mx = F.maxX * Math.abs(k) * n + 2 * R.res, my = F.maxY * Math.abs(k) * n + 2 * R.res;
      const x0 = R.ux(ink.i0) - mx, x1 = R.ux(ink.i1) + mx, y0 = R.uy(ink.j1) - my, y1 = R.uy(ink.j0) + my;
      return R.warp(r, (x, y, o) => {
        if (x < x0 || x > x1 || y < y0 || y > y1) return null;
        // trace backwards: the ink that arrives here came from further away from the masses
        for (let s = 0; s < n; s++) { at(F, x, y, v); x -= v[0] * k; y -= v[1] * k; }
        o[0] = x; o[1] = y; return o;
      });
    },
  });

  I18N.add({
    'Feld': 'Field',
    'Die dunklen Pixel des zweiten Eingangs (Feld) wirken wie Massen und ziehen die Pixel des ersten Eingangs an, wie Himmelskörper in einem Gravitationsfeld. Negative Anziehung stößt ab. Ohne Feld bleibt das Bild unverändert.':
      'The dark pixels of the second input (field) act as masses and attract the pixels of the first input, like celestial bodies in a gravitational field. Negative attraction repels. Without a field the image stays unchanged.',
    'Anziehung': 'Attraction', 'Abfall (1 = weit, 3 = nah)': 'Falloff (1 = far, 3 = near)',
    'Reichweite': 'Range', 'Weichheit': 'Softness', 'Schritte': 'Steps',
  });
});
