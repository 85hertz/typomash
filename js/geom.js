'use strict';
// Glyph geometry helpers.
// A glyph is { adv, contours: [ [cmd, ...], ... ] } in font units (UPM 1000, y up).
// cmd = {t:'M'|'L', x, y} | {t:'Q', x1, y1, x, y} | {t:'C', x1, y1, x2, y2, x, y}
// Every contour starts with 'M' and is implicitly closed.

const G = shared('G', () => {
  const UPM = 1000;

  function hash(...args) {
    let h = 2166136261 >>> 0;
    for (const a of args) {
      const s = String(a);
      for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
      h ^= 0x9e37; h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const lerp = (a, b, t) => a + (b - a) * t;
  const mod = (a, n) => ((a % n) + n) % n;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function clone(g) {
    return g ? { adv: g.adv, contours: g.contours.map(ct => ct.map(c => ({ ...c }))) } : null;
  }

  function fromPath(path, s) {
    const contours = [];
    let cur = null;
    for (const c of path.commands) {
      if (c.type === 'Z') { cur = null; continue; }
      if (c.type === 'M' || !cur) {
        cur = [{ t: 'M', x: c.x * s, y: c.y * s }];
        contours.push(cur);
        if (c.type === 'M') continue;
      }
      if (c.type === 'L') cur.push({ t: 'L', x: c.x * s, y: c.y * s });
      else if (c.type === 'Q') cur.push({ t: 'Q', x1: c.x1 * s, y1: c.y1 * s, x: c.x * s, y: c.y * s });
      else if (c.type === 'C') cur.push({ t: 'C', x1: c.x1 * s, y1: c.y1 * s, x2: c.x2 * s, y2: c.y2 * s, x: c.x * s, y: c.y * s });
    }
    return contours.filter(ct => ct.length > 1);
  }

  // Flat list of point references in drawing order (control points before end points).
  function refs(g) {
    const r = [];
    g.contours.forEach((ct, ci) => {
      for (const c of ct) {
        if (c.t === 'Q' || c.t === 'C') r.push({ c, kx: 'x1', ky: 'y1', on: false, ci });
        if (c.t === 'C') r.push({ c, kx: 'x2', ky: 'y2', on: false, ci });
        r.push({ c, kx: 'x', ky: 'y', on: true, ci });
      }
    });
    return r;
  }

  function mapPoints(g, fn) {
    refs(g).forEach((p, i) => {
      const [x, y] = fn(p.c[p.kx], p.c[p.ky], p, i);
      p.c[p.kx] = x; p.c[p.ky] = y;
    });
    return g;
  }

  function flatten(ct, steps = 8) {
    const pts = [];
    let px = 0, py = 0;
    for (const c of ct) {
      if (c.t === 'M' || c.t === 'L') pts.push([c.x, c.y]);
      else if (c.t === 'Q') {
        for (let i = 1; i <= steps; i++) {
          const t = i / steps, u = 1 - t;
          pts.push([u * u * px + 2 * u * t * c.x1 + t * t * c.x, u * u * py + 2 * u * t * c.y1 + t * t * c.y]);
        }
      } else if (c.t === 'C') {
        for (let i = 1; i <= steps; i++) {
          const t = i / steps, u = 1 - t;
          pts.push([
            u * u * u * px + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x,
            u * u * u * py + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y,
          ]);
        }
      }
      px = c.x; py = c.y;
    }
    return pts;
  }

  // Resample a closed polyline to n points, evenly spaced by arc length.
  function resample(pts, n) {
    if (!pts.length) return [];
    const p = pts.concat([pts[0]]);
    const cum = [0];
    for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    const L = cum[cum.length - 1];
    if (L === 0) return Array.from({ length: n }, () => [p[0][0], p[0][1]]);
    const out = [];
    let j = 1;
    for (let k = 0; k < n; k++) {
      const d = (k / n) * L;
      while (j < cum.length - 1 && cum[j] < d) j++;
      const seg = cum[j] - cum[j - 1] || 1;
      const t = (d - cum[j - 1]) / seg;
      out.push([lerp(p[j - 1][0], p[j][0], t), lerp(p[j - 1][1], p[j][1], t)]);
    }
    return out;
  }

  function polyArea(pts) {
    let a = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length];
      a += p[0] * q[1] - q[0] * p[1];
    }
    return a / 2;
  }

  function centroid(pts) {
    let x = 0, y = 0;
    for (const p of pts) { x += p[0]; y += p[1]; }
    return pts.length ? [x / pts.length, y / pts.length] : [0, 0];
  }

  function polyToContour(pts) {
    return pts.map((p, i) => ({ t: i ? 'L' : 'M', x: p[0], y: p[1] }));
  }

  // Reverse drawing direction of a contour (flips winding).
  function reverse(ct) {
    const n = ct.length - 1;
    const out = [{ t: 'M', x: ct[n].x, y: ct[n].y }];
    for (let i = n; i >= 1; i--) {
      const c = ct[i], p = ct[i - 1];
      if (c.t === 'Q') out.push({ t: 'Q', x1: c.x1, y1: c.y1, x: p.x, y: p.y });
      else if (c.t === 'C') out.push({ t: 'C', x1: c.x2, y1: c.y2, x2: c.x1, y2: c.y1, x: p.x, y: p.y });
      else out.push({ t: 'L', x: p.x, y: p.y });
    }
    return out;
  }

  const fin = v => (Number.isFinite(v) ? clamp(v, -9000, 9000) : 0);
  function sanitize(g) {
    for (const ct of g.contours) for (const c of ct) {
      c.x = fin(c.x); c.y = fin(c.y);
      if (c.t === 'Q' || c.t === 'C') { c.x1 = fin(c.x1); c.y1 = fin(c.y1); }
      if (c.t === 'C') { c.x2 = fin(c.x2); c.y2 = fin(c.y2); }
    }
    g.adv = fin(g.adv);
    g.contours = g.contours.filter(ct => ct.length > 1);
    return g;
  }

  // Smooth value noise in [0,1]
  function noise2(x, y, seed) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const h = (a, b) => hash(seed, a, b) / 4294967296;
    const s = t => t * t * (3 - 2 * t);
    const u = s(xf), v = s(yf);
    return lerp(lerp(h(xi, yi), h(xi + 1, yi), u), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), u), v);
  }

  // Fast integer-hash value noise + fBm, result in [0,1]
  function ihash(seed, x, y) {
    let h = (seed | 0) ^ Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function vnoise(x, y, seed) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const u = x - xi, v = y - yi;
    const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
    return lerp(lerp(ihash(seed, xi, yi), ihash(seed, xi + 1, yi), su),
                lerp(ihash(seed, xi, yi + 1), ihash(seed, xi + 1, yi + 1), su), sv);
  }
  function fbm(x, y, seed, octaves) {
    let sum = 0, amp = 0.5, norm = 0, f = 1;
    for (let o = 0; o < octaves; o++) {
      sum += vnoise(x * f, y * f, seed + o * 1013) * amp;
      norm += amp; amp *= 0.5; f *= 2.03;
    }
    return sum / norm;
  }

  // flat polygon [x0, y0, x1, y1, …]
  function pointInPoly(x, y, p) {
    let inside = false;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const ay = p[i + 1], by = p[j + 1];
      if ((ay > y) !== (by > y) && x < ((p[j] - p[i]) * (y - ay)) / (by - ay) + p[i]) inside = !inside;
    }
    return inside;
  }

  // Marching squares in two steps, without an object or Map entry per crossed cell:
  //   g = isoGrid(nx, ny)   work grid for (nx+1) × (ny+1) samples. The caller writes
  //                         value − threshold (never exactly 0) for sample (i, j) into
  //                         g.val[(j + 1) * g.W + i + 1]; a border ring of −1 closes all shapes.
  //   isoLoops(g, x0, y0, cw, ch, i0, i1, j0, j1)
  //                         closed contours where the value is > 0, as flat arrays
  //                         [x, y, x, y, …]. Sample (i, j) lies at (x0 + i·cw, y0 + j·ch); all
  //                         samples outside i0 … i1, j0 … j1 must have the same sign.
  // Outer contours get TrueType orientation (clockwise), holes the opposite.
  // The grid is reused by the next call of the same size.
  let grid = null;
  function isoGrid(nx, ny) {
    if (!grid || grid.nx !== nx || grid.ny !== ny) {
      const W = nx + 3, H = ny + 3;
      grid = { nx, ny, W, val: new Float32Array(W * H), id: new Int32Array(W * H * 2) };
    }
    grid.val.fill(-1);
    return grid;
  }
  function isoLoops(g, x0, y0, cw, chh, i0, i1, j0, j1) {
    const { nx, ny, W, val, id } = g;
    const X = i => x0 + clamp(i, 0, nx) * cw, Y = j => y0 + clamp(j, 0, ny) * chh;
    // crossings: every crossed cell side is one point with (at most) two neighbours.
    // Side number = cell corner * 2 (bottom side) or * 2 + 1 (left side); id[side] = point + 1.
    const sides = [], px = [], py = [], n0 = [], n1 = [];
    const point = (side, i, j) => {
      let k = id[side];
      if (k) return k - 1;
      const q = side >> 1, a = val[q];
      if (side & 1) { const t = a / (a - val[q + W]); px.push(X(i)); py.push(lerp(Y(j), Y(j + 1), t)); }
      else { const t = a / (a - val[q + 1]); px.push(lerp(X(i), X(i + 1), t)); py.push(Y(j)); }
      sides.push(side); n0.push(-1); n1.push(-1);
      id[side] = k = sides.length;
      return k - 1;
    };
    const link = (sa, ia, ja, sb, ib, jb) => {
      const a = point(sa, ia, ja), b = point(sb, ib, jb);
      if (n0[a] < 0) n0[a] = b; else n1[a] = b;
      if (n0[b] < 0) n0[b] = a; else n1[b] = a;
    };
    for (let j = Math.max(-1, j0 - 1), je = Math.min(ny, j1 + 1); j <= je; j++)
      for (let i = Math.max(-1, i0 - 1), ie = Math.min(nx, i1 + 1), q = (j + 1) * W + i + 1; i <= ie; i++, q++) {
        // fast reject: all four corners on the same side -> no edge (the vast majority of cells)
        const v0 = val[q], v1 = val[q + 1], v2 = val[q + W + 1], v3 = val[q + W];
        const s0 = v0 > 0, s1 = v1 > 0, s2 = v2 > 0, s3 = v3 > 0;
        if (s0 === s1 && s1 === s2 && s2 === s3) continue;
        const B = q * 2, Rt = (q + 1) * 2 + 1, T = (q + W) * 2, L = q * 2 + 1;
        const eB = s0 !== s1, eR = s1 !== s2, eT = s3 !== s2, eL = s0 !== s3;
        if (eB && eR && eT && eL) {
          const c = v0 + v1 + v2 + v3 > 0;
          if (s0 !== c) link(B, i, j, L, i, j);
          if (s1 !== c) link(B, i, j, Rt, i + 1, j);
          if (s2 !== c) link(Rt, i + 1, j, T, i, j + 1);
          if (s3 !== c) link(L, i, j, T, i, j + 1);
        } else if (eB) {
          if (eR) link(B, i, j, Rt, i + 1, j); else if (eT) link(B, i, j, T, i, j + 1); else link(B, i, j, L, i, j);
        } else if (eR) {
          if (eT) link(Rt, i + 1, j, T, i, j + 1); else link(Rt, i + 1, j, L, i, j);
        } else link(T, i, j + 1, L, i, j);
      }
    for (const side of sides) id[side] = 0; // leave the grid clean for the next call

    // follow the neighbours to closed loops
    const N = sides.length, seen = new Uint8Array(N), loops = [];
    for (let start = 0; start < N; start++) {
      if (seen[start]) continue;
      const loop = [];
      let cur = start, prev = -1;
      while (cur >= 0 && !seen[cur]) {
        seen[cur] = 1;
        loop.push(px[cur], py[cur]);
        const next = n0[cur] !== prev ? n0[cur] : n1[cur];
        prev = cur; cur = next;
      }
      if (loop.length > 4) loops.push(Float64Array.from(loop));
    }
    // nesting depth decides the orientation; bounding boxes skip most point-in-polygon tests
    const boxes = loops.map(p => {
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      for (let i = 0; i < p.length; i += 2) {
        const x = p[i], y = p[i + 1];
        if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y;
      }
      return [a, b, c, d];
    });
    loops.forEach((p, k) => {
      const x = p[0], y = p[1];
      let depth = 0, area = 0;
      for (let m = 0; m < loops.length; m++) {
        if (m === k) continue;
        const bx = boxes[m];
        if (x < bx[0] || x > bx[2] || y < bx[1] || y > bx[3]) continue;
        if (pointInPoly(x, y, loops[m])) depth++;
      }
      for (let i = 0, L = p.length; i < L; i += 2) { const e = i + 2 < L ? i + 2 : 0; area += p[i] * p[e + 1] - p[e] * p[i + 1]; }
      const wantNeg = depth % 2 === 0;
      if ((area / 2 < 0) !== wantNeg) { // turn around, point by point
        for (let i = 0, e = p.length - 2; i < e; i += 2, e -= 2) {
          const tx = p[i], ty = p[i + 1];
          p[i] = p[e]; p[i + 1] = p[e + 1]; p[e] = tx; p[e + 1] = ty;
        }
      }
    });
    return loops;
  }

  // ---------- stroking helpers (polylines as [[x,y],...])
  function dedupe(pts, closed) {
    const out = [];
    for (const p of pts) {
      const q = out[out.length - 1];
      if (!q || Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) > 0.01) out.push(p);
    }
    if (closed && out.length > 1) {
      const a = out[0], b = out[out.length - 1];
      if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) <= 0.01) out.pop();
    }
    return out;
  }

  // Offset a polyline by d along its right-hand normal (= outward for a CCW polygon in y-up space).
  // Miter joins, bevel when the corner is sharper than miter limit 2.
  function offsetPts(pts, d, closed) {
    const n = pts.length, out = [];
    const nrm = (a, b) => {
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
      return [dy / l, -dx / l];
    };
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const n1 = closed || i > 0 ? nrm(pts[(i - 1 + n) % n], p) : null;
      const n2 = closed || i < n - 1 ? nrm(p, pts[(i + 1) % n]) : null;
      if (!n1 || !n2) { const m = n1 || n2; out.push([p[0] + m[0] * d, p[1] + m[1] * d]); continue; }
      let mx = n1[0] + n2[0], my = n1[1] + n2[1];
      const ml = Math.hypot(mx, my);
      const dot = ml > 1e-6 ? (mx / ml) * n1[0] + (my / ml) * n1[1] : 0;
      if (dot < 0.5) out.push([p[0] + n1[0] * d, p[1] + n1[1] * d], [p[0] + n2[0] * d, p[1] + n2[1] * d]);
      else { mx /= ml; my /= ml; out.push([p[0] + (mx * d) / dot, p[1] + (my * d) / dot]); }
    }
    return out;
  }

  // Sub-polyline of a closed polyline between arc lengths u0 < u1 (0..total)
  function subPath(pts, cum, u0, u1) {
    const P = i => pts[i % pts.length];
    const at = u => {
      let j = 1;
      while (j < cum.length - 1 && cum[j] < u) j++;
      const t = (u - cum[j - 1]) / (cum[j] - cum[j - 1] || 1);
      return { j, p: [lerp(P(j - 1)[0], P(j)[0], t), lerp(P(j - 1)[1], P(j)[1], t)] };
    };
    const a = at(u0), b = at(u1);
    const out = [a.p];
    for (let k = a.j; k < b.j; k++) out.push(P(k));
    out.push(b.p);
    return out;
  }

  function arcLengths(pts) {
    const cum = [0];
    for (let i = 1; i <= pts.length; i++) {
      const a = pts[i - 1], b = pts[i % pts.length];
      cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    return cum;
  }

  function tracePath(ctx, g, ox, oy, s) {
    for (const ct of g.contours) {
      for (const c of ct) {
        const X = ox + c.x * s, Y = oy - c.y * s;
        if (c.t === 'M') ctx.moveTo(X, Y);
        else if (c.t === 'L') ctx.lineTo(X, Y);
        else if (c.t === 'Q') ctx.quadraticCurveTo(ox + c.x1 * s, oy - c.y1 * s, X, Y);
        else if (c.t === 'C') ctx.bezierCurveTo(ox + c.x1 * s, oy - c.y1 * s, ox + c.x2 * s, oy - c.y2 * s, X, Y);
      }
      ctx.closePath();
    }
  }

  function drawPoints(ctx, g, ox, oy, s) {
    for (const p of refs(g)) {
      const X = ox + p.c[p.kx] * s, Y = oy - p.c[p.ky] * s;
      if (p.on) ctx.fillRect(X - 2, Y - 2, 4, 4);
      else { ctx.beginPath(); ctx.arc(X, Y, 2, 0, Math.PI * 2); ctx.stroke(); }
    }
  }

  function toOpenTypePath(g) {
    const p = new opentype.Path();
    const r = Math.round;
    for (const ct of g.contours) {
      for (const c of ct) {
        if (c.t === 'M') p.moveTo(r(c.x), r(c.y));
        else if (c.t === 'L') p.lineTo(r(c.x), r(c.y));
        else if (c.t === 'Q') p.quadTo(r(c.x1), r(c.y1), r(c.x), r(c.y));
        else if (c.t === 'C') p.curveTo(r(c.x1), r(c.y1), r(c.x2), r(c.y2), r(c.x), r(c.y));
      }
      p.close();
    }
    return p;
  }

  return {
    UPM, hash, rng, lerp, mod, clamp, clone, fromPath, refs, mapPoints, flatten, resample,
    polyArea, centroid, polyToContour, reverse, sanitize, noise2, vnoise, fbm, isoGrid, isoLoops,
    dedupe, offsetPts, subPath, arcLengths, tracePath, drawPoints, toOpenTypePath,
  };
});
