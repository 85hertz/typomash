'use strict';
// Font (Source) – TypoMash node plugin. See README.md in this folder.

shared(() => {
registerNode('font', {
  label: 'Font', cat: 'Source', inputs: [],
  desc: 'Lädt eine Google-Font (via Fontsource) oder eine eigene .ttf/.otf/.woff-Datei und rastert sie in Graustufen. Als Mod-Quelle zählt, wie dicht eine Glyphe ihre Zelle (Laufweite × Höhe) mit Tinte füllt – über den Zeichensatz normiert: hellste Glyphe = 0, dichteste = 1.',
  params: [
    { id: 'family', label: 'Schrift', type: 'font', def: 'roboto' },
    { id: 'weight', label: 'Gewicht', type: 'weight', def: 400 },
    PS.b('italic', 'Kursiv', false),
  ],
  process(ch, P, inp, env, node) {
    const f = node.state.font;
    if (!f) return null;
    const key = ch + '@' + R.res;
    if (!f.rcache.has(key)) {
      const g = sourceGlyph(f, ch);
      f.rcache.set(key, g ? R.fromGlyph(g) : null);
    }
    return f.rcache.get(key);
  },
  // modulation value per glyph = ink coverage of the glyph, normalised over the charset
  // (lightest glyph = 0, darkest = 1)
  sample(ch, P, env, node) {
    const f = node.state.font;
    if (!f) return null;
    const cov = c => {
      const key = c + '@' + R.res;
      if (!f.cov) f.cov = new Map();
      if (!f.cov.has(key)) {
        // the raster is only kept if it is shown anyway: all glyphs of a font need a lot of memory
        const g = sourceGlyph(f, c), r = f.rcache.get(key) || (g ? R.fromGlyph(g) : null);
        let v = null;
        if (r) {
          const m = R.cellMask(r, env.metrics);
          let s = 0, n = 0;
          for (let k = 0; k < m.length; k++) if (m[k]) { s += r.d[k]; n++; }
          v = n ? s / n : 0;
        }
        f.cov.set(key, v);
      }
      return f.cov.get(key);
    };
    const rk = 'range@' + R.res;
    if (!f.cov || !f.cov.has(rk)) {
      let lo = Infinity, hi = -Infinity;
      for (const c of env.charset) { const v = cov(c); if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
      f.cov.set(rk, [lo, hi]);
    }
    const v = cov(ch);
    if (v == null) return null;
    const [lo, hi] = f.cov.get(rk);
    return hi > lo ? (v - lo) / (hi - lo) : 0.5;
  },
});

I18N.add({
  "Lädt eine Google-Font (via Fontsource) oder eine eigene .ttf/.otf/.woff-Datei und rastert sie in Graustufen. Als Mod-Quelle zählt, wie dicht eine Glyphe ihre Zelle (Laufweite × Höhe) mit Tinte füllt – über den Zeichensatz normiert: hellste Glyphe = 0, dichteste = 1.": "Loads a Google Font (via Fontsource) or your own .ttf/.otf/.woff file and rasterizes it in grayscale. As a mod source, the value is how densely a glyph fills its cell (advance × height) with ink – normalized over the character set: lightest glyph = 0, densest = 1.",
  "Schrift": "Font",
  "Gewicht": "Weight",
  "Kursiv": "Italic",
});
});
