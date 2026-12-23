'use strict';
// Grow / Shrink (Filter) – TypoMash node plugin. See README.md in this folder.

shared(() => {
registerNode('grow', {
  label: 'Grow / Shrink', cat: 'Filter', inputs: ['in', 'Maske'],
  desc: 'Dilatation (positiv, fetter) bzw. Erosion (negativ, magerer) in Graustufen. Mit Maske (2. Eingang) wirkt die Stärke pro Pixel: weiß = volle Stärke, schwarz = unverändert.',
  params: [PS.f('amount', 'Stärke', -150, 150, 20, 0.5)],
  process(ch, P, inp) {
    const r = inp(0, ch); if (!r) return null;
    const m = inp(1, ch);
    if (!m) return R.morph(r, P.amount / R.res);
    return maskLevels(r, m, 4, f => R.morph(r, P.amount * f / R.res));
  },
});

I18N.add({
  "Maske": "Mask",
  "Dilatation (positiv, fetter) bzw. Erosion (negativ, magerer) in Graustufen. Mit Maske (2. Eingang) wirkt die Stärke pro Pixel: weiß = volle Stärke, schwarz = unverändert.": "Dilation (positive, bolder) or erosion (negative, lighter) in grayscale. With a mask (2nd input) the amount works per pixel: white = full amount, black = unchanged.",
  "Stärke": "Amount",
});
});
