'use strict';
// Dither (Filter) – TypoMash node plugin. See README.md in this folder.

shared(() => {
// ---------------------------------------------------------------- dither
// 8×8 Bayer matrix (values 0…63)
const BAYER8 = (() => {
  let m = [[0]];
  while (m.length < 8) {
    const n = m.length, o = [];
    for (let y = 0; y < n * 2; y++) {
      o.push([]);
      for (let x = 0; x < n * 2; x++) o[y].push(4 * m[y % n][x % n] + [0, 2, 3, 1][(y >= n) * 2 + (x >= n)]);
    }
    m = o;
  }
  return m;
})();

// Grayscale -> black/white. All patterns live in a coordinate system rotated by P.angle around
// (cx, cy), with cells of P.size font units. Cell modes decide per cell (hard pixel look);
// screen modes (dots, lines, rings) are drawn analytically with a one-pixel soft edge so the
// Threshold outlines come out smooth.
function ditherRaster(r, P, cx, cy) {
  const S = Math.max(2, P.size), a = (P.angle * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  const ig = 1 / Math.max(0.05, P.gamma), res = R.res;
  const tone = v => (v <= 0 ? 0 : ig === 1 ? Math.min(1, v) : Math.pow(Math.min(1, v), ig));
  const toU = (x, y) => (x - cx) * ca + (y - cy) * sa;          // rotated coords
  const toV = (x, y) => -(x - cx) * sa + (y - cy) * ca;
  const fromUV = (u, v) => [cx + u * ca - v * sa, cy + u * sa + v * ca];
  const edge = d => clamp01(d / res + 0.5);                       // soft 1-pixel edge
  const o = R.like(r);
  const mode = P.mode;

  if (mode === 'punkte' || mode === 'linien' || mode === 'kreuzschraffur' || mode === 'ringe') {
    const radius = new Map(); // halftone cell -> dot radius (0 = no dot)
    for (let j = 0, k = 0; j < r.h; j++) {
      const y = R.uy(j);
      for (let i = 0; i < r.w; i++, k++) {
        if (mode !== 'punkte' && !(r.d[k] > 0)) continue; // lines only where there is ink
        const x = R.ux(i), u = toU(x, y), v = toV(x, y);
        let out = 0;
        if (mode === 'punkte') {
          // halftone: tone sampled at the cell centre, dot area = tone
          const cu = Math.floor(u / S), cv = Math.floor(v / S), gu = (cu + 0.5) * S, gv = (cv + 0.5) * S, key = cu * 65536 + cv;
          let rad = radius.get(key);
          if (rad === undefined) {
            const [sx, sy] = fromUV(gu, gv);
            radius.set(key, (rad = S * Math.sqrt(tone(R.sampleU(r, sx, sy)) / Math.PI)));
          }
          if (rad > 0) out = edge(rad - Math.hypot(u - gu, v - gv));
        } else {
          const t = tone(r.d[k]);
          if (t > 0) {
            const line = (w, c) => edge(w * S / 2 - Math.abs((((c % S) + S) % S) - S / 2)); // width w (0…1 of a period)
            if (mode === 'linien') out = line(t, v);
            else if (mode === 'ringe') out = line(t, Math.hypot(u, v));
            else out = Math.max(line(clamp01(t * 2) * 0.5, v), line(clamp01(t * 2 - 1) * 0.5, u)); // 2nd layer for darker tones
          }
        }
        o.d[k] = out;
      }
    }
    return o;
  }

  // cell modes: build a grid in rotated space covering the raster, decide each cell, then look up
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const [x, y] of [[R.ux(0), R.uy(0)], [R.ux(r.w - 1), R.uy(0)], [R.ux(0), R.uy(r.h - 1)], [R.ux(r.w - 1), R.uy(r.h - 1)]]) {
    const u = toU(x, y), v = toV(x, y);
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  const gi0 = Math.floor(u0 / S), gj0 = Math.floor(v0 / S);
  const GW = Math.floor(u1 / S) - gi0 + 1, GH = Math.floor(v1 / S) - gj0 + 1;
  const g = new Float32Array(GW * GH);
  const q = S / 4, ink = R.bbox(r); // 2×2 sub-samples per cell
  const sub = (u, v) => {
    const fx = R.px(cx + u * ca - v * sa), fy = R.py(cy + u * sa + v * ca); // = fromUV, in pixels
    return fx < ink.i0 - 1 || fx > ink.i1 + 1 || fy < ink.j0 - 1 || fy > ink.j1 + 1 ? 0 : R.sample(r, fx, fy);
  };
  if (!ink) return o;
  for (let gj = 0; gj < GH; gj++) for (let gi = 0; gi < GW; gi++) {
    const u = (gi0 + gi + 0.5) * S, v = (gj0 + gj + 0.5) * S;
    const s = sub(u - q, v - q) + sub(u + q, v - q) + sub(u - q, v + q) + sub(u + q, v + q);
    if (s !== 0) g[gj * GW + gi] = tone(s / 4);
  }
  const bw = new Uint8Array(GW * GH);
  if (mode === 'bayer' || mode === 'zufall') {
    for (let gj = 0; gj < GH; gj++) for (let gi = 0; gi < GW; gi++) {
      const t = g[gj * GW + gi];
      if (t <= 0) continue;
      const ai = gi0 + gi, aj = gj0 + gj;
      const thr = mode === 'bayer'
        ? (BAYER8[((aj % 8) + 8) % 8][((ai % 8) + 8) % 8] + 0.5) / 64
        : G.rng(G.hash(P.seed, ai, aj))();
      bw[gj * GW + gi] = t > thr ? 1 : 0;
    }
  } else {
    // error diffusion (serpentine scan). Atkinson passes on only 6/8 of the error -> more contrast.
    const kern = mode === 'atkinson'
      ? [[1, 0, 1 / 8], [2, 0, 1 / 8], [-1, 1, 1 / 8], [0, 1, 1 / 8], [1, 1, 1 / 8], [0, 2, 1 / 8]]
      : [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]];
    for (let gj = 0; gj < GH; gj++) {
      const rev = gj % 2 === 1;
      for (let n = 0; n < GW; n++) {
        const gi = rev ? GW - 1 - n : n, idx = gj * GW + gi, t = g[idx];
        const b = t >= 0.5 ? 1 : 0;
        bw[idx] = b;
        const err = t - b;
        for (const [dx, dy, w] of kern) {
          const x2 = gi + (rev ? -dx : dx), y2 = gj + dy;
          if (x2 >= 0 && x2 < GW && y2 < GH) g[y2 * GW + x2] += err * w;
        }
      }
    }
  }
  for (let j = 0, k = 0; j < r.h; j++) {
    const dy = R.uy(j) - cy, uy = dy * sa, vy = dy * ca;
    for (let i = 0; i < r.w; i++, k++) {
      const dx = R.ux(i) - cx, gi = Math.floor((dx * ca + uy) / S) - gi0, gj = Math.floor((-dx * sa + vy) / S) - gj0; // = toU, toV
      o.d[k] = gi >= 0 && gi < GW && gj >= 0 && gj < GH ? bw[gj * GW + gi] : 0;
    }
  }
  return o;
}

registerNode('dither', {
  label: 'Dither', cat: 'Filter', inputs: ['in'],
  desc: 'Wandelt Graustufen in reines Schwarz/Weiß: Raster-Dither (Bayer, Floyd-Steinberg, Atkinson, Zufall), Rasterpunkte oder Schraffuren (Linien, Kreuzschraffur, Ringe). „Zellgröße“ bestimmt die Körnung, „Winkel“ dreht Raster und Linien.',
  params: [
    PS.sel('mode', 'Variante', ['bayer', 'floyd-steinberg', 'atkinson', 'zufall', 'punkte', 'linien', 'kreuzschraffur', 'ringe'], 'bayer'),
    PS.f('size', 'Zellgröße', 6, 200, 30, 1),
    PS.f('angle', 'Winkel °', -180, 180, 0, 0.1),
    PS.f('gamma', 'Gamma', 0.2, 5, 1, 0.01),
    PS.seed(),
  ],
  process(ch, P, inp, env) {
    const r = inp(0, ch); if (!r) return null;
    return ditherRaster(r, P, r.adv / 2, pivotY(env));
  },
});

I18N.add({
  "Wandelt Graustufen in reines Schwarz/Weiß: Raster-Dither (Bayer, Floyd-Steinberg, Atkinson, Zufall), Rasterpunkte oder Schraffuren (Linien, Kreuzschraffur, Ringe). „Zellgröße“ bestimmt die Körnung, „Winkel“ dreht Raster und Linien.": "Turns grayscale into pure black/white: pixel dithers (Bayer, Floyd-Steinberg, Atkinson, random), halftone dots or hatching (lines, crosshatch, rings). \"Cell size\" sets the grain, \"Angle\" rotates the grid and lines.",
  "Variante": "Variant",
  "zufall": "random",
  "punkte": "dots",
  "linien": "lines",
  "kreuzschraffur": "crosshatch",
  "ringe": "rings",
  "Zellgröße": "Cell size",
  "Winkel °": "Angle °",
});
});
