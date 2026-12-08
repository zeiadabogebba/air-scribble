const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');

// For the hosted game: players' browsers send webcam pictures, and Python (camera_online.py) finds the hand.
// ONLINE_CAMERAS Python programs stay running and take turns: whoever sends pictures borrows one. Browsers
// only send them during their turn or the camera check, and an artist goes before a camera check.

const COUNT = Math.min(8, Number.parseInt(process.env.ONLINE_CAMERAS, 10) || 0);
const SCRIPT = process.env.ONLINE_CAMERA_SCRIPT || path.join(__dirname, '..', 'camera', 'camera_online.py');
const LEND_MS = 2000; // without new pictures for this long, someone else may have it
const STUCK_MS = 15000; // a picture never takes this long
const START_MS = 300000; // neither does starting, even on a slow free server
const MAX_WIDTH = 640;
const MAX_HEIGHT = 480;

// A small file can claim to be a gigantic picture, so read the size it claims before Python opens it.
function jpegOk(b) {
  if (!Buffer.isBuffer(b) || b.length < 100 || b[0] !== 0xff || b[1] !== 0xd8) return false;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return false;
    const marker = b[i + 1];
    if (marker === 0xc0 || marker === 0xc2) {
      const h = b.readUInt16BE(i + 5);
      const w = b.readUInt16BE(i + 7);
      return w >= 32 && h >= 32 && w <= MAX_WIDTH && h <= MAX_HEIGHT;
    }
    if (marker < 0xc0 || marker === 0xd8 || marker === 0xd9 || marker === 0xda) return false;
    const length = b.readUInt16BE(i + 2);
    if (length < 2) return false;
    i += 2 + length;
  }
  return false;
}

class Worker {
  constructor() {
    this.owner = null;
    this.used = 0;
    this.start();
    setInterval(() => {
      const busy = this.job || !this.ready;
      if (busy && this.python && Date.now() - this.since > (this.ready ? STUCK_MS : START_MS)) this.python.kill('SIGKILL');
    }, 1000).unref();
    process.once('exit', () => { if (this.python) this.python.kill(); this.clean(); });
  }

  start() {
    this.ready = false;
    this.job = null; // whose picture Python is looking at
    this.next = null; // the newest waiting picture
    this.since = Date.now();
    this.temp = fs.mkdtempSync(path.join(os.tmpdir(), 'air-scribble-'));
    this.file = path.join(this.temp, 'frame.jpg');
    let errors = '';
    const python = spawn(process.env.PYTHON || 'python', ['-u', SCRIPT], { cwd: this.temp, windowsHide: true, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
    this.python = python;
    python.stdin.on('error', () => {});
    python.stderr.on('data', (d) => { errors = (errors + d).slice(-4000); });
    python.on('error', (err) => { errors += err.message; });
    python.on('close', () => {
      console.error('Online camera stopped, starting it again.', errors);
      this.python = null;
      this.ready = false;
      this.clean();
      setTimeout(() => this.start(), 3000).unref();
    });
    readline.createInterface({ input: python.stdout }).on('line', (text) => this.line(text.trim()));
  }

  clean() { try { fs.rmSync(this.temp, { recursive: true, force: true }); } catch { /* still in use */ } }

  line(text) {
    if (text === 'ready') { this.ready = true; this.look(); return; }
    const owner = this.job === this.owner ? this.job : null; // it was lent to someone else meanwhile
    if (text === 'preview') {
      // Read it now: the next picture would overwrite it.
      try { if (owner) owner.onPreview(fs.readFileSync(path.join(this.temp, 'preview.jpg'))); } catch { /* skip it */ }
      return;
    }
    if (!this.job) return;
    this.job = null;
    if (owner) owner.onLine(text);
    this.look();
  }

  add(owner, jpeg) {
    this.owner = owner;
    this.used = Date.now();
    this.next = jpeg; // an older one that is still waiting is out of date
    this.look();
  }

  look() {
    if (!this.ready || this.job || !this.next || !this.owner) return;
    const jpeg = this.next;
    this.next = null;
    try { fs.writeFileSync(this.file, jpeg); } catch (err) { console.error(err); return; }
    this.job = this.owner;
    this.since = Date.now();
    this.python.stdin.write(`${this.file}\n`);
  }

  letGo() { this.owner = null; this.next = null; }
}

let workers = [];

// Called once when the website starts, so nobody waits for Python.
function open() { if (!workers.length) workers = Array.from({ length: COUNT }, () => new Worker()); }

// owner: { isArtist(), onLine(text), onPreview(jpeg) }. Returns 'ok', 'starting', or 'busy' if all are taken.
function look(owner, jpeg) {
  const free = (w) => !w.owner || Date.now() - w.used > LEND_MS;
  const worker = workers.find((w) => w.owner === owner)
    || workers.find((w) => free(w) && w.ready) || workers.find(free)
    || (owner.isArtist() && workers.find((w) => !w.owner.isArtist()));
  if (!worker) return 'busy';
  worker.add(owner, jpeg);
  return worker.ready ? 'ok' : 'starting';
}

function leave(owner) { workers.forEach((w) => { if (w.owner === owner) w.letGo(); }); }

module.exports = { enabled: COUNT > 0, open, look, leave, jpegOk };
