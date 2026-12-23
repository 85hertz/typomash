'use strict';
// Grayscale glyph rasters.
// Every glyph lives on the same fixed grid in font units (UPM 1000, y up):
//   x: X0..X0+SPAN, y: Y1-SPAN..Y1, one pixel = R.res units. Pixel (i,j) has its centre at
//   x = X0 + (i+.5)*res, y = Y1 - (j+.5)*res   (row 0 = top).
// raster = { w, h, d: Float32Array (0 = paper, 1 = ink), adv }
// Nodes never mutate input rasters; they always return new ones.

const R = shared('R', () => {
  const X0 = -250, Y1 = 1150, SPAN = 1600;
  const R = { X0, Y1, SPAN, res: 6 };

  R.dims = () => { const n = Math.ceil(SPAN / R.res); return { w: n, h: n }; };
  R.empty = adv => { const { w, h } = R.dims(); return { w, h, d: new Float32Array(w * h), adv }; };
  R.like = (r, adv = r.adv) => ({ w: r.w, h: r.h, d: new Float32Array(r.w * r.h), adv });
  R.ux = i => X0 + (i + 0.5) * R.res;              // pixel -> units
  R.uy = j => Y1 - (j + 0.5) * R.res;
  R.px = x => (x - X0) / R.res - 0.5;              // units -> fractional pixel
  R.py = y => (Y1 - y) / R.res - 0.5;

  // bilinear sample in pixel coordinates, 0 outside (hot path: no closures, inner pixels fast)
  R.sample = (r, fx, fy) => {
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    const w = r.w, h = r.h, d = r.d;
    if (x0 >= 0 && y0 >= 0 && x0 + 1 < w && y0 + 1 < h) {
      const k = y0 * w + x0;
      return (d[k] * (1 - tx) + d[k + 1] * tx) * (1 - ty) + (d[k + w] * (1 - tx) + d[k + w + 1] * tx) * ty;
    }
    if (x0 < -1 || y0 < -1 || x0 >= w || y0 >= h) return 0;
    const a = x0 >= 0 && y0 >= 0 ? d[y0 * w + x0] : 0;
    const b = x0 + 1 < w && y0 >= 0 ? d[y0 * w + x0 + 1] : 0;
    const c = x0 >= 0 && y0 + 1 < h ? d[(y0 + 1) * w + x0] : 0;
    const e = x0 + 1 < w && y0 + 1 < h ? d[(y0 + 1) * w + x0 + 1] : 0;
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + e * tx) * ty;
  };
  R.sampleU = (r, x, y) => R.sample(r, (x - X0) / R.res - 0.5, (Y1 - y) / R.res - 0.5); // sample in font units

  // Bounding box of everything that is not exactly 0: { i0, i1, j0, j1 } in pixels (inclusive), or
  // null for an empty raster. Cached per pixel array (rasters are immutable). Glyphs fill only a
  // part of the 1600-unit area, so nodes use it to skip pixels that can only come out empty.
  const boxes = new WeakMap();
  R.bbox = r => {
    const d = r.d;
    let b = boxes.get(d);
    if (b !== undefined) return b;
    const { w, h } = r;
    let i0 = w, i1 = -1, j0 = -1, j1 = -1;
    for (let j = 0; j < h; j++) {
      const row = j * w;
      let i = 0;
      while (i < w && d[row + i] === 0) i++;
      if (i === w) continue;
      if (j0 < 0) j0 = j;
      j1 = j;
      if (i < i0) i0 = i;
      let e = w - 1;
      while (e > i1 && d[row + e] === 0) e--;
      if (e > i1) i1 = e;
    }
    b = j1 < 0 ? null : { i0, i1, j0, j1 };
    boxes.set(d, b);
    return b;
  };

  // new raster where out(x,y) = r(src(x,y)); fn gets/returns font units.
  // fn(x, y, buf) may fill and return the reusable buf (no allocation per pixel) or return a
  // new [x, y]; returning null leaves the pixel empty.
  R.warp = (r, fn, adv = r.adv) => {
    const o = R.like(r, adv), b = R.bbox(r);
    if (!b) return o;
    const res = R.res, buf = [0, 0], { w, h, d } = r, od = o.d;
    // source positions outside this range read only empty pixels
    const fx0 = b.i0 - 1, fx1 = b.i1 + 1, fy0 = b.j0 - 1, fy1 = b.j1 + 1;
    for (let j = 0, q = 0; j < h; j++) {
      const y = Y1 - (j + 0.5) * res;
      for (let i = 0; i < w; i++, q++) {
        const s = fn(X0 + (i + 0.5) * res, y, buf);
        if (!s) continue;
        const fx = (s[0] - X0) / res - 0.5;
        if (!(fx >= fx0 && fx < fx1)) continue;
        const fy = (Y1 - s[1]) / res - 0.5;
        if (!(fy >= fy0 && fy < fy1)) continue;
        const x0 = Math.floor(fx), y0 = Math.floor(fy);
        if (x0 >= 0 && y0 >= 0 && x0 + 1 < w && y0 + 1 < h) { // = R.sample, inner pixels
          const tx = fx - x0, ty = fy - y0, k = y0 * w + x0;
          od[q] = (d[k] * (1 - tx) + d[k + 1] * tx) * (1 - ty) + (d[k + w] * (1 - tx) + d[k + w + 1] * tx) * ty;
        } else od[q] = R.sample(r, fx, fy);
      }
    }
    return o;
  };

  // The glyph's own cell: advance width x (descender..ascender). The raster around it is margin
  // for effects to spill into; inversions and full-area fills must stay inside the cell,
  // otherwise every glyph becomes a 1600-unit block covering its neighbours.
  R.inCellU = (x, y, adv, m) => x >= 0 && x < adv && y >= m.desc && y <= m.asc;
  // pixels inside the cell: columns i0 … i1-1, rows j0 … j1-1
  R.cellRange = (adv, m) => {
    const { w, h } = R.dims();
    let i0 = 0, i1 = w, j0 = 0, j1 = h;
    while (i0 < w && !(R.ux(i0) >= 0)) i0++;
    while (i1 > i0 && !(R.ux(i1 - 1) < adv)) i1--;
    while (j0 < h && !(R.uy(j0) <= m.asc)) j0++;
    while (j1 > j0 && !(R.uy(j1 - 1) >= m.desc)) j1--;
    return { i0, i1, j0, j1 };
  };
  R.cellMask = (r, m) => {
    const mask = new Uint8Array(r.w * r.h), c = R.cellRange(r.adv, m);
    for (let j = c.j0; j < c.j1; j++) mask.fill(1, j * r.w + c.i0, j * r.w + c.i1);
    return mask;
  };

  R.map = (r, fn) => { const o = R.like(r); for (let k = 0; k < r.d.length; k++) o.d[k] = fn(r.d[k], k); return o; };

  // fill every pixel from a function of font units
  R.fromFn = (fn, adv) => {
    const o = R.empty(adv);
    for (let j = 0; j < o.h; j++) { const y = R.uy(j); for (let i = 0; i < o.w; i++) o.d[j * o.w + i] = fn(R.ux(i), y); }
    return o;
  };

  // the same, but only inside the glyph cell (advance × descender … ascender); 0 outside
  R.fromCell = (fn, adv, m) => {
    const o = R.empty(adv), c = R.cellRange(adv, m);
    for (let j = c.j0; j < c.j1; j++) { const y = R.uy(j); for (let i = c.i0; i < c.i1; i++) o.d[j * o.w + i] = fn(R.ux(i), y); }
    return o;
  };

  // ---------- vector glyph -> raster (antialiased via canvas)
  let cv = null, cx = null;
  R.fromGlyph = g => {
    const o = R.empty(g.adv);
    if (!cv || cv.width !== o.w) {
      // workers have no document, but the same canvas without an element
      cv = typeof document === 'undefined' ? new OffscreenCanvas(o.w, o.h) : document.createElement('canvas');
      cv.width = o.w; cv.height = o.h;
      cx = cv.getContext('2d', { willReadFrequently: true });
    }
    cx.setTransform(1, 0, 0, 1, 0, 0);
    cx.clearRect(0, 0, o.w, o.h);
    cx.setTransform(1 / R.res, 0, 0, 1 / R.res, -X0 / R.res, Y1 / R.res);
    cx.beginPath();
    G.tracePath(cx, g, 0, 0, 1);
    cx.fillStyle = '#000';
    cx.fill('nonzero');
    const px = cx.getImageData(0, 0, o.w, o.h).data;
    for (let k = 0; k < o.d.length; k++) o.d[k] = px[k * 4 + 3] / 255;
    return o;
  };

  // ---------- raster -> vector glyph (marching squares at threshold, Chaikin smoothing)
  // Contours are flat arrays [x0, y0, x1, y1, …] here; point objects are only made at the end.
  function chaikin(p, it) {
    for (let n = 0; n < it; n++) {
      const L = p.length, out = new Float64Array(L * 2);
      for (let i = 0, q = 0; i < L; i += 2, q += 4) {
        const ax = p[i], ay = p[i + 1], e = i + 2 < L ? i + 2 : 0, bx = p[e], by = p[e + 1];
        out[q] = ax * 0.75 + bx * 0.25; out[q + 1] = ay * 0.75 + by * 0.25;
        out[q + 2] = ax * 0.25 + bx * 0.75; out[q + 3] = ay * 0.25 + by * 0.75;
      }
      p = out;
    }
    return p;
  }
  // drop points that lie (almost) on the line between neighbours; returns a contour
  function simplify(p, tol) {
    const L = p.length, all = L < 16, out = [];
    let ax = p[L - 2], ay = p[L - 1];
    for (let i = 0; i < L; i += 2) {
      const x = p[i], y = p[i + 1];
      if (!all) {
        const e = i + 2 < L ? i + 2 : 0, dx = p[e] - ax, dy = p[e + 1] - ay, l = Math.hypot(dx, dy) || 1;
        if (!(Math.abs((x - ax) * dy - (y - ay) * dx) / l > tol)) continue;
      }
      out.push({ t: out.length ? 'L' : 'M', x, y });
      ax = x; ay = y;
    }
    if (out.length > 2) return out;
    const every = [];
    for (let i = 0; i < L; i += 2) every.push({ t: i ? 'L' : 'M', x: p[i], y: p[i + 1] });
    return every;
  }
  R.toGlyph = (r, thr, smooth, invert, metrics) => {
    // sample the raster on the contour grid (see G.isoGrid); only where it can be above 0
    const n = Math.max(2, Math.ceil(SPAN / R.res)), cw = SPAN / n, res = R.res, { w, h, d } = r;
    const g = G.isoGrid(n, n), val = g.val, W = g.W, yb = Y1 - SPAN;
    let zero = 0 - thr; if (zero === 0) zero = 1e-6;
    const b = R.bbox(r);
    // i: column of the grid -> fractional pixel; j counts from the bottom
    const fxs = new Float64Array(n + 1), xs = new Float64Array(n + 1);
    for (let i = 0; i <= n; i++) { xs[i] = X0 + i * cw; fxs[i] = (xs[i] - X0) / res - 0.5; }
    let a0 = n + 1, a1 = -1, b0 = n + 1, b1 = -1;   // grid range that is not constant
    for (let j = 0; j <= n; j++) {
      const row = (j + 1) * W + 1, y = yb + j * cw, fy = (Y1 - y) / res - 0.5;
      const inY = invert && y >= metrics.desc && y <= metrics.asc;
      const has = b && fy >= b.j0 - 1 && fy < b.j1 + 1;
      val.fill(zero, row, row + n + 1);
      if (!inY && !has) continue;
      const y0 = Math.floor(fy), ty = fy - y0;
      for (let i = 0; i <= n; i++) {
        const fx = fxs[i], ink = has && fx >= b.i0 - 1 && fx < b.i1 + 1;
        const cell = inY && xs[i] >= 0 && xs[i] < r.adv;
        if (!ink && !cell) continue;
        let v = 0;
        if (ink) {
          const x0 = Math.floor(fx);
          if (x0 >= 0 && y0 >= 0 && x0 + 1 < w && y0 + 1 < h) { // = R.sample, inner pixels
            const tx = fx - x0, k = y0 * w + x0;
            v = (d[k] * (1 - tx) + d[k + 1] * tx) * (1 - ty) + (d[k + w] * (1 - tx) + d[k + w + 1] * tx) * ty;
          } else v = R.sample(r, fx, fy);
        }
        v = (cell ? 1 - v : v) - thr;
        val[row + i] = v === 0 ? 1e-6 : v;
        if (i < a0) a0 = i; if (i > a1) a1 = i;
      }
      if (j < b0) b0 = j; b1 = j;
    }
    // a constant field above the threshold (thr <= 0) has its contour along the border
    if (zero > 0) { a0 = b0 = 0; a1 = b1 = n; }
    const contours = G.isoLoops(g, X0, yb, cw, cw, a0, a1, b0, b1)
      .map(p => simplify(chaikin(p, smooth), R.res * 0.04))
      .filter(ct => ct.length > 2);
    return { adv: r.adv, contours };
  };

  // ---------- filters
  // One box pass (window 2r+1, outside the raster counts as 0) over the inked range only.
  // b = { i0, i1, j0, j1 } is the range of src that may hold ink; the pass widens it by r.
  function boxH(src, dst, w, h, r, b) {
    const inv = 1 / (2 * r + 1), lo = Math.max(0, b.i0 - r), hi = Math.min(w - 1, b.i1 + r);
    for (let j = b.j0; j <= b.j1; j++) {
      const row = j * w;
      let acc = 0;
      for (let k = Math.max(0, lo - r), e = Math.min(w - 1, lo + r); k <= e; k++) acc += src[row + k];
      for (let i = lo; i <= hi; i++) {
        dst[row + i] = acc * inv;
        const add = i + r + 1, rem = i - r;
        acc += (add < w ? src[row + add] : 0) - (rem >= 0 ? src[row + rem] : 0);
      }
    }
    b.i0 = lo; b.i1 = hi;
  }
  // the same along the columns, row by row with one running sum per column
  function boxV(src, dst, w, h, r, b) {
    const inv = 1 / (2 * r + 1), lo = Math.max(0, b.j0 - r), hi = Math.min(h - 1, b.j1 + r), { i0, i1 } = b;
    const acc = new Float64Array(w);
    for (let k = Math.max(0, lo - r), e = Math.min(h - 1, lo + r); k <= e; k++)
      for (let i = i0, q = k * w + i0; i <= i1; i++, q++) acc[i] += src[q];
    for (let j = lo; j <= hi; j++) {
      const row = j * w, add = j + r + 1 < h ? (j + r + 1) * w : -1, rem = j - r >= 0 ? (j - r) * w : -1;
      if (add >= 0 && rem >= 0) for (let i = i0; i <= i1; i++) { dst[row + i] = acc[i] * inv; acc[i] += src[add + i] - src[rem + i]; }
      else for (let i = i0; i <= i1; i++) {
        dst[row + i] = acc[i] * inv;
        acc[i] += (add >= 0 ? src[add + i] : 0) - (rem >= 0 ? src[rem + i] : 0);
      }
    }
    b.j0 = lo; b.j1 = hi;
  }
  function transpose(src, w, h) {
    const o = new Float32Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) o[i * h + j] = src[j * w + i];
    return o;
  }
  // approx. gaussian: 3 box passes, radii in pixels
  R.blur = (r, rx, ry) => {
    const { w, h } = r, nx = rx > 0 ? Math.round(rx / 1.7) : 0, ny = ry > 0 ? Math.round(ry / 1.7) : 0, ink = R.bbox(r);
    if (!ink || (!nx && !ny)) return { w, h, d: r.d, adv: r.adv };
    const b = { ...ink };
    let src = r.d, dst = new Float32Array(w * h);
    // two buffers take turns; the input itself is never written to
    const next = () => { const t = src === r.d ? new Float32Array(w * h) : src; src = dst; dst = t; };
    if (nx) for (let p = 0; p < 3; p++) { boxH(src, dst, w, h, nx, b); next(); }
    if (ny) for (let p = 0; p < 3; p++) { boxV(src, dst, w, h, ny, b); next(); }
    return { w, h, d: src, adv: r.adv };
  };

  // grayscale dilate (rad > 0) / erode (rad < 0), separable square kernel, rad in pixels.
  // van Herk / Gil-Werman: max/min over a window of 2n+1 in O(1) per pixel, whatever the radius.
  // Outside the raster counts as 0 (paper), as before.
  R.morph = (r, rad) => {
    const n = Math.round(Math.abs(rad));
    if (!n) return r;
    const dil = rad > 0, K = 2 * n + 1;
    const ink = R.bbox(r);
    if (!ink) return r;
    const run = (src, w, h, j0, j1) => { // rows outside j0 … j1 are empty and stay empty
      const o = new Float32Array(src.length);
      const L = w + 2 * n, pad = new Float32Array(L), g = new Float32Array(L), hh = new Float32Array(L);
      for (let j = j0; j <= j1; j++) {
        const row = j * w;
        pad.fill(0); for (let i = 0; i < w; i++) pad[i + n] = src[row + i];
        // prefix (g) and suffix (hh) extremes within blocks of K
        for (let s = 0; s < L; s += K) {
          const e = Math.min(L, s + K);
          let v = pad[s]; g[s] = v;
          for (let i = s + 1; i < e; i++) { v = dil ? (pad[i] > v ? pad[i] : v) : (pad[i] < v ? pad[i] : v); g[i] = v; }
          v = pad[e - 1]; hh[e - 1] = v;
          for (let i = e - 2; i >= s; i--) { v = dil ? (pad[i] > v ? pad[i] : v) : (pad[i] < v ? pad[i] : v); hh[i] = v; }
        }
        // window [i, i+K-1] in padded coords = output pixel i
        for (let i = 0; i < w; i++) {
          const a = hh[i], b = g[i + K - 1];
          o[row + i] = dil ? (a > b ? a : b) : (a < b ? a : b);
        }
      }
      return o;
    };
    let d = run(r.d, r.w, r.h, ink.j0, ink.j1);
    d = transpose(run(transpose(d, r.w, r.h), r.h, r.w, Math.max(0, ink.i0 - n), Math.min(r.w - 1, ink.i1 + n)), r.h, r.w);
    return { w: r.w, h: r.h, d, adv: r.adv };
  };

  // The visible part of a raster for display: coverage as 8-bit alpha, cropped to the inked area,
  // with its place in font units (x, y = top left). Small enough to send from a worker to the
  // page. { adv, empty: true } for an empty raster.
  R.crop = r => {
    const { w, h, d, adv } = r;
    let i0 = w, i1 = -1, j0 = h, j1 = -1;
    for (let j = 0; j < h; j++) {
      const row = j * w;
      for (let i = 0; i < w; i++) if (d[row + i] > 0.002) {
        if (i < i0) i0 = i; if (i > i1) i1 = i;
        if (j < j0) j0 = j; j1 = j;
      }
    }
    if (i1 < 0) return { adv, empty: true };
    const cw = i1 - i0 + 1, ch = j1 - j0 + 1, alpha = new Uint8ClampedArray(cw * ch);
    for (let j = 0, q = 0; j < ch; j++) for (let i = 0; i < cw; i++, q++) {
      const v = d[(j + j0) * w + i + i0];
      alpha[q] = (v < 0 ? 0 : v > 1 ? 1 : v) * 255;
    }
    return { adv, cw, ch, alpha, x: X0 + i0 * R.res, y: Y1 - j0 * R.res, w: cw * R.res, h: ch * R.res };
  };

  // image for display: ink colour with coverage as alpha (so neighbouring glyph boxes overlap cleanly).
  // r: a raster or its R.crop. Cached per raster (rasters are immutable, the cache lets go of
  // them together with the node cache). Returns null for an empty raster.
  const imgCache = new WeakMap();
  R.toImage = (r, inkRGB) => {
    const key = inkRGB.join(',');
    // one image per colour: the preview and the thumbnails draw the same raster in two colours
    let byKey = imgCache.get(r);
    if (!byKey) imgCache.set(r, (byKey = new Map()));
    if (byKey.has(key)) return byKey.get(key);
    const c = r.d ? R.crop(r) : r;
    let img = null;
    if (!c.empty) {
      const data = new ImageData(c.cw, c.ch), px = data.data;
      for (let k = 0, q = 0; k < c.alpha.length; k++, q += 4) {
        px[q] = inkRGB[0]; px[q + 1] = inkRGB[1]; px[q + 2] = inkRGB[2]; px[q + 3] = c.alpha[k];
      }
      const cv = document.createElement('canvas');
      cv.width = c.cw; cv.height = c.ch;
      cv.getContext('2d').putImageData(data, 0, 0);
      img = { cv, x: c.x, y: c.y, w: c.w, h: c.h }; // font units, top-left
    }
    byKey.set(key, img);
    return img;
  };

  return R;
});
