'use strict';
// Noise library shared by node plugins (Noise, Swirl, …). All functions return values in [0, 1].
// NZ.fbm(algo, x, y, seed, octaves) – fractal sum of the chosen base noise
// NZ.grid(algo, xs, ys, seed, octaves) – the same values for a whole pixel grid, many times faster
//   (xs = x per column, ys = y per row). Returns a Float64Array of xs.length * ys.length values,
//   row by row; it is reused by the next call, so read it before calling again (or pass an own
//   array as the last argument).
// NZ.ALGOS – names for select parameters (German keys, translated in the plugins)
//   value        smooth value noise (the original noise, uses G.fbm for identical output)
//   perlin       gradient noise
//   simplex      2D simplex noise (fewer grid artefacts)
//   zellen       Worley / cellular: distance to the nearest feature point (F1)
//   zellkanten   Worley F2 − F1: bright cells, dark borders
//   ridged       ridged multifractal (sharp crests)
//   turbulenz    |gradient noise| (billowy)
//   domain-warp  noise sampled through noise (swirly, marbled)
//   weiß         white noise: random value per cell (blocky)

const NZ = shared('NZ', () => {
  // integer hash -> [0, 1)
  const ih = (seed, x, y) => {
    let h = (seed | 0) ^ Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (a, b, t) => a + (b - a) * t;

  // gradient dot product with one of 8 directions
  const grad = (seed, ix, iy, dx, dy) => {
    const a = ih(seed, ix, iy) * Math.PI * 2;
    return Math.cos(a) * dx + Math.sin(a) * dy;
  };
  function perlin(x, y, seed) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = fade(xf), v = fade(yf);
    const n = lerp(lerp(grad(seed, xi, yi, xf, yf), grad(seed, xi + 1, yi, xf - 1, yf), u),
                   lerp(grad(seed, xi, yi + 1, xf, yf - 1), grad(seed, xi + 1, yi + 1, xf - 1, yf - 1), u), v);
    return n * 0.72 + 0.5; // ~[-0.7, 0.7] -> [0, 1]
  }

  const F2 = 0.5 * (Math.sqrt(3) - 1), G2 = (3 - Math.sqrt(3)) / 6;
  function simplex(x, y, seed) {
    const s = (x + y) * F2, i = Math.floor(x + s), j = Math.floor(y + s);
    const t = (i + j) * G2, x0 = x - (i - t), y0 = y - (j - t);
    const i1 = x0 > y0 ? 1 : 0, j1 = 1 - i1;
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2, x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    let n = 0, q;
    q = 0.5 - x0 * x0 - y0 * y0; if (q > 0) { q *= q; n += q * q * grad(seed, i, j, x0, y0); }
    q = 0.5 - x1 * x1 - y1 * y1; if (q > 0) { q *= q; n += q * q * grad(seed, i + i1, j + j1, x1, y1); }
    q = 0.5 - x2 * x2 - y2 * y2; if (q > 0) { q *= q; n += q * q * grad(seed, i + 1, j + 1, x2, y2); }
    return 0.5 + 0.5 * Math.max(-1, Math.min(1, n * 70));
  }

  // Worley: F1 and F2 distances (in cell units) to the feature points of the 3×3 neighbourhood
  function worley(x, y, seed) {
    const xi = Math.floor(x), yi = Math.floor(y);
    let f1 = 9, f2 = 9;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const cx = xi + dx, cy = yi + dy;
      const px = cx + ih(seed, cx, cy), py = cy + ih(seed + 7919, cx, cy);
      const d = Math.hypot(px - x, py - y);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
    }
    return [f1, f2];
  }

  const c01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
  const BASE = {
    perlin,
    simplex,
    zellen: (x, y, s) => c01(worley(x, y, s)[0]),
    zellkanten: (x, y, s) => { const w = worley(x, y, s); return c01((w[1] - w[0]) * 1.6); },
    ridged: (x, y, s) => { const r = 1 - Math.abs(perlin(x, y, s) * 2 - 1); return r * r; },
    turbulenz: (x, y, s) => c01(Math.abs(perlin(x, y, s) * 2 - 1) * 1.45),
    'weiß': (x, y, s) => ih(s, Math.floor(x), Math.floor(y)),
  };

  // fractal sum with the same octave scheme as the original value noise (gain 0.5, lacunarity 2.03)
  function fsum(base, x, y, seed, octaves) {
    let sum = 0, amp = 0.5, norm = 0, f = 1;
    for (let o = 0; o < octaves; o++) {
      sum += base(x * f, y * f, seed + o * 1013) * amp;
      norm += amp; amp *= 0.5; f *= 2.03;
    }
    return sum / norm;
  }

  function fbm(algo, x, y, seed, octaves) {
    octaves = Math.max(1, Math.round(octaves));
    if (algo === 'value' || !algo) return G.fbm(x, y, seed, octaves);
    if (algo === 'domain-warp') {
      const qx = fsum(perlin, x, y, seed, octaves), qy = fsum(perlin, x + 5.2, y + 1.3, seed, octaves);
      return c01(fsum(perlin, x + 4 * (qx - 0.5), y + 4 * (qy - 0.5), seed + 31, octaves));
    }
    const base = BASE[algo] || perlin;
    return fsum(base, x, y, seed, octaves);
  }

  // ---------- whole grids
  // All base noises are built from random values at whole-number lattice points. A grid of
  // pixels usually covers only a few of them, so they are computed once into a table instead of
  // four times (Worley: 18 times) for every pixel and octave. With very high frequencies the
  // table would be larger than the grid; then every pixel is computed directly.
  let ta = new Float64Array(0), tb = new Float64Array(0), t0x = 0, t0y = 0, tw = 0;
  function table(kind, seed, x0, x1, y0, y1, limit) {
    tw = x1 - x0 + 1; t0x = x0; t0y = y0;
    const n = tw * (y1 - y0 + 1);
    if (!(n <= limit)) return false;
    if (ta.length < n) { ta = new Float64Array(n); tb = new Float64Array(n); }
    for (let y = y0, k = 0; y <= y1; y++) for (let x = x0; x <= x1; x++, k++) {
      const v = ih(seed, x, y);
      if (kind === 'value') ta[k] = v;
      else if (kind === 'zellen') { ta[k] = x + v; tb[k] = y + ih(seed + 7919, x, y); } // feature point
      else { const a = v * Math.PI * 2; ta[k] = Math.cos(a); tb[k] = Math.sin(a); }     // gradient
    }
    return true;
  }
  // which table and which final shaping a noise uses
  const KIND = { value: 'value', simplex: 'simplex', zellen: 'zellen', zellkanten: 'zellen', 'weiß': 'weiß' };
  const shape = (algo, v) => {
    if (algo === 'ridged') { const r = 1 - Math.abs(v * 2 - 1); return r * r; }
    return algo === 'turbulenz' ? c01(Math.abs(v * 2 - 1) * 1.45) : v;
  };
  // value and gradient noise at a point, from the table
  const lookup = (kind, xi, yi, xf, yf, u, v) => {
    const k = (yi - t0y) * tw + xi - t0x;
    if (kind === 'value') { const a = ta[k], b = ta[k + tw]; return lerp(a + (ta[k + 1] - a) * u, b + (ta[k + tw + 1] - b) * u, v); }
    const xg = xf - 1, yg = yf - 1;
    const a = ta[k] * xf + tb[k] * yf, b = ta[k + 1] * xg + tb[k + 1] * yf;
    const c = ta[k + tw] * xf + tb[k + tw] * yg, d = ta[k + tw + 1] * xg + tb[k + tw + 1] * yg;
    return lerp(a + (b - a) * u, c + (d - c) * u, v) * 0.72 + 0.5;
  };
  const range = (a, f) => { let lo = Infinity, hi = -Infinity; for (const v of a) { if (v < lo) lo = v; if (v > hi) hi = v; } return [Math.floor(lo * f), Math.floor(hi * f)]; };

  // adds one octave (frequency f, amplitude amp) of the noise to out
  function octave(algo, xs, ys, f, seed, amp, out) {
    const w = xs.length, h = ys.length, limit = w * h, kind = KIND[algo] || 'perlin';
    const [x0, x1] = range(xs, f), [y0, y1] = range(ys, f);
    let k = 0;
    if (kind === 'value' || kind === 'perlin') {
      if (table(kind, seed, x0, x1 + 1, y0, y1 + 1, limit)) {
        const xi = new Int32Array(w), xf = new Float64Array(w), u = new Float64Array(w);
        const ease = kind === 'value' ? t => t * t * (3 - 2 * t) : fade;
        for (let i = 0; i < w; i++) { const x = xs[i] * f; xi[i] = Math.floor(x); xf[i] = x - xi[i]; u[i] = ease(xf[i]); }
        for (let j = 0; j < h; j++) {
          const y = ys[j] * f, yi = Math.floor(y), yf = y - yi, v = ease(yf);
          if (algo === kind) for (let i = 0; i < w; i++, k++) out[k] += lookup(kind, xi[i], yi, xf[i], yf, u[i], v) * amp;
          else for (let i = 0; i < w; i++, k++) out[k] += shape(algo, lookup(kind, xi[i], yi, xf[i], yf, u[i], v)) * amp;
        }
        return;
      }
    } else if (kind === 'zellen') {
      if (table(kind, seed, x0 - 1, x1 + 1, y0 - 1, y1 + 1, limit)) {
        const edges = algo === 'zellkanten';
        for (let j = 0; j < h; j++) {
          const y = ys[j] * f, yi = Math.floor(y);
          for (let i = 0; i < w; i++, k++) {
            const x = xs[i] * f, q = (yi - t0y) * tw + Math.floor(x) - t0x;
            let f1 = 81, f2 = 81; // squared distances (cf. worley)
            for (let r = q - tw; r <= q + tw; r += tw) for (let p = r - 1; p <= r + 1; p++) {
              const dx = ta[p] - x, dy = tb[p] - y, d = dx * dx + dy * dy;
              if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
            }
            out[k] += (edges ? c01((Math.sqrt(f2) - Math.sqrt(f1)) * 1.6) : c01(Math.sqrt(f1))) * amp;
          }
        }
        return;
      }
    } else if (kind === 'simplex') {
      // skewed lattice: i = floor(x + s), j = floor(y + s) with s = (x + y) * F2, plus one neighbour
      const lo = (Math.min(...ends(xs)) + Math.min(...ends(ys))) * f * F2, hi = (Math.max(...ends(xs)) + Math.max(...ends(ys))) * f * F2;
      const sx0 = Math.floor(Math.min(...ends(xs)) * f + lo) - 1, sx1 = Math.floor(Math.max(...ends(xs)) * f + hi) + 2;
      const sy0 = Math.floor(Math.min(...ends(ys)) * f + lo) - 1, sy1 = Math.floor(Math.max(...ends(ys)) * f + hi) + 2;
      if (table(kind, seed, sx0, sx1, sy0, sy1, limit)) {
        for (let r = 0; r < h; r++) {
          const y = ys[r] * f;
          for (let c = 0; c < w; c++, k++) {
            const x = xs[c] * f, s = (x + y) * F2, i = Math.floor(x + s), j = Math.floor(y + s);
            const t = (i + j) * G2, ax = x - (i - t), ay = y - (j - t), i1 = ax > ay ? 1 : 0, j1 = 1 - i1;
            const bx = ax - i1 + G2, by = ay - j1 + G2, cx = ax - 1 + 2 * G2, cy = ay - 1 + 2 * G2;
            const p = (j - t0y) * tw + i - t0x, p1 = p + j1 * tw + i1, p2 = p + tw + 1;
            let n = 0, q;
            q = 0.5 - ax * ax - ay * ay; if (q > 0) { q *= q; n += q * q * (ta[p] * ax + tb[p] * ay); }
            q = 0.5 - bx * bx - by * by; if (q > 0) { q *= q; n += q * q * (ta[p1] * bx + tb[p1] * by); }
            q = 0.5 - cx * cx - cy * cy; if (q > 0) { q *= q; n += q * q * (ta[p2] * cx + tb[p2] * cy); }
            out[k] += (0.5 + 0.5 * Math.max(-1, Math.min(1, n * 70))) * amp;
          }
        }
        return;
      }
    }
    // white noise, or a table larger than the grid
    const base = algo === 'value' ? G.vnoise : BASE[algo] || perlin;
    for (let j = 0; j < h; j++) { const y = ys[j] * f; for (let i = 0; i < w; i++, k++) out[k] += base(xs[i] * f, y, seed) * amp; }
  }
  const ends = a => [a[0], a[a.length - 1]]; // xs and ys run in one direction

  // fractal sum over the grid, cf. fsum and G.fbm
  function gridSum(algo, xs, ys, seed, octaves, out) {
    const n = xs.length * ys.length;
    for (let k = 0; k < n; k++) out[k] = 0;
    let amp = 0.5, norm = 0, f = 1;
    for (let o = 0; o < octaves; o++) {
      octave(algo, xs, ys, f, seed + o * 1013, amp, out);
      norm += amp; amp *= 0.5; f *= 2.03;
    }
    for (let k = 0; k < n; k++) out[k] /= norm;
    return out;
  }

  let gout = new Float64Array(0);
  function grid(algo, xs, ys, seed, octaves, out) {
    const w = xs.length, h = ys.length, n = w * h;
    octaves = Math.max(1, Math.round(octaves));
    if (!out) { if (gout.length < n) gout = new Float64Array(n); out = gout; }
    if (!n) return out;
    if (algo !== 'domain-warp') return gridSum(!algo || algo === 'value' ? 'value' : algo, xs, ys, seed, octaves, out);
    // domain warp: the two offset fields are grids, the final noise is read at free positions
    const qx = gridSum('perlin', xs, ys, seed, octaves, new Float64Array(n));
    const qy = gridSum('perlin', Float64Array.from(xs, v => v + 5.2), Float64Array.from(ys, v => v + 1.3), seed, octaves, new Float64Array(n));
    for (let j = 0, k = 0; j < h; j++) for (let i = 0; i < w; i++, k++) { qx[k] = xs[i] + 4 * (qx[k] - 0.5); qy[k] = ys[j] + 4 * (qy[k] - 0.5); }
    for (let k = 0; k < n; k++) out[k] = 0;
    let amp = 0.5, norm = 0, f = 1;
    for (let o = 0; o < octaves; o++) {
      const s = seed + 31 + o * 1013, [x0, x1] = range(qx, f), [y0, y1] = range(qy, f);
      const tab = table('perlin', s, x0, x1 + 1, y0, y1 + 1, n);
      for (let k = 0; k < n; k++) {
        const x = qx[k] * f, y = qy[k] * f;
        if (!tab) { out[k] += perlin(x, y, s) * amp; continue; }
        const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
        out[k] += lookup('perlin', xi, yi, xf, yf, fade(xf), fade(yf)) * amp;
      }
      norm += amp; amp *= 0.5; f *= 2.03;
    }
    for (let k = 0; k < n; k++) out[k] = c01(out[k] / norm);
    return out;
  }

  const ALGOS = ['value', 'perlin', 'simplex', 'zellen', 'zellkanten', 'ridged', 'turbulenz', 'domain-warp', 'weiß'];
  const EN = { zellen: 'cells', zellkanten: 'cell edges', turbulenz: 'turbulence', 'weiß': 'white' };
  return { fbm, grid, ALGOS, EN, perlin, simplex, worley };
});
