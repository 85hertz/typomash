'use strict';
// Primitive (Source) – TypoMash node plugin. See README.md in this folder.
// A circle, regular polygon or star in every glyph cell, filled or as an outline. Edges are
// anti-aliased from the exact distance to the shape. Use it as a source, a mask or in Tiles.

shared(() => {
// distance from (px, py) to the closed polygon pts (negative inside)
function primPolyDist(pts, px, py) {
  let d = Infinity, inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const ax = pts[j][0], ay = pts[j][1], bx = pts[i][0], by = pts[i][1];
    const ex = bx - ax, ey = by - ay, wx = px - ax, wy = py - ay;
    const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey || 1)));
    const dx = wx - ex * t, dy = wy - ey * t;
    d = Math.min(d, dx * dx + dy * dy);
    if ((ay > py) !== (by > py) && px < (bx - ax) * (py - ay) / (by - ay) + ax) inside = !inside;
  }
  d = Math.sqrt(d);
  return inside ? -d : d;
}

registerNode('primitive', {
  label: 'Primitive', cat: 'Source', inputs: [],
  desc: 'Erzeugt eine Grundform in jeder Glyphenzelle: Kreis, Vieleck oder Stern. Durchmesser, Anzahl der Ecken bzw. Zacken, Innenradius des Sterns und Drehung sind einstellbar. Linienstärke 0 = gefüllt, sonst nur die Kontur. Über den N-Knopf kann sich die Form pro Glyphe ändern (z. B. Durchmesser per Noise).',
  params: [
    PS.sel('shape', 'Form', ['Kreis', 'Vieleck', 'Stern'], 'Kreis'),
    PS.f('size', 'Durchmesser', 20, 2000, 600, 1),
    PS.i('corners', 'Ecken / Zacken', 3, 64, 5),
    PS.f('inner', 'Innenradius (Stern)', 0.05, 0.95, 0.45, 0.01),
    PS.f('rot', 'Drehung °', -180, 180, 0, 0.1),
    PS.f('stroke', 'Linienstärke (0 = gefüllt)', 0, 400, 0, 1),
    PS.f('width', 'Breite (Laufweite)', 100, 1500, 600, 1),
    PS.f('offX', 'Versatz X', -1000, 1000, 0, 1),
    PS.f('offY', 'Versatz Y', -1000, 1000, 0, 1),
  ],
  process(ch, P, inp, env, node) {
    const m = env.metrics;
    const ck = [P.shape, P.size, P.corners, P.inner, P.rot, P.stroke, P.width, P.offX, P.offY, R.res, m.asc, m.desc].join('|');
    if (node.state.prim && node.state.prim.key === ck) return node.state.prim.r; // same shape for every glyph

    const cx = P.width / 2 + P.offX, cy = (m.asc + m.desc) / 2 + P.offY, rad = P.size / 2;
    let dist;
    if (P.shape === 'Kreis') dist = (x, y) => Math.hypot(x - cx, y - cy) - rad;
    else {
      // vertices, first corner pointing up (rotated by "Drehung"), counter-clockwise
      const n = Math.max(3, Math.round(P.corners)), star = P.shape === 'Stern', k = star ? 2 * n : n;
      const a0 = Math.PI / 2 - (P.rot * Math.PI) / 180, pts = [];
      for (let i = 0; i < k; i++) {
        const a = a0 + (i * 2 * Math.PI) / k, r = star && i % 2 ? rad * P.inner : rad;
        pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
      }
      dist = (x, y) => primPolyDist(pts, x, y);
    }
    const half = P.stroke / 2, aa = R.res, lim = rad + half + 2 * aa;
    const r = R.fromFn((x, y) => {
      if (Math.abs(x - cx) > lim || Math.abs(y - cy) > lim) return 0;   // outside the bounding box
      let d = dist(x, y);
      if (half > 0) d = Math.abs(d) - half;                               // outline
      const v = 0.5 - d / aa;                                             // 1-pixel soft edge
      return v <= 0 ? 0 : v >= 1 ? 1 : v;
    }, P.width);
    node.state.prim = { key: ck, r };
    return r;
  },
});

I18N.add({
  'Erzeugt eine Grundform in jeder Glyphenzelle: Kreis, Vieleck oder Stern. Durchmesser, Anzahl der Ecken bzw. Zacken, Innenradius des Sterns und Drehung sind einstellbar. Linienstärke 0 = gefüllt, sonst nur die Kontur. Über den N-Knopf kann sich die Form pro Glyphe ändern (z. B. Durchmesser per Noise).':
    'Creates a basic shape in every glyph cell: circle, polygon or star. Diameter, number of corners or points, the star\'s inner radius and rotation are adjustable. Stroke width 0 = filled, otherwise just the outline. With the N button the shape can change per glyph (e.g. diameter by Noise).',
  'Form': 'Shape',
  'Kreis': 'Circle',
  'Vieleck': 'Polygon',
  'Stern': 'Star',
  'Durchmesser': 'Diameter',
  'Ecken / Zacken': 'Corners / points',
  'Innenradius (Stern)': 'Inner radius (star)',
  'Drehung °': 'Rotation °',
  'Linienstärke (0 = gefüllt)': 'Stroke width (0 = filled)',
  'Breite (Laufweite)': 'Width (advance)',
  'Versatz X': 'Offset X',
  'Versatz Y': 'Offset Y',
});
});
