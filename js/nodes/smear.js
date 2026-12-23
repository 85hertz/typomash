'use strict';
// Smear (Glitch) – TypoMash node plugin. See README.md in this folder.

shared(() => {
// Smear to the right along each row; other directions turn the image first (see process)
function smearAxis(r, P) {
  const o = R.like(r), w = r.w, h = r.h, d = r.d;
  for (let a = 0; a < h; a++) {
    let acc = 0;
    for (let b = 0; b < w; b++) {
      const k = a * w + b;
      const v = d[k];
      acc *= P.fb;
      if (P.mode === 'max') { if (v >= P.thr) acc = Math.max(acc, v); o.d[k] = Math.max(v, acc); }
      else { acc = v >= P.thr ? acc + (v - acc) * (1 - P.fb) : acc; o.d[k] = Math.max(v, acc); }
    }
  }
  return o;
}

registerNode('smear', {
  label: 'Smear', cat: 'Glitch', inputs: ['in'],
  desc: 'Zieht Pixel in eine Richtung nach (Feedback pro Pixel) – Schlieren wie bei Datamosh / Pixel-Sorting. „Rotation“ bestimmt die Richtung: 0° = nach rechts, 90° = nach oben, 180° = nach links, −90° = nach unten.',
  params: [
    PS.f('fb', 'Feedback', 0, 0.999, 0.9, 0.001),
    PS.sel('mode', 'Modus', ['max', 'mix'], 'max'),
    PS.f('thr', 'Nur ab Helligkeit', 0, 1, 0),
    PS.f('rot', 'Rotation °', -180, 180, 0, 0.1),
  ],
  process(ch, P, inp, env) {
    const r = inp(0, ch); if (!r) return null;
    if (!P.rot) return smearAxis(r, P);
    // any angle: turn the image so the direction lies on an axis, smear, turn back
    const px = r.adv / 2, py = pivotY(env), a = (P.rot * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
    const turn = (img, s) => R.warp(img, (x, y, o) => {
      const dx = x - px, dy = y - py;
      o[0] = px + dx * ca - s * dy * sa; o[1] = py + s * dx * sa + dy * ca; return o;
    });
    return turn(smearAxis(turn(r, 1), P), -1);
  },
});

I18N.add({
  'Zieht Pixel in eine Richtung nach (Feedback pro Pixel) – Schlieren wie bei Datamosh / Pixel-Sorting. „Rotation“ bestimmt die Richtung: 0° = nach rechts, 90° = nach oben, 180° = nach links, −90° = nach unten.':
    'Drags pixels in one direction (per-pixel feedback) – streaks like datamosh / pixel sorting. "Rotation" sets the direction: 0° = right, 90° = up, 180° = left, −90° = down.',
  'Modus': 'Mode',
  'Nur ab Helligkeit': 'Only above brightness',
});
});
