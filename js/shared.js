'use strict';
// Code that runs in the page AND in the background workers (see pool.js).
// Browsers do not let a page opened from disk (file://) load worker scripts, so the workers get
// the source text of these parts instead: shared() runs a function here and remembers its source.
//   const X = shared('X', () => { …; return X; });   a library, visible as X in both places
//   shared(() => { … });                              a node plugin or other code without a result
// The function must not use anything from around it except other shared code, and no DOM.
const SHARED = [];
function shared(name, fn) {
  if (fn) SHARED.push(`const ${name} = (${fn})();`);
  else { fn = name; SHARED.push(`(${fn})();`); }
  return fn();
}
