/*
 * The drawing model, shared by the browser and the server.
 * A drawing is a list of operations. Every client applies the same list, so every canvas matches.
 *
 * Operations on the wire:
 *   ['b', color, size, x, y]   begin a stroke
 *   ['p', x, y, x, y, ...]     add points to the open stroke
 *   ['f', color, x, y]         fill an area
 *   ['u'] undo   ['r'] redo   ['c'] clear
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Drawing = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const WIDTH = 1052;
  const HEIGHT = 728;
  const PALETTE = ['#2b0b4f', '#ff5c5c', '#ff9f43', '#ffd43b', '#3ddc97', '#3da5ff', '#8b5cf6', '#8b5e3c', '#ffffff', '#ff8fc8'];
  const WHITE = 8;
  const SIZES = [6, 16, 34];
  const MAX_NUMBERS = 40000; // coordinates stored per drawing
  const MAX_ITEMS = 2000;
  const MAX_BATCH = 512;

  const create = () => ({ done: [], undone: [], open: false, numbers: 0, count: 0 });

  const int = (v, max) => Number.isInteger(v) && v >= 0 && v < max;
  const coord = (v) => Number.isInteger(v) && v >= -200 && v <= 1400;

  function valid(op) {
    if (!Array.isArray(op) || !op.length || op.length > MAX_BATCH) return false;
    switch (op[0]) {
      case 'b': return op.length === 5 && int(op[1], PALETTE.length) && int(op[2], SIZES.length) && coord(op[3]) && coord(op[4]);
      case 'p': return op.length >= 3 && op.length % 2 === 1 && op.slice(1).every(coord);
      case 'f': return op.length === 4 && int(op[1], PALETTE.length) && int(op[2], WIDTH) && int(op[3], HEIGHT);
      case 'u': case 'r': case 'c': return op.length === 1;
      default: return false;
    }
  }

  // Returns true if the operation changed the drawing.
  function apply(d, op) {
    const add = (item) => {
      if (d.count >= MAX_ITEMS) return false;
      d.count += 1;
      d.done.push(item);
      d.undone = [];
      return true;
    };
    switch (op[0]) {
      case 'b':
        d.open = add({ k: 's', c: op[1], w: op[2], p: [op[3], op[4]] });
        return d.open;
      case 'p': {
        const n = op.length - 1;
        if (!d.open || d.numbers + n > MAX_NUMBERS) return false;
        d.numbers += n;
        const points = d.done[d.done.length - 1].p;
        for (let i = 1; i < op.length; i += 1) points.push(op[i]);
        return true;
      }
      case 'f':
        d.open = false;
        return add({ k: 'f', c: op[1], x: op[2], y: op[3] });
      case 'c':
        d.open = false;
        if (!d.done.length || d.done[d.done.length - 1].k === 'c') return false;
        return add({ k: 'c' });
      case 'u':
        d.open = false;
        if (!d.done.length) return false;
        d.undone.push(d.done.pop());
        return true;
      case 'r':
        d.open = false;
        if (!d.undone.length) return false;
        d.done.push(d.undone.pop());
        return true;
      default: return false;
    }
  }

  // Length in pixels of the longest stroke.
  function longestStroke(items) {
    let best = 0;
    items.forEach((item) => {
      if (item.k !== 's') return;
      let len = 0;
      for (let i = 2; i < item.p.length; i += 2) len += Math.hypot(item.p[i] - item.p[i - 2], item.p[i + 1] - item.p[i - 1]);
      best = Math.max(best, len);
    });
    return best;
  }

  return { WIDTH, HEIGHT, PALETTE, WHITE, SIZES, MAX_BATCH, create, valid, apply, longestStroke };
});
