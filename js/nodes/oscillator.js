'use strict';
// Welle / Oscillator (Source) – TypoMash node plugin. See README.md in this folder.
// A periodic wave across the glyph cell, like an oscillator: sine, triangle, saw, square or
// pulse. Octaves stack the same wave at multiples of the frequency with falling amplitude
// (like fractal noise).

shared(() => {
  const TAU = Math.PI * 2;
  const frac = v => v - Math.floor(v);

  // one period, phase p in 0..1 -> value in -1..1
  function wave(form, p, pw) {
    switch (form) {
      case 'Dreieck': return 1 - 4 * Math.abs(p - 0.5);
      case 'Sägezahn': return 2 * p - 1;
      case 'Rechteck': return p < 0.5 ? 1 : -1;
      case 'Puls': return p < pw ? 1 : -1;
      default: return Math.sin(p * TAU);
    }
  }

  // Where this glyph's cell sits on one long, continuous strip (in font units):
  // "über den Text": cells side by side in preview-text order (a repeated letter uses its first
  // place; letters not in the text follow after it in character-set order). "über den Zeichensatz":
  // in character-set order, independent of the text. "je Glyphe": every cell starts at 0.
  function cellX(ch, P, env) {
    if (P.flow === 'je Glyphe') return 0;
    const set = env.charset, ci = Math.max(0, set.indexOf(ch));
    if (P.flow === 'über den Zeichensatz') return ci * P.width;
    const text = Array.from(env.text || ''), ti = text.indexOf(ch);
    return (ti >= 0 ? ti : text.length + ci) * P.width;
  }

  function makeField(ch, P, env) {
    const a = (P.angle * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
    // the wave starts at the left edge of the (first) cell, so with 0.5 periods per glyph the
    // glyph centres fall exactly on the middle of the high and low halves
    const cx = -cellX(ch, P, env), cy = pivotY(env);
    const f0 = P.unit === 'Geviert' ? P.freq / 1000 : P.freq / P.width; // periods per em or per glyph cell
    const shift = P.perGlyph ? Math.max(0, env.charset.indexOf(ch)) * 0.137 : 0;
    const oct = Math.max(1, Math.round(P.octaves));
    let norm = 0;
    for (let o = 0, amp = 1; o < oct; o++, amp *= P.gain) norm += amp;
    const pw = P.pulse, form = P.form;
    return (x, y) => {
      const dx = x - cx, dy = y - cy;
      let t = dx * ca + dy * sa;                       // along the wave
      let v = 0, amp = 1, f = f0;
      for (let o = 0; o < oct; o++, amp *= P.gain, f *= P.lac) v += amp * wave(form, frac(t * f + P.phase + shift + o * 0.31), pw);
      return clamp01(0.5 + 0.5 * (v / norm) * P.amp + P.offset);
    };
  }

  registerNode('oscillator', {
    label: 'Welle', cat: 'Source', inputs: [], usesText: true,
    desc: 'Periodische Welle wie ein Oszillator: Sinus, Dreieck, Sägezahn, Rechteck oder Puls. „Verlauf über den Text“ lässt sie durchgehend über alle Glyphen laufen (jede Glyphe ist ein Abschnitt der Breite „Breite“), z. B. um eine Veränderung über den ganzen Text zu steuern. Oktaven legen dieselbe Welle mit höherer Frequenz und kleinerer Amplitude darüber. Tipp: Rechteck mit Frequenz 0,5 pro Glyphe wechselt von Glyphe zu Glyphe zwischen hell und dunkel. ' +
      'Als Maske, Displace-Map, Attraction-Feld oder Mod-Quelle (Wert in der Glyphenmitte; mit „Pro Glyph versetzt“ unterschiedlich je Glyph).',
    params: [
      PS.sel('form', 'Wellenform', ['Sinus', 'Dreieck', 'Sägezahn', 'Rechteck', 'Puls'], 'Sinus'),
      PS.sel('flow', 'Verlauf', ['über den Text', 'über den Zeichensatz', 'je Glyphe'], 'über den Text'),
      PS.f('freq', 'Frequenz', 0.01, 40, 3, 0.01),
      PS.sel('unit', 'Frequenz pro', ['Glyphe', 'Geviert'], 'Glyphe'),
      PS.f('phase', 'Phase', 0, 1, 0, 0.001),
      PS.f('angle', 'Winkel °', -180, 180, 0, 0.1),
      PS.i('octaves', 'Oktaven', 1, 8, 1),
      PS.f('lac', 'Frequenz je Oktave ×', 1.1, 4, 2, 0.01),
      PS.f('gain', 'Amplitude je Oktave ×', 0, 1, 0.5, 0.01),
      PS.f('amp', 'Amplitude', 0, 2, 1, 0.01),
      PS.f('offset', 'Versatz (hell/dunkel)', -1, 1, 0, 0.01),
      PS.f('pulse', 'Pulsbreite', 0.01, 0.99, 0.25, 0.01),
      PS.f('width', 'Breite (Laufweite)', 100, 1500, 600, 1),
      PS.b('perGlyph', 'Pro Glyph versetzt', false),
    ],
    process(ch, P, inp, env) {
      const fn = makeField(ch, P, env), m = env.metrics;
      return R.fromCell(fn, P.width, m);
    },
    // modulation value per glyph = wave value in the glyph centre
    sample(ch, P, env) {
      return makeField(ch, P, env)(P.width / 2, pivotY(env));
    },
  });

  I18N.add({
    'Welle': 'Wave source',
    'Periodische Welle wie ein Oszillator: Sinus, Dreieck, Sägezahn, Rechteck oder Puls. „Verlauf über den Text“ lässt sie durchgehend über alle Glyphen laufen (jede Glyphe ist ein Abschnitt der Breite „Breite“), z. B. um eine Veränderung über den ganzen Text zu steuern. Oktaven legen dieselbe Welle mit höherer Frequenz und kleinerer Amplitude darüber. Tipp: Rechteck mit Frequenz 0,5 pro Glyphe wechselt von Glyphe zu Glyphe zwischen hell und dunkel. Als Maske, Displace-Map, Attraction-Feld oder Mod-Quelle (Wert in der Glyphenmitte; mit „Pro Glyph versetzt“ unterschiedlich je Glyph).':
      'Periodic wave like an oscillator: sine, triangle, saw, square or pulse. "Flow across the text" runs it continuously over all glyphs (each glyph is a section of the width "Width"), e.g. to drive a change across the whole text. Octaves stack the same wave at higher frequency and lower amplitude. Tip: square at frequency 0.5 per glyph alternates between light and dark from glyph to glyph. Use it as a mask, displace map, attraction field or mod source (value at the glyph centre; differs per glyph with "Offset per glyph").',
    'Wellenform': 'Waveform', 'Sinus': 'sine', 'Dreieck': 'triangle', 'Sägezahn': 'saw', 'Rechteck': 'square', 'Puls': 'pulse',
    'Frequenz': 'Frequency', 'Frequenz pro': 'Frequency per', 'Glyphe': 'glyph', 'Geviert': 'em (1000 units)', 'Phase': 'Phase', 'Oktaven': 'Octaves',
    'Frequenz je Oktave ×': 'Frequency per octave ×', 'Amplitude je Oktave ×': 'Amplitude per octave ×',
    'Amplitude': 'Amplitude', 'Versatz (hell/dunkel)': 'Offset (light/dark)', 'Pulsbreite': 'Pulse width',
    'Verlauf': 'Flow', 'über den Text': 'across the text',
    'über den Zeichensatz': 'across the character set', 'je Glyphe': 'per glyph',
  });
});
