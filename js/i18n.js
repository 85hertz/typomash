'use strict';
// Bilingual UI (English default, German). The German text in the code is the key;
// EN maps it to English. t('… {0} …', a) fills placeholders. Stored values (e.g. select
// options like 'streifen') stay German in patches – only their display is translated.

const I18N = {
  lang: (() => { try { return localStorage.getItem('fontmosh-lang') || 'en'; } catch (e) { return 'en'; } })(),
  en: {
    // ---------------------------------------------------------------- header / static
    'Vorschautext (Zeilenumbruch erlaubt)': 'Preview text (line breaks allowed)',
    'Neu': 'New',
    'Node löschen (Entf)': 'Delete node (Del)',
    '{0} Node(s) kopiert': '{0} node(s) copied',
    '⬆ Datei laden …': '⬆ Load file …',
    'keine Datei': 'no file',
    'Bild konnte nicht gelesen werden': 'Could not read the image',
    'Autosave voll (Bilder zu groß) – bitte „Speichern“ nutzen': 'Autosave is full (images too large) – please use “Save”',
    'Hilfe / Kurzanleitung (F1)': 'Help / quick guide (F1)',
    '{0} Nodes ausgewählt – ziehen verschiebt alle, Entf löscht alle. Parameter erscheinen, wenn eine einzelne Node ausgewählt ist.':
      '{0} nodes selected – drag to move all, Del deletes all. Parameters appear when a single node is selected.',
    'Neues Raster: leert alles, legt Font (zufällig) → Threshold an': 'New patch: clears everything, creates Font (random) → Threshold',
    'Rückgängig (Strg+Z)': 'Undo (Ctrl+Z)',
    'Wiederholen (Strg+Y / Strg+Umschalt+Z)': 'Redo (Ctrl+Y / Ctrl+Shift+Z)',
    'Node hinzufügen (Tab / Rechtsklick)': 'Add node (Tab / right-click)',
    'Alle Effekt-Parameter zufällig setzen': 'Randomize all effect parameters',
    'Patch als JSON speichern': 'Save patch as JSON',
    'Patch speichern': 'Save patch',
    'Öffnen': 'Open',
    'Layout wechseln: Schriftmuster oben, Einstellungen als Fenster (Test)': 'Switch layout: type specimen on top, settings as a floating panel (test)',
    'X und Y verknüpfen: beide ändern sich gemeinsam': 'Link X and Y: both change together',
    'Speichern': 'Save',
    'Font exportieren': 'Export font',
    'Vorschautext': 'Preview text',
    'Alle zeigen': 'Show all',
    'Rechtsklick oder Tab: Node hinzufügen': 'Right-click or Tab: add node',
    'Ausgang auf Eingang ziehen: verbinden': 'Drag output to input: connect',
    'alle Tastenkürzel': 'all shortcuts',
    'Patch-JSON laden': 'Load patch JSON',
    'Patch laden': 'Load patch',
    'Ausgabe als OpenType-Font herunterladen': 'Download output as OpenType font',
    'Rechtsklick / Tab: Node hinzufügen · Ausgang → Eingang ziehen: verbinden · Kabel anklicken: trennen · Kabel rechtsklicken: Node einfügen · Strg+Z / Strg+Y: Undo / Redo · Entf: Node löschen · Umschalt+Ziehen: Rahmenauswahl · Strg+C / Strg+V / Strg+D: kopieren / einfügen / duplizieren · Hintergrund ziehen: verschieben · Mausrad: Zoom · H: alle Nodes zeigen · ◉ = Ausgabe-Node · F1: Hilfe':
      'Right-click / Tab: add node · Drag output → input: connect · Click wire: disconnect · Right-click wire: insert node · Ctrl+Z / Ctrl+Y: undo / redo · Del: delete node · Shift+drag: box select · Ctrl+C / Ctrl+V / Ctrl+D: copy / paste / duplicate · Drag background: pan · Mouse wheel: zoom · H: show all nodes · ◉ = output node · F1: help',
    'Größe': 'Size',
    'Alle Nodes zeigen (Taste H)': 'Show all nodes (key H)',
    '⤢ Alle zeigen': '⤢ Show all',
    'Graustufen-Nodes als Schwarz/Weiß (Grenzwert 0.5) zeigen': 'Show grayscale nodes as black/white (threshold 0.5)',
    'S/W-Vorschau': 'B/W preview',
    'Rasterauflösung: fein = schöner, grob = schneller': 'Raster resolution: fine = nicer, coarse = faster',
    'Auflösung': 'Resolution',
    'grob': 'coarse', 'mittel': 'medium', 'fein': 'fine', 'sehr fein': 'very fine',
    'Glyphen-Raster': 'Glyph grid',
    'Invertiert': 'Inverted',
    'Font-Export': 'Font export',
    'Font wird exportiert': 'Exporting font',
    'Abbrechen': 'Cancel',
    'Switch to English': 'Switch to English',
    'Auf Deutsch umschalten': 'Auf Deutsch umschalten',

    // ---------------------------------------------------------------- editor / inspector
    'Zyklus nicht erlaubt': 'Cycles are not allowed',
    'Google-Fonts-Liste konnte nicht geladen werden (offline?)': 'Could not load the Google Fonts list (offline?)',
    'Upload nicht im Patch gespeichert – Datei neu laden': 'Uploaded font is not stored in the patch – load the file again',
    'Laden fehlgeschlagen: {0}': 'Loading failed: {0}',
    'Font konnte nicht gelesen werden (WOFF2 wird nicht unterstützt): {0}': 'Could not read the font (WOFF2 is not supported): {0}',
    'Deaktivieren / Bypass (Taste B)': 'Disable / bypass (key B)',
    'Blind schalten: keine Miniatur, das Ergebnis läuft normal weiter (Taste M)': 'Blind: no thumbnail, the result is passed on as usual (key M)',
    'Als Ausgabe setzen (Vorschau + Export)': 'Set as output (preview + export)',
    'lädt …': 'loading …',
    'deaktiviert (Bypass)': 'disabled (bypass)',
    'Node auswählen, um Parameter zu bearbeiten.': 'Select a node to edit its parameters.',
    'Einstellungen': 'Settings',
    'Schließen – zurück an den Standardplatz': 'Close – back to the default place',
    'Parameter zufällig setzen': 'Randomize parameters',
    'Löschen': 'Delete',
    'Neuer Zufallswert': 'New random value',
    'Pro Glyph mit einer Quelle (Noise, Gradient, Font) modulieren': 'Modulate per glyph with a source (Noise, Gradient, Font)',
    'Erst eine Quelle anlegen: Noise, Gradient oder Font (Rechtsklick → Source)': 'Add a source first: Noise, Gradient or Font (right-click → Source)',
    'Quelle': 'Source',
    'Tiefe': 'Depth',
    'negativ = invertiert': 'negative = inverted',
    '{0} (Datei)': '{0} (file)',
    'Google Font suchen …': 'Search Google Fonts …',
    'Zufällige Google Font': 'Random Google Font',
    '⬆ Eigene Font-Datei laden': '⬆ Load your own font file',
    'Liste lädt …': 'List loading …',
    'Keine Treffer': 'No matches',
    'Schriftliste lädt …': 'Font list loading …',
    'Kein Ausgabe-Node (◉) gesetzt': 'No output node (◉) set',
    'Graustufen': 'grayscale',
    'Konturen': 'outlines',
    '#{0} {1} · {2} Glyphen': '#{0} {1} · {2} glyphs',
    'rechnet … {0}/{1}': 'computing … {0}/{1}',
    'Die Berechnung läuft im Hintergrund auf {0} Prozessorkern(en).': 'Computing runs in the background on {0} processor core(s).',

    // ---------------------------------------------------------------- export / toolbar
    'Kein Ausgabe-Node gesetzt': 'No output node set',
    'Hinweis: {0} pausierte Node(s) werden beim Export übersprungen.': 'Note: {0} paused node(s) are skipped in the export.',
    // ---------------------------------------------------------------- watchdog
    'pausiert – rechnet zu lange': 'paused – computing too long',
    'Vorschau pausiert': 'Preview paused',
    'Vorschau pausiert, bis du den Regler loslässt': 'Preview paused until you release the slider',
    '{0} rechnet ungewöhnlich lange (über {1} s) und wurde pausiert. Einstellungen verringern, dann in den Einstellungen „Fortsetzen“ klicken.':
      '{0} is computing unusually long (over {1} s) and was paused. Lower its settings, then click "Resume" in the settings.',
    'Diese Node ist pausiert, weil sie ungewöhnlich lange gerechnet hat. Sie gibt ihren ersten Eingang unverändert weiter. Verringere am besten die aufwendigen Einstellungen und klicke dann auf „Fortsetzen“.':
      'This node is paused because it computed unusually long. It passes its first input through unchanged. Best lower the demanding settings, then click "Resume".',
    '▶ Fortsetzen': '▶ Resume',
    'Glyphen berechnen … {0} / {1}': 'Computing glyphs … {0} / {1}',
    'Glyphen berechnen … {0} / {1}  ·  „{2}“': 'Computing glyphs … {0} / {1}  ·  "{2}"',
    'Export abgebrochen': 'Export cancelled',
    'Font-Datei schreiben …': 'Writing font file …',
    'Fertig': 'Done',
    'Exportiert: {0} ({1} Glyphen)': 'Exported: {0} ({1} glyphs)',
    'Export fehlgeschlagen: {0}': 'Export failed: {0}',
    'Neues Raster anlegen?\n\nAlle Nodes und Verbindungen werden entfernt (mit Strg+Z rückgängig zu machen). Text und Vorschau-Einstellungen bleiben.':
      'Start a new patch?\n\nAll nodes and connections will be removed (can be undone with Ctrl+Z). Text and preview settings are kept.',
    'Neues Raster · {0}': 'New patch · {0}',
    'Patch geladen': 'Patch loaded',
    'Patch ungültig: {0}': 'Invalid patch: {0}',

    // node-specific texts live in the plugins (js/nodes/*.js, I18N.add)
  },
};

