const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');

function parse(line) {
  if (line === 'lost') return { type: 'lost' };
  const hand = /^hand (\d{1,4}(?:\.\d)?) (\d{1,4}(?:\.\d)?) (draw|move|erase|pause)$/.exec(line);
  return hand && { type: 'hand', x: Math.min(1000, Number(hand[1])), y: Math.min(1000, Number(hand[2])), gesture: hand[3] };
}

function startCamera({ script = 'camera.py', onLine, onPreview, onEnd }) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'air-scribble-'));
  const file = path.join(__dirname, '..', 'camera', script);
  const python = spawn(process.env.PYTHON || 'python', ['-u', file], { cwd: temp, windowsHide: true });
  let stopped = false;
  let errors = '';
  let message = 'The camera stopped.';
  python.stderr.on('data', (d) => { errors += d; });
  python.on('error', () => { message = 'Python is not installed on this computer.'; });
  readline.createInterface({ input: python.stdout }).on('line', (text) => {
    const line = text.trim();
    if (stopped) return;
    if (line === 'error camera') message = "We can't open your webcam. Is another app using it?";
    else if (line !== 'preview') onLine(line);
    else fs.readFile(path.join(temp, 'preview.jpg'), (err, jpeg) => { if (!err && !stopped) onPreview(jpeg); });
  });
  const cleanUp = () => { python.kill(); fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 }); };
  process.once('exit', cleanUp);
  python.on('close', () => {
    process.off('exit', cleanUp);
    cleanUp();
    if (stopped) return;
    if (/No module named/.test(errors)) message = 'The camera libraries are missing. Run: pip install -r camera/requirements.txt';
    onEnd(message);
  });
  return () => { stopped = true; python.kill(); };
}

module.exports = { startCamera, parse };
