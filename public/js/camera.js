/*
 * The camera on the page. Python finds the hand and the server passes it on as
 * { type: 'hand', x, y, gesture } (x and y from 0 to 1000). Here it becomes:
 *   over the canvas      one finger draws, open palm erases, two fingers or a fist lift the pen
 *   over a tool or word  hold for a second to pick it (the dwell mode of the virtual keyboard lecture)
 */
window.AirCamera = class AirCamera {
  constructor({ socket, board, toast }) {
    this.socket = socket;
    this.board = board;
    this.toast = toast;
    this.on = false;
    this.status = 'off'; // off, starting, pair (waiting for another computer's camera), on, failed
    this.why = ''; // what went wrong
    this.remote = false; // the camera runs in a window on another computer
    this.online = null; // the hosted game: { video, canvas, timer }, our browser sends the webcam pictures
    this.onChange = () => {}; // app.js redraws the camera box
    this.seen = new Set(); // gestures tried in the camera check
    this.lastSeen = 0; // when the hand was last seen
    this.lastMouse = 0;
    this.pen = null; // 'draw' or 'erase' while the pen is down
    this.target = null; // the button under the finger
    this.targetSince = 0;
    this.picked = false;

    this.$ = (id) => document.getElementById(id);
    this.dialog = this.$('dlg-camera');
    this.$('cam-on').addEventListener('click', () => this.start());
    this.$('cam-again').addEventListener('click', () => this.start());
    this.$('cam-off').addEventListener('click', () => { this.stop(); this.dialog.close(); });
    board.canvas.addEventListener('pointerdown', () => { this.lastMouse = Date.now(); });

    socket.on('camera', (m) => this.message(m));
    socket.on('camera:preview', (jpeg) => this.preview(jpeg));
    socket.on('disconnect', () => { if (!['off', 'failed'].includes(this.status)) this.reset('The connection dropped. Turn the camera on again.', 'failed'); });
    setInterval(() => this.checkLost(), 200);
    this.reset();
  }

  // ---- on and off ----

  start() {
    if (!this.socket.connected) { this.toast("Can't reach the game right now."); return; }
    this.reset('Starting the camera…', 'starting');
    this.$('cam-on').hidden = true;
    this.socket.emit('camera:start', {}, (res) => {
      if (!res.ok) { this.reset(res.message, 'failed'); return; }
      if (res.online) { this.openWebcam(); return; }
      this.remote = Boolean(res.code);
      if (!res.code) return;
      this.status = 'pair';
      this.$('cam-on').hidden = false;
      this.$('cam-text').textContent = 'On this computer, run this in the air-scribble folder:';
      this.$('cam-command').hidden = false;
      this.$('cam-command').textContent = `npm run camera -- ${location.origin} ${res.code}`;
      this.onChange();
    });
  }

  stop() {
    if (this.socket.connected) this.socket.emit('camera:stop');
    this.reset();
  }

  // ---- the hosted game: the webcam is opened here, and Python looks at its pictures on the server ----

  async openWebcam() {
    const mine = { waiting: 0, shown: 0 };
    this.online = mine;
    try {
      if (!navigator.mediaDevices) throw new Error('none');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' } });
      if (this.online !== mine) { stream.getTracks().forEach((t) => t.stop()); return; } // turned off meanwhile
      mine.stream = stream;
      mine.video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, srcObject: stream });
      mine.canvas = Object.assign(document.createElement('canvas'), { width: 480, height: 360 });
      stream.getVideoTracks()[0].addEventListener('ended', () => {
        if (this.online !== mine) return;
        this.stop();
        this.reset('Your webcam was disconnected.', 'failed');
      });
      await mine.video.play();
    } catch (err) {
      if (this.online !== mine) return;
      const why = {
        NotAllowedError: "Your browser didn't allow the camera. Allow it next to the address bar, then try again.",
        NotFoundError: "We can't find a webcam on this device.",
        NotReadableError: "We can't open your webcam. Is another app using it?",
      };
      this.stop();
      this.reset(why[err.name] || "We can't open your webcam.", 'failed');
      return;
    }
    if (this.online !== mine) return;
    mine.timer = setInterval(() => this.sendPicture(mine), 1000 / AirCamera.PICTURES);
  }

  closeWebcam() {
    const { online } = this;
    if (!online) return;
    this.online = null;
    clearInterval(online.timer);
    if (online.stream) online.stream.getTracks().forEach((t) => t.stop());
  }

  sendPicture(mine) {
    const { video, canvas } = mine;
    // The server only looks at our hand while it is needed: our turn, or the camera check.
    const needed = this.dialog.open || this.area() !== null;
    const now = Date.now();
    if (needed && !mine.needed) { this.lastSeen = now; mine.waiting = 0; }
    mine.needed = needed;
    if (!video.videoWidth || (needed ? mine.waiting >= 3 && now - mine.sent < 2000 : now - mine.shown < 300)) return;

    // The middle of the picture, in the shape of a webcam (a phone's is taller)
    const w = Math.min(video.videoWidth, video.videoHeight * 4 / 3);
    const h = w * 3 / 4;
    canvas.getContext('2d').drawImage(video, (video.videoWidth - w) / 2, (video.videoHeight - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
    if (!needed) mine.shown = now;
    else { if (mine.waiting >= 3) mine.waiting = 0; mine.waiting += 1; mine.sent = now; }
    canvas.toBlob((jpeg) => {
      if (!jpeg || this.online !== mine) return;
      if (!needed) { if (this.on) this.picture('lobby-webcam', jpeg); return; }
      this.socket.emit('camera:frame', jpeg, () => { mine.waiting = Math.max(0, mine.waiting - 1); });
    }, 'image/jpeg', 0.6);
  }

  reset(text, status = 'off') {
    this.closeWebcam();
    this.on = false;
    this.status = status;
    this.why = status === 'failed' ? text : '';
    this.seen.clear();
    this.away();
    this.$('cam-text').textContent = text || 'Draw in the air with your finger. Sit so the camera sees your whole hand.';
    this.$('cam-command').hidden = true;
    ['cam-preview', 'lobby-webcam'].forEach((id) => this.$(id).removeAttribute('src'));
    if (!document.body.classList.contains('artist-camera')) this.$('webcam').removeAttribute('src');
    this.render();
  }

  message(m) {
    if (m.type === 'off') { this.reset(m.message, 'failed'); this.toast(m.message); return; }
    if (['off', 'failed'].includes(this.status)) return; // a last message, after it was turned off
    const wasBusy = this.busy;
    if (!this.on) {
      this.on = true;
      this.status = 'on';
      this.lastSeen = Date.now();
      this.$('cam-command').hidden = true;
      this.$('cam-text').textContent = AirCamera.READY;
      this.render();
    }
    this.busy = ['busy', 'starting'].includes(m.type);
    if (this.busy) {
      this.lastSeen = Date.now(); // our hand isn't lost, nobody is looking
      this.away();
      const text = m.type === 'busy' ? 'Someone else is using the hand tracking right now. Try again in a moment, or draw with the mouse.' : 'The hand tracking is starting…';
      this.$('cam-text').textContent = text;
      if (this.board.enabled && Date.now() - (this.lastBusy || 0) > 8000) { this.lastBusy = Date.now(); this.toast(text); }
      return;
    }
    if (wasBusy) this.$('cam-text').textContent = AirCamera.READY;
    if (m.type === 'hand') this.hand(m);
    else if (Date.now() - this.lastSeen > AirCamera.BLINK_MS) this.away(); // a missed frame must not break a line
  }

  preview(jpeg) {
    if (!this.on) return; // a last picture, after it was turned off
    this.picture('cam-preview', jpeg);
    this.picture('lobby-webcam', jpeg);
    if (this.board.enabled) this.picture('webcam', jpeg); // otherwise that box is for the artist's camera
  }

  // Someone else is drawing and the host shows the artist's camera.
  artist(jpeg) {
    this.lastArtist = Date.now();
    document.body.classList.add('artist-camera');
    this.picture('webcam', jpeg);
  }

  noArtist() {
    document.body.classList.remove('artist-camera');
    if (!this.$('webcam').hasAttribute('src')) return;
    this.$('webcam').removeAttribute('src');
    this.onChange();
  }

  picture(id, jpeg) {
    const url = URL.createObjectURL(new Blob([jpeg], { type: 'image/jpeg' }));
    const first = !this.$(id).hasAttribute('src');
    this.$(id).src = url;
    if (first) this.onChange();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  render() {
    document.body.classList.toggle('camera-on', this.on);
    this.$('cam-on').hidden = this.on;
    this.$('cam-again').hidden = !this.on;
    this.$('cam-off').hidden = !this.on;
    document.querySelectorAll('.top-right [data-dialog=camera], .lobby-bar [data-dialog=camera]').forEach((b) => b.setAttribute('aria-pressed', this.on));
    document.querySelectorAll('[data-pose]').forEach((p) => p.classList.toggle('seen', this.seen.has(p.dataset.pose)));
    this.onChange();
  }

  // ---- the hand ----

  hand({ x, y, gesture }) {
    this.lastSeen = Date.now();
    this.$('hand-lost').hidden = true;
    if (document.querySelector('dialog[open]')) {
      this.penUp();
      this.hideCursor();
      if (this.dialog.open && !this.seen.has(gesture)) { this.seen.add(gesture); this.render(); }
      return;
    }
    const area = this.area();
    if (!area) { this.penUp(); this.hideCursor(); return; }

    const px = area.left + (x / 1000) * area.width;
    const py = area.top + (y / 1000) * area.height;
    this.draw(px, py, gesture);
    this.dwell(px, py, gesture);
    this.cursor(px, py, gesture);
  }

  // The part of the page that the hand box covers: the word cards, or the canvas with its tools.
  area() {
    if (!this.$('pick').hidden) return this.$('word-cards').getBoundingClientRect();
    if (this.board.enabled) return document.querySelector('.center').getBoundingClientRect();
    return null;
  }

  draw(px, py, gesture) {
    const { board } = this;
    const r = board.canvas.getBoundingClientRect();
    const inside = px >= r.left && px <= r.right && py >= r.top && py <= r.bottom;
    const want = board.enabled && inside && ['draw', 'erase'].includes(gesture) ? gesture : null;
    if (want !== this.pen) this.penUp();
    if (!want) return;
    const x = ((px - r.left) / r.width) * Drawing.WIDTH;
    const y = ((py - r.top) / r.height) * Drawing.HEIGHT;
    if (this.pen) { this.curve(x, y); return; }
    this.pen = want;
    this.point = [x, y];
    this.middle = [x, y];
    const { tool, size } = board;
    if (want === 'erase') { board.tool = 'eraser'; board.size = Drawing.SIZES.length - 1; }
    board.penDown(x, y);
    board.tool = tool;
    board.size = size;
  }

  // The camera gives far fewer points than a mouse. Join them with a curve instead of straight lines:
  // from the middle of the last two points to the middle of the next two, bending at the point between.
  curve(x, y) {
    const [ax, ay] = this.middle;
    const [bx, by] = this.point;
    const cx = (bx + x) / 2;
    const cy = (by + y) / 2;
    const steps = Math.max(1, Math.min(6, Math.ceil(Math.hypot(cx - ax, cy - ay) / 12)));
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const u = 1 - t;
      this.board.penMove(u * u * ax + 2 * u * t * bx + t * t * cx, u * u * ay + 2 * u * t * by + t * t * cy);
    }
    this.middle = [cx, cy];
    this.point = [x, y];
  }

  penUp() {
    if (this.pen) { this.board.penMove(...this.point); this.board.penUp(); }
    this.pen = null;
  }

  dwell(px, py, gesture) {
    const under = ['draw', 'move'].includes(gesture) ? document.elementFromPoint(px, py) : null;
    const target = under && (under.closest('#toolbar button, .word-card') || (under.closest('#toolbar') && this.nearest(px, py)));
    if (target !== this.target) {
      if (this.target) this.target.classList.remove('dwell');
      if (target) target.classList.add('dwell');
      this.target = target;
      this.targetSince = Date.now();
      this.picked = false;
    }
    if (target && !this.picked && Date.now() - this.targetSince >= AirCamera.DWELL_MS) {
      this.picked = true; // once, until the finger leaves the button
      target.classList.remove('dwell');
      target.click();
    }
  }

  // Between two tools: the closest one, if it is close.
  nearest(px, py) {
    let best = null;
    let distance = 45;
    document.querySelectorAll('#toolbar button').forEach((b) => {
      const r = b.getBoundingClientRect();
      const d = Math.hypot(px - (r.left + r.width / 2), py - (r.top + r.height / 2));
      if (d < distance) { best = b; distance = d; }
    });
    return best;
  }

  cursor(px, py, gesture) {
    const c = this.$('air-cursor');
    c.hidden = false;
    c.style.transform = `translate(${px}px, ${py}px)`;
    const progress = this.target && !this.picked ? Math.min(1, (Date.now() - this.targetSince) / AirCamera.DWELL_MS) : 0;
    c.style.setProperty('--p', `${progress * 360}deg`);
    c.dataset.gesture = gesture;
    c.querySelector('span').hidden = Boolean(this.target);
    c.querySelector('span').textContent = { draw: '☝️ drawing', move: '✌️ moving', erase: '🖐️ erasing', pause: '✊ paused' }[gesture];
  }

  hideCursor() {
    this.$('air-cursor').hidden = true;
    if (this.target) this.target.classList.remove('dwell');
    this.target = null;
  }

  away() { this.penUp(); this.hideCursor(); }

  // "Where did your hand go?", unless the artist is using the mouse.
  checkLost() {
    const now = Date.now();
    if (document.body.classList.contains('artist-camera') && now - this.lastArtist > 2000) this.noArtist();
    const lost = this.on && now - this.lastSeen > 1000;
    if (lost) this.away();
    this.$('hand-lost').hidden = !(lost && this.board.enabled && now - this.lastMouse > 4000);
  }
};
window.AirCamera.READY = 'Ready! Hold your hand up in the yellow box and try each pose.';
window.AirCamera.PICTURES = 15; // per second, to the server
window.AirCamera.DWELL_MS = 1000;
window.AirCamera.BLINK_MS = 250;
