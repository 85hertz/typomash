'use strict';
// Node plugin list. Each file registers one node type via registerNode() (see README.md).
// The order here is the order inside each category of the add-menu.
// To add a node: drop a file into this folder and add its name below.
const NODE_PLUGINS = [
  // Source
  'font.js', 'image.js', 'primitive.js', 'noise.js', 'gradient.js', 'oscillator.js',
  // Filter
  'blur.js', 'levels.js', 'grow.js', 'posterize.js', 'dither.js',
  // Distort
  'displace.js', 'attraction.js', 'flow.js', 'wave.js', 'swirl.js', 'transform.js', 'pixelate.js',
  // Glitch
  'slice.js', 'datashift.js', 'smear.js', 'echo.js',
  // Mix
  'blend.js',
  // Glyph
  'swap.js', 'spacing.js', 'equalwidth.js', 'tiles.js',
  // Output
  'threshold.js',
];

// Loads the plugins in order (async = false keeps the order) and resolves when all are done.
// A plugin that fails to load or throws is reported in the console and skipped – the app
// still starts; patches using that node type just leave it out.
const NODES_READY = new Promise(resolve => {
  const base = document.currentScript.src.replace(/[^/]*$/, '');
  let left = NODE_PLUGINS.length;
  const done = () => { if (--left === 0) resolve(); };
  for (const f of NODE_PLUGINS) {
    const s = document.createElement('script');
    s.src = base + f;
    s.async = false;
    s.onload = done;
    s.onerror = () => { console.error('[node plugin] could not load ' + f); done(); };
    document.head.appendChild(s);
  }
});
