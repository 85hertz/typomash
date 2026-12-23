'use strict';
// Swirl (Distort) – TypoMash node plugin. See README.md in this folder.
//
// Modes:
//   lokal: Richtung  The image flows along the curl of a control field f (v = (∂f/∂y, −∂f/∂x)),
//                    f = mask, or internal noise without a mask. The flow circles every dark spot
//                    clockwise and every bright spot counter-clockwise: each region becomes its
//                    own little vortex. Integrated in steps → spirals.
//   lokal: Stärke    The vortices always come from the internal noise; the mask scales the
//                    flow per pixel (white = full strength, black = still). Direction = sign of
//                    the strength parameter.
//   zentrum          Classic swirl around the glyph centre. The angle falls off with the distance
//                    (stronger inside → spiral); the direction comes from f per pixel
//                    (dark = clockwise, bright = counter-clockwise, 50 % grey = still).
shared(() => {
const SWIRL_MODES = ['lokal: Richtung', 'lokal: Stärke', 'zentrum'];

// control field on the raster grid (Float32Array w*h), values 0..1
function swirlMask(r, m) {
  if (m.w === r.w && m.h === r.h) return m.d;
  const f = new Float32Array(r.w * r.h);
  for (let j = 0, k = 0; j < r.h; j++) for (let i = 0; i < r.w; i++, k++) f[k] = R.sampleU(m, R.ux(i), R.uy(j));
  return f;
}
function swirlNoise(r, P, ch, env) {
  const idx = env.charset.indexOf(ch), g = (idx >= 0 ? idx : ch.codePointAt(0)) * P.spread;
  const sc = P.scale / 1000, seed = Math.round(P.seed) * 7919;
  const xs = new Float64Array(r.w), ys = new Float64Array(r.h);
  for (let i = 0; i < r.w; i++) xs[i] = R.ux(i) * sc + g;
  for (let j = 0; j < r.h; j++) ys[j] = R.uy(j) * sc + g * 0.37;
  const f = new Float32Array(r.w * r.h), v = NZ.grid(P.algo || 'value', xs, ys, seed, 3);
  for (let k = 0; k < f.length; k++) f[k] = v[k];
  return f;
}

function swirlLocal(r, f, P, wgt) {
  const { w, h } = r, res = R.res, o = R.like(r), ink = R.bbox(r);
  if (!ink) return o;
  // velocity in pixels per unit time; |∇f| = 1/250 units moves `amount` font units
  const K = (250 * P.amount) / res / (2 * res);
  const vel = new Float32Array(w * h * 2);  // x and y velocity side by side
  let maxX = 0, maxY = 0;
  for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
    const k = j * w + i;
    const fx = f[k + 1] - f[k - 1];        // ∂f/∂x (units → right)
    const fy = f[k - w] - f[k + w];        // ∂f/∂y (units → up; rows go down)
    // curl flow in units (fy, −fx); in pixel space the y axis flips
    const s = wgt ? K * (wgt[k] < 0 ? 0 : wgt[k] > 1 ? 1 : wgt[k]) : K;   // mask = strength
    const vx = fy * s, vy = fx * s;
    vel[k * 2] = vx; vel[k * 2 + 1] = vy;
    if (vx > maxX) maxX = vx; else if (-vx > maxX) maxX = -vx;
    if (vy > maxY) maxY = vy; else if (-vy > maxY) maxY = -vy;
  }
  const steps = Math.max(4, Math.min(24, Math.ceil(Math.abs(P.amount) / 40))), dt = 1 / steps, half = 0.5 * dt;
  // ink moves at most by the highest velocity, so pixels further away from it stay empty
  const i0 = Math.max(0, Math.floor(ink.i0 - maxX) - 2), i1 = Math.min(w - 1, Math.ceil(ink.i1 + maxX) + 2);
  const j0 = Math.max(0, Math.floor(ink.j0 - maxY) - 2), j1 = Math.min(h - 1, Math.ceil(ink.j1 + maxY) + 2);
  const xm = w - 1.001, ym = h - 1.001, w2 = w * 2;
  // Trace back along the flow (midpoint method) to find where each pixel's ink came from. A whole
  // row takes each step together (faster than pixel by pixel, the processor can overlap them).
  // Each half step reads both velocities bilinearly at one position, clamped to the border.
  const n = Math.max(0, i1 - i0 + 1), X = new Float64Array(n), Y = new Float64Array(n), act = new Int32Array(n);
  for (let j = j0; j <= j1; j++) {
    let cnt = n;
    for (let c = 0; c < n; c++) { X[c] = i0 + c; Y[c] = j; act[c] = c; }
    for (let s = 0; s < steps && cnt; s++) {
      let kept = 0;
      for (let e = 0; e < cnt; e++) {
        const c = act[e], x = X[c], y = Y[c];
        let cx = x < 0 ? 0 : x > xm ? xm : x, cy = y < 0 ? 0 : y > ym ? ym : y;
        let a = cx | 0, b = cy | 0, u = cx - a, v = cy - b, u1 = 1 - u, v1 = 1 - v, p = b * w2 + a * 2, q = p + w2;
        const mx = x - half * ((vel[p] * u1 + vel[p + 2] * u) * v1 + (vel[q] * u1 + vel[q + 2] * u) * v);
        const my = y - half * ((vel[p + 1] * u1 + vel[p + 3] * u) * v1 + (vel[q + 1] * u1 + vel[q + 3] * u) * v);
        if (mx === x && my === y) continue; // no flow here: the pixel stays where it is
        act[kept++] = c;
        cx = mx < 0 ? 0 : mx > xm ? xm : mx; cy = my < 0 ? 0 : my > ym ? ym : my;
        a = cx | 0; b = cy | 0; u = cx - a; v = cy - b; u1 = 1 - u; v1 = 1 - v; p = b * w2 + a * 2; q = p + w2;
        X[c] = x - dt * ((vel[p] * u1 + vel[p + 2] * u) * v1 + (vel[q] * u1 + vel[q + 2] * u) * v);
        Y[c] = y - dt * ((vel[p + 1] * u1 + vel[p + 3] * u) * v1 + (vel[q + 1] * u1 + vel[q + 3] * u) * v);
      }
      cnt = kept;
    }
    for (let c = 0; c < n; c++) o.d[j * w + i0 + c] = R.sample(r, X[c], Y[c]);
  }
  return o;
}

function swirlCentre(r, f, P, env) {
  const cx = r.adv / 2 + P.offX, cy = pivotY(env) + P.offY, rad = Math.max(1, P.radius);
  const amax = (P.angle * Math.PI) / 180, w = r.w;
  return R.warp(r, (x, y, o) => {
    const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) / rad;
    if (d >= 1) { o[0] = x; o[1] = y; return o; }
    const i = Math.round(R.px(x)), j = Math.round(R.py(y));
    const dir = (0.5 - f[j * w + i]) * 2;           // dark +1 (clockwise) … bright −1
    const fall = (1 - d) * (1 - d);
    const a = amax * dir * fall;                      // clockwise by a → read source rotated back
    const c = Math.cos(a), s = Math.sin(a);
    o[0] = cx + dx * c - dy * s;
    o[1] = cy + dx * s + dy * c;
    return o;
  });
}

