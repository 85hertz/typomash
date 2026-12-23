'use strict';
// Echo (Glitch) – TypoMash node plugin. See README.md in this folder.

shared(() => {
registerNode('echo', {
  label: 'Echo', cat: 'Glitch', inputs: ['in'],
  desc: 'Mehrfach versetzte, abklingende Kopien (Ghosting). Jede Kopie kann zusätzlich um die Glyphenmitte gedreht und skaliert werden (Skalierung über 1 = jede Kopie größer als die vorige, unter 1 = kleiner).',
  params: [
    PS.i('count', 'Kopien', 1, 12, 4),
    PS.f('dx', 'Versatz X', -300, 300, 40, 1),
    PS.f('dy', 'Versatz Y', -300, 300, 0, 1),
    PS.f('decay', 'Abklingen', 0, 1, 0.6),
    PS.f('rot', 'Rotation pro Kopie °', -180, 180, 0, 0.1),
    PS.f('scale', 'Skalierung pro Kopie ×', 0.5, 2, 1, 0.01),
    PS.sel('mode', 'Modus', ['max', 'add'], 'max'),
  ],
  process(ch, P, inp, env) {
    const r = inp(0, ch); if (!r) return null;
    const o = R.like(r), { w, h } = r, od = o.d, max = P.mode === 'max', ink = R.bbox(r);
    od.set(r.d);
    if (!ink) return o;
    const px = r.adv / 2, py = pivotY(env);
    let amp = 1;
    for (let c = 1; c <= Math.round(P.count); c++) {
      amp *= P.decay;
      // copy c: scaled by scale^c and rotated by c·rot around the glyph centre, then moved by c·(dx,dy)
      const sc = 1 / Math.pow(P.scale, c);               // sampling runs backwards: divide by the scale
      const a = (-P.rot * c * Math.PI) / 180, ca = Math.cos(a) * sc, sa = Math.sin(a) * sc;
      const ox = P.dx * c, oy = P.dy * c;
      for (let j = 0, k = 0; j < h; j++) {
        const y = R.uy(j) - oy - py, ysa = y * sa, yca = y * ca;
        for (let i = 0; i < w; i++, k++) {
          const x = R.ux(i) - ox - px;
          // read position in pixels; outside the inked area there is nothing to add
          const fx = R.px(px + x * ca - ysa), fy = R.py(py + x * sa + yca);
          const v = fx < ink.i0 - 1 || fx > ink.i1 + 1 || fy < ink.j0 - 1 || fy > ink.j1 + 1 ? 0 : R.sample(r, fx, fy) * amp;
          const p = od[k];
          if (max) { if (v > p) od[k] = v; } else od[k] = p + v < 1 ? p + v : 1;
        }
      }
    }
    return o;
  },
});

I18N.add({
  "Mehrfach versetzte, abklingende Kopien (Ghosting). Jede Kopie kann zusätzlich um die Glyphenmitte gedreht und skaliert werden (Skalierung über 1 = jede Kopie größer als die vorige, unter 1 = kleiner).": "Multiple offset, decaying copies (ghosting). Each copy can also be rotated and scaled around the glyph centre (scale above 1 = every copy larger than the previous one, below 1 = smaller).",
  "Kopien": "Copies",
  "Versatz X": "Offset X",
  "Versatz Y": "Offset Y",
  "Abklingen": "Decay",
  "Rotation pro Kopie °": "Rotation per copy °",
  "Skalierung pro Kopie ×": "Scale per copy ×",
  "Modus": "Mode",
});
});
