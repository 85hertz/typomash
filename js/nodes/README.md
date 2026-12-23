# Node plugins / Node-Plugins

Jede Node ist eine eigene Datei in diesem Ordner. Die Datei ruft `registerNode(typ, definition)` auf.
`index.js` listet die Dateien. Ihre Reihenfolge ist auch die Reihenfolge im Hinzufügen-Menü.

Each node is its own file in this folder and calls `registerNode(type, definition)`.
`index.js` lists the files; their order is also the order in the add-menu.

## Neue Node anlegen / Adding a node

1. Copy a similar file, e.g. `wave.js`, to `mynode.js`.
2. Change the type name in `registerNode('mynode', …)`. The type name is stored in patches, so do not rename it later.
3. Add `'mynode.js'` to `NODE_PLUGINS` in `index.js`.
4. Keep all of the plugin's code inside `shared(() => { … });`. The glyphs are computed in background workers, and `shared()` is how the code gets there.
   The code in it can only use what is listed below, not the page: no `document`, no `window`, nothing from `app.js`.
   A plugin without `shared()` also works, but then the page has to compute patches with this node itself, which blocks it for that time.
5. Reload the page. Errors appear in the browser console as `[node plugin] …`. A broken plugin is skipped; the rest of the app keeps working.

```js
'use strict';
shared(() => {
  registerNode('invert', {
    label: 'Invert', cat: 'Filter',            // cat: Source, Filter, Distort, Glitch, Mix, Glyph, Output – or a new one
    inputs: ['in'],                            // input port names; [] = source node
    desc: 'Kehrt die Graustufen um.',          // tooltip in the inspector
    params: [
      PS.f('amount', 'Stärke', 0, 1, 1),        // float: id, label, min, max, default, step
    ],
    process(ch, P, inp, env, node) {
      const r = inp(0, ch); if (!r) return null; // raster of input 0 for this character
      const o = R.like(r);                       // never change r itself – make a new raster
      for (let k = 0; k < r.d.length; k++) o.d[k] = r.d[k] + (1 - 2 * r.d[k]) * P.amount;
      return o;
    },
  });
  I18N.add({ 'Kehrt die Graustufen um.': 'Inverts the grey values.', 'Stärke': 'Amount' });
});
```

## Was eine Node bekommt / What a node gets

| | |
|---|---|
| `ch` | the character being computed (`'A'`, `'g'`, …) |
| `P` | current parameter values, already including N modulation |
| `inp(port, ch)` | the result of the node connected to `port`. Pass a different `ch` to read another glyph (see `swap.js`). Returns `null` if nothing is connected. |
| `env` | `charset`, `metrics` (`asc`, `desc` of the source font), `text` (the preview text) |
| `node` | the node object (`node.id`, `node.state` for the node's own caches). Every worker has its own `node.state`, and computes only some of the characters. |

Return a **raster**, or `null`. Only Threshold returns a vector glyph.

## Raster

`{ w, h, d: Float32Array, adv }` is a grey image of one glyph (0 = empty, 1 = ink).
`adv` is the advance width in font units.
The grid is the same for all nodes: x runs from `R.X0` to `R.X0 + R.SPAN` and y from `R.Y1 - R.SPAN` to `R.Y1`, in font units.
`R.res` is the pixel size in font units, chosen by the resolution selector.
Specify every size parameter in font units (1000 = 1 em), not pixels, so a node looks the same at every resolution.

Useful helpers: `R.like(r)`, `R.fromFn((x, y) => v, adv)`, `R.fromCell((x, y) => v, adv, env.metrics)` (only inside the glyph cell, faster), `R.warp(r, (x, y, o) => { o[0] = srcX; o[1] = srcY; return o; })`,
`R.sampleU(r, x, y)`, `R.blur`, `R.morph`, `R.ux(i)` / `R.uy(j)` (pixel → units), `R.px(x)` / `R.py(y)` (units → pixel).
From `node-api.js`: `clamp01`, `pivotY(env)`, `maskLevels(r, mask, N, f => effect(f))` for mask inputs.
From `noise.js`: `NZ.fbm(algo, x, y, seed, octaves)` with `NZ.ALGOS`, and `NZ.grid(algo, xs, ys, seed, octaves)` for a whole pixel grid at once (many times faster). From `geom.js`: `G.hash`, `G.rng(seed)`, `G.fbm`.

Speed: `R.bbox(r)` gives the pixel range that holds ink (`{ i0, i1, j0, j1 }`, `null` if empty). Skip pixels that can only come out empty.
It is cached per raster, so never write into a raster after it was returned or passed to `R.bbox`.

## Parameter

`PS.f(id, label, min, max, default, step)` float · `PS.i(…)` integer · `PS.sel(id, label, [options], default)` select ·
`PS.b(id, label, default)` checkbox · `PS.seed()` random seed (shuffled by "Mosh").

Optional keys of the definition:

- `noMod: true` hides the N buttons.
- `varInputs: { label: 'in', min: 2, max: 12 }` gives the node a growing list of inputs on ports 0, 1, …. There is always one free input after the last connected one. `inputs` then become extra ports 100, 101, … (see `tiles.js`). `inp.ports` lists the connected port numbers.
- A parameter `{ id, label, type: 'file', def: '', accept: '.png,…' }` shows a file button. The value is a key into the patch's stored files; `assetImage(key)` returns the decoded pixels `{ w, h, d: RGBA }`, or `null` while loading (see `image.js`).
- `usesText: true` recomputes the node when the preview text changes.
- `collect: { chars(env), value(raster), when(val) }` is for nodes that need a measurement of many glyphs to compute one (see `equalwidth.js`). `value` measures one glyph of the first input. The workers share the characters from `chars`; the result then is in `node.state.collected`, a Map from character to value. `when` (optional) tells whether it is needed at all, `val('id')` is the value of a parameter. If `node.state.collected` is missing, `process` must read the glyphs itself with `inp`.
- `sample(ch, P, env, node)` returns a number from 0 to 1 per glyph. The node can then serve as an N modulation source; see `noise.js` and `gradient.js`.

## Sprache / Language

The German texts are the keys. `I18N.add({ 'Deutsch': 'English' })` adds the English versions of labels, descriptions and select options.
Text without an entry is shown in German in both languages.
