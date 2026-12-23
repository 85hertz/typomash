'use strict';
// Gleiche Breite (Glyph) – TypoMash node plugin. See README.md in this folder.
// Evens out glyph widths without distorting the glyph: only the advance width and the glyph's
// position inside its cell change. The target (widest / average) is measured over the export
// character set, so preview and exported font agree.

shared(() => {
  const INK = 0.25;              // a pixel counts as ink from this grey value on
  const measured = new WeakMap(); // input raster -> { adv, l, r, empty }

  // ink extent in font units (left, right) – cached per input raster object
  function measure(r) {
    let m = measured.get(r);
    if (m) return m;
    let lo = r.w, hi = -1;
    for (let j = 0; j < r.h; j++) {
      const row = j * r.w;
      for (let i = 0; i < lo; i++) if (r.d[row + i] > INK) { lo = i; break; }
      for (let i = r.w - 1; i > hi; i--) if (r.d[row + i] > INK) { hi = i; break; }
    }
    m = hi < 0
      ? { adv: r.adv, l: 0, r: r.adv, empty: true }
      : { adv: r.adv, l: R.ux(lo) - R.res / 2, r: R.ux(hi) + R.res / 2, empty: false };
    measured.set(r, m);
    return m;
  }

  const COUNTS = /[\p{L}\p{N}]/u; // letters and digits set the target, not — @ %
  const widthOf = (m, byInk) => (byInk && !m.empty ? m.r - m.l : m.adv);

  registerNode('equalwidth', {
    label: 'Gleiche Breite', cat: 'Glyph', inputs: ['in'],
    desc: 'Gleicht die Breiten der Glyphen an, ohne sie zu verzerren: schmale Zeichen bekommen mehr Raum, ' +
      'die Form bleibt unverändert. Stärke 1 = alle gleich breit (wie Monospace).',
    params: [
      PS.sel('target', 'Ziel', ['breiteste', 'Durchschnitt', 'fester Wert'], 'breiteste'),
      PS.f('fixed', 'Fester Wert', 100, 1500, 700, 1),
      PS.f('amount', 'Stärke', 0, 1, 1),
      PS.b('widenOnly', 'Nur verbreitern', true),
      PS.sel('align', 'Ausrichtung', ['zentriert', 'links', 'rechts'], 'zentriert'),
      PS.sel('measure', 'Messen nach', ['Tinte', 'Laufweite'], 'Tinte'),
      PS.f('gap', 'Seitenabstand (Tinte)', -100, 300, 40, 1),
    ],
    // the target needs the measurements of all glyphs: with background computing they are
    // collected from all workers (see README.md), otherwise process() measures them itself
    collect: {
      when: val => val('target') !== 'fester Wert',
      chars: env => env.charset.filter(c => COUNTS.test(c)),
      value: r => r && measure(r),
    },
    process(ch, P, inp, env, node) {
      const r = inp(0, ch); if (!r) return null;
      const byInk = P.measure === 'Tinte';
      const m = measure(r);
      if (m.empty && byInk) return r; // space & co. keep their width when measuring ink

      let T;
      if (P.target === 'fester Wert') T = P.fixed;
      else {
        const known = node.state.collected; // Map character -> measure()
        let max = 0, sum = 0, n = 0;
        for (const c of env.charset) {
          if (!COUNTS.test(c)) continue;
          const g = known ? null : inp(0, c);
          const gm = known ? known.get(c) : g && measure(g);
          if (!gm || gm.empty) continue;
          const w = widthOf(gm, byInk);
          if (w > max) max = w;
          sum += w; n++;
        }
        if (!n) return r;
        T = P.target === 'Durchschnitt' ? sum / n : max;
      }

      const w = widthOf(m, byInk);
      const goal = P.widenOnly && w >= T ? w : w + (T - w) * P.amount;
      let adv, dx;
      const f = P.align === 'links' ? 0 : P.align === 'rechts' ? 1 : 0.5;
      if (byInk) {
        // measured on the visible ink: cell = ink width + the same side bearing for every glyph,
        // so the gaps stay even even if earlier effects made the shapes narrower or wider
        adv = Math.max(0, goal + 2 * P.gap);
        dx = P.gap + (goal - w) * f - m.l;
      } else {
        if (Math.abs(goal - w) < 0.5) return r;
        adv = Math.max(0, goal);
        dx = (goal - w) * f;
      }
      if (Math.abs(dx) < 0.5 && Math.abs(adv - r.adv) < 0.5) return r;
      return R.warp(r, (x, y, o) => { o[0] = x - dx; o[1] = y; return o; }, adv);
    },
  });

  I18N.add({
    'Gleiche Breite': 'Equal width',
    'Gleicht die Breiten der Glyphen an, ohne sie zu verzerren: schmale Zeichen bekommen mehr Raum, die Form bleibt unverändert. Stärke 1 = alle gleich breit (wie Monospace).':
      'Evens out glyph widths without distorting them: narrow characters get more room, their shape stays unchanged. Strength 1 = all the same width (like monospace).',
    'Ziel': 'Target', 'breiteste': 'widest', 'Durchschnitt': 'average', 'fester Wert': 'fixed value',
    'Fester Wert': 'Fixed value', 'Stärke': 'Strength', 'Nur verbreitern': 'Widen only',
    'Ausrichtung': 'Alignment', 'zentriert': 'centred', 'links': 'left', 'rechts': 'right',
    'Messen nach': 'Measure by', 'Laufweite': 'advance width', 'Tinte': 'ink',
    'Seitenabstand (Tinte)': 'Side bearing (ink)',
  });
});