// Node plugins bring their own English texts: I18N.add({ 'Deutsch': 'English', … })
I18N.add = dict => Object.assign(I18N.en, dict);

function t(s, ...args) {
  let r = I18N.lang === 'de' ? s : (I18N.en[s] ?? s);
  if (args.length) r = r.replace(/\{(\d+)\}/g, (m, i) => (args[+i] !== undefined ? args[+i] : m));
  return r;
}

// Static markup: translates text nodes and title / placeholder / aria-label attributes inside the
// given containers. The German original is remembered, so switching back and forth works.
const i18nOrig = new WeakMap();
function applyStaticI18n(roots, skip) {
  document.documentElement.lang = I18N.lang;
  const tr = s => { const k = s.trim(); if (!k) return s; return s.replace(k, t(k)); };
  for (const root of roots) {
    if (!root) continue;
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      // skip listed ids (dynamic text) and the textarea's content (the user's text), not its tooltip
      acceptNode: n => ((n.nodeType === 1 && skip.includes(n.id)) || (n.nodeType === 3 && n.parentNode.tagName === 'TEXTAREA')
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    for (let n = walk.currentNode; n; n = walk.nextNode()) {
      if (n.nodeType === 3) {
        if (!i18nOrig.has(n)) i18nOrig.set(n, n.nodeValue);
        n.nodeValue = tr(i18nOrig.get(n));
      } else {
        let o = i18nOrig.get(n);
        if (!o) { o = {}; for (const a of ['title', 'placeholder', 'aria-label']) if (n.hasAttribute(a)) o[a] = n.getAttribute(a); i18nOrig.set(n, o); }
        for (const a in o) n.setAttribute(a, tr(o[a]));
      }
    }
  }
}
