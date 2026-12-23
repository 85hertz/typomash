'use strict';
// Transform (Distort) – TypoMash node plugin. See README.md in this folder.

shared(() => {
registerNode('transform', {
  label: 'Transform', cat: 'Distort', inputs: ['in'],
  desc: 'Skalieren, Scheren, Drehen, Verschieben – plus 3D-Rotation um X/Y mit Perspektive.',
  params: [
    PS.f('sx', 'Skalierung X', -3, 3, 1),
    PS.f('sy', 'Skalierung Y', -3, 3, 1),
    PS.f('skew', 'Scherung °', -60, 60, 0, 0.1),
    PS.f('rot', 'Rotation Z °', -180, 180, 0, 0.1),
    PS.f('rotX', 'Rotation X (3D) °', -89, 89, 0, 0.1),
    PS.f('rotY', 'Rotation Y (3D) °', -89, 89, 0, 0.1),
    PS.f('dist', 'Kamera-Distanz', 200, 10000, 1500, 1),
    PS.f('dx', 'Versatz X', -500, 500, 0, 1),
    PS.f('dy', 'Versatz Y', -500, 500, 0, 1),
    PS.b('scaleAdv', 'Breite mitskalieren', true),
  ],
  process(ch, P, inp, env) {
    const r = inp(0, ch); if (!r) return null;
    const px = r.adv / 2, py = pivotY(env);
    const sk = Math.tan((P.skew * Math.PI) / 180), a = (P.rot * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
    const ax = (P.rotX * Math.PI) / 180, ay = (P.rotY * Math.PI) / 180;
    const cx = Math.cos(ax), sx = Math.sin(ax), cy = Math.cos(ay), sy = Math.sin(ay), D = P.dist;
    const is3d = P.rotX !== 0 || P.rotY !== 0;
    const nz = [cx * sy, -sx, cx * cy]; // plane normal = Ry*Rx*(0,0,1) (x,y,z)
    const ssx = Math.abs(P.sx) < 1e-3 ? 1e-3 : P.sx, ssy = Math.abs(P.sy) < 1e-3 ? 1e-3 : P.sy;
    const adv = P.scaleAdv ? r.adv * Math.abs(ssx) * (is3d ? Math.abs(cy) : 1) : r.adv;
    const ox = (adv - r.adv) / 2; // keep the glyph centred in its new advance
    return R.warp(r, (x, y, o) => {
      let X = x - px - P.dx - ox, Y = y - py - P.dy;
      if (is3d) { // ray from camera (0,0,D) through (X,Y,0) hits the rotated glyph plane
        const den = nz[0] * X + nz[1] * Y - nz[2] * D;
        if (Math.abs(den) < 1e-6) return null;
        const t = (-nz[2] * D) / den;
        if (t <= 0) return null;
        const Px = t * X, Py = t * Y, Pz = D - t * D;
        const x1 = Px * cy - Pz * sy, z1 = Px * sy + Pz * cy; // Ry^T
        const y0 = Py * cx + z1 * sx;                          // Rx^T
        X = x1; Y = y0;
      }
      let u = X * ca + Y * sa, v = -X * sa + Y * ca;           // undo rotation Z
      u -= v * sk;                                              // undo skew
      o[0] = u / ssx + px; o[1] = v / ssy + py; return o;
    }, adv);
  },
});

I18N.add({
  "Skalieren, Scheren, Drehen, Verschieben – plus 3D-Rotation um X/Y mit Perspektive.": "Scale, skew, rotate, move – plus 3D rotation around X/Y with perspective.",
  "Skalierung X": "Scale X",
  "Skalierung Y": "Scale Y",
  "Scherung °": "Skew °",
  "Kamera-Distanz": "Camera distance",
  "Versatz X": "Offset X",
  "Versatz Y": "Offset Y",
  "Breite mitskalieren": "Scale advance too",
});
});
