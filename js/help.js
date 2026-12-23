'use strict';
// Short user guide (German / English). The node reference at the end is generated from the
// node plugins (label + desc), so new plugins show up automatically.

const HELP = {
  de: `
<h2>TypoMash – Kurzanleitung</h2>
<p>TypoMash verfremdet Schriften wie Datamoshing im Video. Jede Glyphe wird als Graustufenbild
durch eine Kette von Nodes geschickt. Am Ende macht die <b>Threshold</b>-Node daraus wieder Umrisse,
die du als Font-Datei exportierst.</p>
<p class="flow"><span class="c-source">Font</span> → <span class="c-distort">Effekte (Graustufen)</span> → <span class="c-out">Threshold</span> → Font exportieren</p>

<h3>Erste Schritte</h3>
<ol>
  <li>Den Vorschautext über der Vorschau eingeben.</li>
  <li><b>Neu</b> legt eine zufällige Google-Font und eine Threshold-Node an.</li>
  <li>Font-Node anklicken: Im Einstellungsfenster unten eine Schrift suchen und das Gewicht wählen, oder eine eigene .ttf/.otf/.woff laden.</li>
  <li>Effekte einfügen: <b>Rechtsklick auf ein Kabel</b> und eine Node wählen. Sie wird direkt in die Verbindung gesetzt.</li>
  <li>Regler im Einstellungsfenster bewegen. Der Streifen oben zeigt die Ausgabe-Node (◉). Ist der Text länger als das Fenster, scrollst du ihn quer, auch indem du ihn mit gedrückter Maustaste ziehst.</li>
  <li>Das Einstellungsfenster lässt sich am Anfasser oben oder an seiner Kopfzeile verschieben. Danach ist es einspaltig, bleibt immer offen und zeigt die jeweils ausgewählte Node. Am linken oder rechten Rand ziehen ändert seine Breite. <b>✕</b> setzt es wieder an den Standardplatz unten.</li>
  <li><b>Font exportieren</b> lädt die Ausgabe als Schrift herunter.</li>
</ol>

<h3>Nodes bedienen</h3>
<table>
  <tr><td>Rechtsklick / Tab</td><td>Node hinzufügen (Menü nach Kategorien)</td></tr>
  <tr><td>Rechtsklick auf Kabel</td><td>Node in die Verbindung einfügen</td></tr>
  <tr><td>Ausgang → Eingang ziehen</td><td>verbinden</td></tr>
  <tr><td>Kabel anklicken</td><td>trennen (am Eingang ziehen = umstecken)</td></tr>
  <tr><td>⏻ / Taste B</td><td>Node deaktivieren (Bypass): das Signal läuft unverändert durch</td></tr>
  <tr><td>Auge / Taste M</td><td>Node blind schalten: keine Miniatur, das Ergebnis läuft normal weiter</td></tr>
  <tr><td>◉</td><td>Als Ausgabe setzen (Vorschau + Export); erneut klicken = zurück zur vorherigen Ausgabe</td></tr>
  <tr><td>🗑 / Entf</td><td>Node löschen. Die Verbindung davor und danach bleibt erhalten.</td></tr>
  <tr><td>Umschalt + Ziehen</td><td>Rahmen aufziehen: mehrere Nodes auswählen</td></tr>
  <tr><td>Umschalt + Klick</td><td>Node zur Auswahl hinzufügen / entfernen</td></tr>
  <tr><td>Strg+A</td><td>alle Nodes auswählen</td></tr>
  <tr><td>Strg+C · Strg+V</td><td>ausgewählte Nodes kopieren · an der Mausposition einfügen (mit ihren Verbindungen untereinander)</td></tr>
  <tr><td>Strg+D</td><td>ausgewählte Nodes duplizieren – die Eingänge von außen bleiben verbunden</td></tr>
  <tr><td>Hintergrund ziehen · Mausrad</td><td>verschieben · zoomen</td></tr>
  <tr><td>H / ⤢</td><td>alle Nodes zeigen</td></tr>
  <tr><td>Strg+Z · Strg+Y</td><td>rückgängig · wiederholen</td></tr>
  <tr><td>F1 / ?</td><td>diese Hilfe</td></tr>
</table>

<h3>Parameter</h3>
<ul>
  <li><b>Regler und Zahlenfeld</b>: Wert ändern. <b>🎲</b> beim Seed würfelt neu.</li>
  <li><b>mod</b>: Der Parameter wird <i>pro Glyphe</i> von einer Quellnode (Noise, Gradient, Font) gesteuert. So bekommt jeder Buchstabe einen eigenen Wert. Die Tiefe kann negativ sein, dann wirkt die Steuerung invertiert.</li>
  <li><b>Masken-Eingänge</b> (z. B. bei Blur, Grow, Displace, Pixelate, Swirl) steuern den Effekt <i>pro Pixel</i>: weiß = voller Effekt, schwarz = keiner. Gut geeignet sind Gradient oder Noise.</li>
  <li><b>🎲 Mash</b> würfelt alle Parameter der gewählten Node. <b>Reset</b> setzt die Standardwerte.</li>
  <li><b>Berechnung im Hintergrund</b>: Die Buchstaben werden im Hintergrund auf mehreren Prozessorkernen berechnet, deshalb bleibt alles bedienbar, auch während du an einem Regler ziehst. Jeder Buchstabe zeigt seine letzte Fassung, bis die neue fertig ist. Dauert es länger, steht rechts über der Vorschau, wie viele schon fertig sind. Kann ein Browser das nicht, rechnet die Seite selbst. Dann pausiert die große Vorschau, während du einen langsamen Regler ziehst.</li>
  <li><b>Pausiert</b>: Rechnet eine Node ungewöhnlich lange (über 3 Sekunden pro Änderung), wird sie pausiert und gibt ihren Eingang unverändert weiter. Einstellungen verringern, dann in den Einstellungen <b>▶ Fortsetzen</b> klicken.</li>
</ul>

<h3>Vorschau</h3>
<p><b>Größe</b> skaliert die Vorschau. <b>S/W-Vorschau</b> zeigt Graustufen-Nodes so, wie Threshold sie bei 0.5 schneiden würde.
<b>Auflösung</b> bestimmt die Rasterfeinheit (fein = schöner, grob = schneller) und gilt auch für den Export.</p>

<h3>Speichern und Export</h3>
<ul>
  <li>Der Patch wird automatisch im Browser gespeichert. <b>Speichern</b> schreibt ihn als JSON-Datei, <b>Öffnen</b> liest ihn ein.</li>
  <li>Der Export enthält A–Z, a–z, Ziffern, Satzzeichen, Umlaute und Akzente sowie alle Zeichen aus dem Vorschautext.</li>
  <li>Exportiert wird immer die Ausgabe-Node (◉). Ist sie keine Threshold-Node, wird automatisch bei 0.5 geschnitten.</li>
</ul>

<h3>Eigene Nodes</h3>
<p>Jede Node ist eine eigene Datei in <code>js/nodes/</code>. Wie du eine neue anlegst, steht in <code>js/nodes/README.md</code>.</p>
`,
  en: `
<h2>TypoMash – quick guide</h2>
<p>TypoMash mangles typefaces the way datamoshing mangles video. Every glyph is sent through a chain
of nodes as a greyscale image. At the end, the <b>Threshold</b> node turns it back into outlines that
you export as a font file.</p>
<p class="flow"><span class="c-source">Font</span> → <span class="c-distort">effects (greyscale)</span> → <span class="c-out">Threshold</span> → Export font</p>

<h3>Getting started</h3>
<ol>
  <li>Type the preview text above the preview.</li>
  <li><b>New</b> creates a random Google font and a Threshold node.</li>
  <li>Click the Font node: in the settings panel at the bottom, search for a typeface and choose the weight, or load your own .ttf/.otf/.woff.</li>
  <li>Add effects: <b>right-click a wire</b> and pick a node. It is inserted straight into that connection.</li>
  <li>Move the sliders in the settings panel. The strip at the top shows the output node (◉). If the text is longer than the window, scroll it sideways, also by dragging it with the mouse.</li>
  <li>Drag the settings panel by the grip at the top or by its header to move it. It then becomes one column, stays open and shows whichever node is selected. Drag its left or right edge to change its width. <b>✕</b> puts it back at its default place at the bottom.</li>
  <li><b>Export font</b> downloads the output as a font.</li>
</ol>

<h3>Working with nodes</h3>
<table>
  <tr><td>Right-click / Tab</td><td>add a node (menu by category)</td></tr>
  <tr><td>Right-click a wire</td><td>insert a node into that connection</td></tr>
  <tr><td>Drag output → input</td><td>connect</td></tr>
  <tr><td>Click a wire</td><td>disconnect (drag from an input to re-plug)</td></tr>
  <tr><td>⏻ / key B</td><td>disable a node (bypass): the signal passes through unchanged</td></tr>
  <tr><td>Eye / key M</td><td>make a node blind: no thumbnail, its result is passed on as usual</td></tr>
  <tr><td>◉</td><td>set as output (preview + export); click again = back to the previous output</td></tr>
  <tr><td>🗑 / Del</td><td>delete a node. The connection before and after it is kept.</td></tr>
  <tr><td>Shift + drag</td><td>draw a box: select several nodes</td></tr>
  <tr><td>Shift + click</td><td>add a node to / remove it from the selection</td></tr>
  <tr><td>Ctrl+A</td><td>select all nodes</td></tr>
  <tr><td>Ctrl+C · Ctrl+V</td><td>copy the selected nodes · paste them at the mouse position (with the connections between them)</td></tr>
  <tr><td>Ctrl+D</td><td>duplicate the selected nodes – inputs from outside stay connected</td></tr>
  <tr><td>Drag background · mouse wheel</td><td>pan · zoom</td></tr>
  <tr><td>H / ⤢</td><td>show all nodes</td></tr>
  <tr><td>Ctrl+Z · Ctrl+Y</td><td>undo · redo</td></tr>
  <tr><td>F1 / ?</td><td>this help</td></tr>
</table>

<h3>Parameters</h3>
<ul>
  <li><b>Slider and number field</b>: change the value. <b>🎲</b> next to Seed rolls a new one.</li>
  <li><b>mod</b>: the parameter is controlled <i>per glyph</i> by a source node (Noise, Gradient, Font), so every letter gets its own value. A negative depth inverts the control.</li>
  <li><b>Mask inputs</b> (e.g. on Blur, Grow, Displace, Pixelate, Swirl) control the effect <i>per pixel</i>: white = full effect, black = none. Gradient or Noise work well here.</li>
  <li><b>🎲 Mash</b> randomises all parameters of the selected node. <b>Reset</b> restores the defaults.</li>
  <li><b>Background computing</b>: the letters are computed in the background on several processor cores, so everything stays responsive, even while you drag a slider. Each letter shows its last version until the new one is ready. If it takes longer, the line above the preview on the right shows how many are done. If a browser cannot do this, the page computes everything itself. The large preview then pauses while you drag a slow slider.</li>
  <li><b>Paused</b>: if a node computes unusually long (over 3 seconds per change), it is paused and passes its input through unchanged. Lower its settings, then click <b>▶ Resume</b> in the settings.</li>
</ul>

<h3>Preview</h3>
<p><b>Size</b> scales the preview. <b>B/W preview</b> shows greyscale nodes as Threshold would cut them at 0.5.
<b>Resolution</b> sets the raster detail (fine = nicer, coarse = faster) and also applies to the export.</p>

<h3>Saving and export</h3>
<ul>
  <li>The patch is saved in the browser automatically. <b>Save</b> writes it to a JSON file, <b>Open</b> reads one.</li>
  <li>The export contains A–Z, a–z, digits, punctuation, umlauts and accents, plus every character in the preview text.</li>
  <li>The output node (◉) is always what gets exported. If it is not a Threshold node, it is cut at 0.5 automatically.</li>
</ul>

<h3>Your own nodes</h3>
<p>Every node is its own file in <code>js/nodes/</code>. <code>js/nodes/README.md</code> explains how to add one.</p>
`,
};

function helpNodeReference() {
  const head = I18N.lang === 'de' ? 'Alle Nodes' : 'All nodes';
  let h = `<h3>${head}</h3>`;
  for (const cat of CATEGORIES) {
    const list = Object.values(NODE_TYPES).filter(T => T.cat === cat);
    if (!list.length) continue;
    h += `<h4 class="cat-${cat}">${esc(cat)}</h4><dl>`;
    for (const T of list) h += `<dt>${esc(t(T.label))}</dt><dd>${esc(t(T.desc || ''))}</dd>`;
    h += '</dl>';
  }
  return h;
}

function openHelp() {
  const box = $('#help');
  box.querySelector('.hbody').innerHTML = HELP[I18N.lang === 'de' ? 'de' : 'en'] + helpNodeReference();
  box.querySelector('.hclose').title = I18N.lang === 'de' ? 'Schließen (Esc)' : 'Close (Esc)';
  box.classList.remove('hidden');
  box.querySelector('.hbody').scrollTop = 0;
}
function closeHelp() { $('#help').classList.add('hidden'); }
const helpOpen = () => !$('#help').classList.contains('hidden');
