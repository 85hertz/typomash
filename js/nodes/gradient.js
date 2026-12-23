'use strict';
// Gradient (Source) – TypoMash node plugin. See README.md in this folder.

shared(() => {
registerNode('gradient', {
  label: 'Gradient', cat: 'Source', inputs: [],
  desc: 'Verlauf (linear, radial, Streifen) – praktisch als Blend-Maske für weiche Überblendungen. Als Mod-Quelle zählt der Wert in der Glyphenmitte; damit er sich pro Glyph unterscheidet, „Pro Glyph versetzt“ aktivieren (im Modus „streifen“ verteilen sich die Werte am gleichmäßigsten).',
  params: [
    PS.sel('mode', 'Art', ['linear', 'radial', 'streifen'], 'linear'),
    PS.f('angle', 'Winkel °', -180, 180, 0, 0.1),
    PS.f('pos', 'Position', -1000, 1000, 0, 1),
    PS.f('size', 'Weite / Periode', 10, 2000, 500, 1),
    PS.f('width', 'Breite (Laufweite)', 100, 1500, 600, 1),
    PS.b('perGlyph', 'Pro Glyph versetzt', false),
  ],
  process(ch, P, inp, env) {
    const a = (P.angle * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
    const cx = P.width / 2, cy = pivotY(env);
    const shift = P.perGlyph ? (Math.max(0, env.charset.indexOf(ch)) * 37) % P.size : 0;
    const m = env.metrics;
    return R.fromCell((x, y) => {
      const dx = x - cx, dy = y - cy;
      if (P.mode === 'radial') return clamp01(1 - (Math.hypot(dx, dy) - P.pos) / P.size);
      const t = dx * ca + dy * sa - P.pos + shift;
      if (P.mode === 'streifen') return 0.5 + 0.5 * Math.sin((t / P.size) * Math.PI * 2);
      return clamp01(0.5 + t / P.size);
    }, P.width, m);
  },
  // modulation value per glyph = gradient value in the glyph centre
  // (differs between glyphs only with "Pro Glyph versetzt" or a radial/stripe offset)
  sample(ch, P, env) {
    const shift = P.perGlyph ? (Math.max(0, env.charset.indexOf(ch)) * 37) % P.size : 0;
    if (P.mode === 'radial') return clamp01(1 + P.pos / P.size);
    const t = -P.pos + shift;
    if (P.mode === 'streifen') return 0.5 + 0.5 * Math.sin((t / P.size) * Math.PI * 2);
    return clamp01(0.5 + t / P.size);
  },
});

I18N.add({
  "Verlauf (linear, radial, Streifen) – praktisch als Blend-Maske für weiche Überblendungen. Als Mod-Quelle zählt der Wert in der Glyphenmitte; damit er sich pro Glyph unterscheidet, „Pro Glyph versetzt“ aktivieren (im Modus „streifen“ verteilen sich die Werte am gleichmäßigsten).": "Gradient (linear, radial, stripes) – handy as a Blend mask for soft crossfades. As a mod source, the value at the glyph centre counts; to make it differ per glyph, enable \"Offset per glyph\" (in \"stripes\" mode the values spread most evenly).",
  "Art": "Type",
  "streifen": "stripes",
  "Winkel °": "Angle °",
  "Weite / Periode": "Size / period",
  "Breite (Laufweite)": "Width (advance)",
  "Pro Glyph versetzt": "Offset per glyph",
});
});
