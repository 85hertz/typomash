'use strict';
// Blur (Filter) – TypoMash node plugin. See README.md in this folder.

shared(() => {
registerNode('blur', {
  label: 'Blur', cat: 'Filter', inputs: ['in', 'Maske'],
  desc: 'Weichzeichner – getrennt für X und Y (ungleich = Bewegungsunschärfe). Mit Maske (2. Eingang, z.B. Gradient oder Noise) ändert sich der Radius pro Pixel: weiß = voller Radius, schwarz = scharf.',
  params: [
    PS.f('rx', 'Radius X', 0, 300, 30, 0.5),
    PS.f('ry', 'Radius Y', 0, 300, 30, 0.5),
  ],
  process(ch, P, inp) {
    const r = inp(0, ch); if (!r) return null;
    const m = inp(1, ch);
    if (!m) return R.blur(r, P.rx / R.res, P.ry / R.res);
    // variable radius: blur levels 0, 1/3, 2/3, 1 of the radius, crossfaded per pixel by the mask
    return maskLevels(r, m, 3, f => R.blur(r, P.rx * f / R.res, P.ry * f / R.res));
  },
});

I18N.add({
  "Maske": "Mask",
  "Weichzeichner – getrennt für X und Y (ungleich = Bewegungsunschärfe). Mit Maske (2. Eingang, z.B. Gradient oder Noise) ändert sich der Radius pro Pixel: weiß = voller Radius, schwarz = scharf.": "Blur – separate for X and Y (unequal = motion blur). With a mask (2nd input, e.g. Gradient or Noise) the radius changes per pixel: white = full radius, black = sharp.",
});
});
