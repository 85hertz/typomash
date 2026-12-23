'use strict';
// Pixelate (Distort) – TypoMash node plugin. See README.md in this folder.

shared(() => {
registerNode('pixelate', {
  label: 'Pixelate', cat: 'Distort', inputs: ['in', 'Maske'],
  desc: 'Mosaik / Blockpixel. Mit Maske (2. Eingang) wechselt die Blockgröße stufenweise: weiß = volle Blockgröße, schwarz = unverändert.',
  params: [PS.f('sx', 'Block X', 1, 300, 50, 1), PS.f('sy', 'Block Y', 1, 300, 50, 1)],
  process(ch, P, inp) {
    const r = inp(0, ch); if (!r) return null;
    const px = (sx, sy) => R.warp(r, (x, y, o) => { o[0] = (Math.floor(x / sx) + 0.5) * sx; o[1] = (Math.floor(y / sy) + 0.5) * sy; return o; });
    const m = inp(1, ch);
    if (!m) return px(P.sx, P.sy);
    // hard steps between 4 block sizes (crossfading would ghost two block grids)
    return maskLevels(r, m, 4, f => px(Math.max(1, P.sx * f), Math.max(1, P.sy * f)), false);
  },
});

I18N.add({
  "Maske": "Mask",
  "Mosaik / Blockpixel. Mit Maske (2. Eingang) wechselt die Blockgröße stufenweise: weiß = volle Blockgröße, schwarz = unverändert.": "Mosaic / block pixels. With a mask (2nd input) the block size changes in steps: white = full block size, black = unchanged.",
});
});