registerNode('swirl', {
  label: 'Swirl', cat: 'Distort', inputs: ['in', 'Maske'],
  desc: 'Verwirbelt das Bild spiralförmig. Lokal: Richtung – die Maske (2. Eingang) bestimmt die Drehrichtung: dunkle Bereiche drehen im Uhrzeigersinn, helle gegen den Uhrzeigersinn, 50 % Grau steht still; jeder Fleck wird zu einem eigenen Wirbel. Lokal: Stärke – die Wirbel kommen aus dem internen Noise, die Maske bestimmt, wie stark sie pro Stelle wirken (weiß = voll, schwarz = keine); die Richtung gibt das Vorzeichen der Wirbelstärke vor. Zentrum: ein Strudel um die Glyphenmitte, Drehrichtung aus der Maske. Ohne Maske übernimmt jeweils das interne Noise.',
  params: [
    PS.sel('mode', 'Modus', SWIRL_MODES, 'lokal: Richtung'),
    PS.f('amount', 'Wirbelstärke (lokal)', -2000, 2000, 150, 1),
    PS.f('angle', 'Drehwinkel ° (Zentrum)', -1080, 1080, 180, 1),
    PS.f('radius', 'Radius (Zentrum)', 50, 1500, 600, 1),
    PS.f('offX', 'Zentrum X', -600, 600, 0, 1),
    PS.f('offY', 'Zentrum Y', -600, 600, 0, 1),
    PS.sel('algo', 'Noise-Algorithmus', NZ.ALGOS, 'perlin'),
    PS.f('scale', 'Noise-Frequenz', 0.2, 30, 1.5, 0.01),
    PS.f('spread', 'Streuung pro Glyph', 0, 5, 0.73, 0.01),
    PS.seed(),
  ],
  process(ch, P, inp, env) {
    const r = inp(0, ch); if (!r) return null;
    const m = inp(1, ch), mode = P.mode === 'lokal' ? 'lokal: Richtung' : P.mode; // 'lokal' = older patches
    if (mode === 'lokal: Stärke') return swirlLocal(r, swirlNoise(r, P, ch, env), P, m ? swirlMask(r, m) : null);
    const f = m ? swirlMask(r, m) : swirlNoise(r, P, ch, env);
    return mode === 'zentrum' ? swirlCentre(r, f, P, env) : swirlLocal(r, f, P, null);
  },
});

I18N.add({
  'Verwirbelt das Bild spiralförmig. Lokal: Richtung – die Maske (2. Eingang) bestimmt die Drehrichtung: dunkle Bereiche drehen im Uhrzeigersinn, helle gegen den Uhrzeigersinn, 50 % Grau steht still; jeder Fleck wird zu einem eigenen Wirbel. Lokal: Stärke – die Wirbel kommen aus dem internen Noise, die Maske bestimmt, wie stark sie pro Stelle wirken (weiß = voll, schwarz = keine); die Richtung gibt das Vorzeichen der Wirbelstärke vor. Zentrum: ein Strudel um die Glyphenmitte, Drehrichtung aus der Maske. Ohne Maske übernimmt jeweils das interne Noise.':
    'Twists the image into spirals. Local: direction – the mask (2nd input) sets the turning direction: dark areas turn clockwise, bright areas counter-clockwise, 50 % grey stays still; every spot becomes its own vortex. Local: strength – the vortices come from the internal noise, the mask sets how strongly they act per spot (white = full, black = none); the sign of the swirl strength sets the direction. Centre: one whirl around the glyph centre, direction from the mask. Without a mask, the internal noise takes over in each mode.',
  'Maske': 'Mask',
  'Modus': 'Mode',
  'lokal: Richtung': 'local: direction',
  'lokal: Stärke': 'local: strength',
  'zentrum': 'centre',
  'Wirbelstärke (lokal)': 'Swirl strength (local)',
  'Drehwinkel ° (Zentrum)': 'Angle ° (centre)',
  'Radius (Zentrum)': 'Radius (centre)',
  'Zentrum X': 'Centre X',
  'Zentrum Y': 'Centre Y',
  'Noise-Algorithmus': 'Noise algorithm',
  'Noise-Frequenz': 'Noise frequency',
  'Streuung pro Glyph': 'Spread per glyph',
});
I18N.add(NZ.EN);
});
