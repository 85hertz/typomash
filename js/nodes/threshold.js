'use strict';
// Threshold (Output) – TypoMash node plugin. See README.md in this folder.

shared(() => {
registerNode('threshold', {
  label: 'Threshold', cat: 'Output', inputs: ['in'], vectorOut: true,
  desc: 'Wandelt das Graustufenbild mit einstellbarem Grenzwert in Schwarz/Weiß-Konturen um. Daraus wird die Schrift exportiert.',
  params: [
    PS.f('thr', 'Grenzwert', 0.01, 0.99, 0.5),
    PS.i('smooth', 'Glättung', 0, 4, 2),
    PS.b('invert', 'Invertieren', false),
  ],
  process(ch, P, inp, env) {
    const r = inp(0, ch); if (!r) return null;
    return R.toGlyph(r, P.thr, Math.round(P.smooth), P.invert, env.metrics);
  },
});

I18N.add({
  "Wandelt das Graustufenbild mit einstellbarem Grenzwert in Schwarz/Weiß-Konturen um. Daraus wird die Schrift exportiert.": "Converts the grayscale image into black/white outlines with an adjustable threshold. The font is exported from this.",
  "Grenzwert": "Threshold",
  "Glättung": "Smoothing",
  "Invertieren": "Invert",
});
});
