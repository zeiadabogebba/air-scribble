/*
 * The canvas.
 *
 * Painter  draws a list of operations (see drawing.js) on any canvas.
 * Board    is the game canvas: it keeps the current drawing and turns pen movements into operations.
 *
 * The pen is three calls in canvas coordinates: board.penDown(x, y), board.penMove(x, y), board.penUp().
 * The mouse/touch code at the bottom is one source of those calls. The camera (camera.js) is the other.
 */
window.Painter = class Painter {
  constructor(canvas) {
    canvas.width = Drawing.WIDTH;
    canvas.height = Drawing.HEIGHT;
    this.ctx = canvas.getContext('2d', { willReadFrequently: true });
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    this.wipe();
  }

  wipe() {
    this.ctx.fillStyle = '#fff';
    this.ctx.fillRect(0, 0, Drawing.WIDTH, Drawing.HEIGHT);
  }

  all(items) {
    this.wipe();
    let from = 0;
    items.forEach((item, i) => { if (item.k === 'c') from = i + 1; });
    items.slice(from).forEach((item) => {
      if (item.k === 's') this.stroke(item, 0);
      else this.fill(item);
    });
  }

  // Draws a stroke from its point number `from` to the end.
  stroke(item, from) {
    const { ctx } = this;
    const { p } = item;
    ctx.strokeStyle = Drawing.PALETTE[item.c];
    ctx.lineWidth = Drawing.SIZES[item.w];
    const line = (a, b) => {
      ctx.beginPath();
      ctx.moveTo(p[a], p[a + 1]);
      ctx.lineTo(p[b], p[b + 1]);
      ctx.stroke();
    };
    // One piece at a time: the points arrive in different groups for each player, and this way the
    // edges still look exactly the same for everyone (a fill depends on them).
    if (p.length === 2) line(0, 0);
    for (let i = from * 2 + 2; i < p.length; i += 2) line(i - 2, i);
  }

  fill({ x, y, c }) {
    const W = Drawing.WIDTH;
    const H = Drawing.HEIGHT;
    const image = this.ctx.getImageData(0, 0, W, H);
    const px = new Uint32Array(image.data.buffer);
    const rgb = parseInt(Drawing.PALETTE[c].slice(1), 16);
    const color = ((255 << 24) | ((rgb & 255) << 16) | (rgb & 0xff00) | (rgb >> 16)) >>> 0; // pixels are stored ABGR
    const start = px[y * W + x];
    if (start === color) return;
    const sr = start & 255;
    const sg = (start >> 8) & 255;
    const sb = (start >> 16) & 255;
    // Some tolerance, so the soft edges of lines don't leave a halo.
    const same = (v) => Math.abs((v & 255) - sr) + Math.abs(((v >> 8) & 255) - sg) + Math.abs(((v >> 16) & 255) - sb) < 90;
    const seen = new Uint8Array(W * H);
    const stack = [y * W + x];
    while (stack.length) {
      const at = stack.pop();
      if (seen[at] || !same(px[at])) continue;
      const rowStart = at - (at % W);
      let left = at;
      let right = at;
      while (left > rowStart && !seen[left - 1] && same(px[left - 1])) left -= 1;
      while (right < rowStart + W - 1 && !seen[right + 1] && same(px[right + 1])) right += 1;
      for (let i = left; i <= right; i += 1) {
        seen[i] = 1;
        if (i >= W && !seen[i - W]) stack.push(i - W);
        if (i < W * (H - 1) && !seen[i + W]) stack.push(i + W);
      }
    }
    for (let i = 0; i < seen.length; i += 1) if (seen[i]) px[i] = color;
    this.ctx.putImageData(image, 0, 0);
  }
};

window.Board = class Board {
  constructor(canvas, send) {
    this.canvas = canvas;
    this.painter = new Painter(canvas);
    this.drawing = Drawing.create();
    this.send = send;
    this.enabled = false;
    this.tool = 'brush';
    this.color = 0;
    this.size = 1;
    this.last = null; // last pen position while the pen is down
    this.batch = [];
    setInterval(() => this.flush(), 33);
    this.listen();
  }

  // Replace the whole drawing (new turn, joining late, reconnecting).
  load(items) {
    this.last = null;
    this.batch = [];
    this.drawing = Drawing.create();
    this.drawing.done = items;
    this.drawing.count = items.length;
    this.drawing.numbers = items.reduce((n, item) => n + (item.p ? item.p.length : 0), 0);
    // Joined in the middle of a stroke: the rest of its points are still on the way.
    this.drawing.open = items.length > 0 && items[items.length - 1].k === 's';
    this.painter.all(items);
  }

  // Apply one operation, ours or the artist's.
  apply(op) {
    const { done } = this.drawing;
    const tail = done[done.length - 1];
    const before = tail && tail.p ? tail.p.length / 2 : 0;
    if (!Drawing.apply(this.drawing, op)) return false;
    const item = done[done.length - 1];
    if (op[0] === 'b') this.painter.stroke(item, 0);
    else if (op[0] === 'p') this.painter.stroke(item, before - 1);
    else if (op[0] === 'f') this.painter.fill(item);
    else this.painter.all(done);
    return true;
  }

  // ---- drawing ----

  setEnabled(on) {
    if (this.enabled && !on) { this.last = null; this.batch = []; }
    this.enabled = on;
  }

  act(op) {
    if (!this.enabled) return false;
    this.flush();
    this.last = null;
    const changed = this.apply(op);
    if (changed) this.send(op);
    return changed;
  }

  penDown(x, y) {
    x = Math.round(x);
    y = Math.round(y);
    if (this.tool === 'fill') {
      if (x >= 0 && y >= 0 && x < Drawing.WIDTH && y < Drawing.HEIGHT) this.act(['f', this.color, x, y]);
      return;
    }
    const color = this.tool === 'eraser' ? Drawing.WHITE : this.color;
    if (this.act(['b', color, this.size, x, y])) this.last = [x, y];
  }

  penMove(x, y) {
    if (!this.last || !this.enabled) return;
    x = Math.max(-100, Math.min(Drawing.WIDTH + 100, Math.round(x)));
    y = Math.max(-100, Math.min(Drawing.HEIGHT + 100, Math.round(y)));
    if (Math.hypot(x - this.last[0], y - this.last[1]) < 2) return;
    this.last = [x, y];
    if (!this.apply(['p', x, y])) return;
    this.batch.push(x, y);
    if (this.batch.length > 400) this.flush();
  }

  penUp() {
    this.flush();
    this.last = null;
  }

  flush() {
    if (!this.batch.length) return;
    this.send(['p', ...this.batch]);
    this.batch = [];
  }

  // ---- mouse, pen and touch ----

  listen() {
    const { canvas } = this;
    const at = (e) => {
      const r = canvas.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * Drawing.WIDTH, ((e.clientY - r.top) / r.height) * Drawing.HEIGHT];
    };
    let pointer = null;
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.enabled || pointer !== null || e.button !== 0) return;
      e.preventDefault();
      pointer = e.pointerId;
      canvas.setPointerCapture(pointer);
      this.penDown(...at(e));
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pointer) return;
      const moves = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      (moves.length ? moves : [e]).forEach((m) => this.penMove(...at(m)));
    });
    const up = (e) => {
      if (e.pointerId !== pointer) return;
      pointer = null;
      this.penUp();
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
  }
};
