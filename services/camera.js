const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');

// Runs the Python camera program and turns the lines it prints into objects:
//   "hand 512 300 draw" -> { type: 'hand', x: 512, y: 300, gesture: 'draw' }   (x and y go from 0 to 1000)
//   "lost"              -> { type: 'lost' }

const FOLDER = path.join(__dirname, '..', 'camera');

function parse(line) {
  if (typeof line !== 'string') return null;
  const hand = /^hand (\d{1,4}(?:\.\d)?) (\d{1,4}(?:\.\d)?) (draw|move|erase|pause)$/.exec(line);
  if (hand) return { type: 'hand', x: Math.min(1000, Number(hand[1])), y: Math.min(1000, Number(hand[2])), gesture: hand[3] };
  if (line === 'lost') return { type: 'lost' };
  return null;
}

// onLine(text), onPreview(jpeg), onEnd(message). Returns a function that turns the camera off.
function startCamera({ script = 'camera.py', onLine, onPreview, onEnd }) {
  // The preview picture goes in a temporary folder that is deleted with the camera.
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'air-scribble-'));
  const file = process.env.CAMERA_SCRIPT || path.join(FOLDER, script);
  // -u: every print() arrives at once
  const python = spawn(process.env.PYTHON || 'python', ['-u', file], { cwd: temp, windowsHide: true });
  let stopped = false;
  let errors = '';
  let problem = null;

  python.stderr.on('data', (d) => { errors = (errors + d).slice(-4000); });
  readline.createInterface({ input: python.stdout }).on('line', (text) => {
    const line = text.trim();
    if (stopped) return;
    if (line === 'error camera') problem = "We can't open your webcam. Is another app using it?";
    else if (line !== 'preview') onLine(line);
    else if (onPreview) fs.readFile(path.join(temp, 'preview.jpg'), (err, jpeg) => { if (!err && !stopped) onPreview(jpeg); });
  });

  const cleanUp = () => { python.kill(); try { fs.rmSync(temp, { recursive: true, force: true }); } catch { /* still in use */ } };
  let ended = false;
  const end = (message) => {
    if (ended) return;
    ended = true;
    process.off('exit', cleanUp);
    fs.rm(temp, { recursive: true, force: true, maxRetries: 5 }, () => {});
    if (!stopped) onEnd(message);
  };
  python.on('error', () => end('Python is not installed on this computer.'));
  python.on('close', () => {
    if (!stopped && errors) console.error(errors);
    end(problem || (/No module named '(cv2|numpy|mediapipe)/.test(errors) ? 'The camera libraries are missing. Run: pip install -r camera/requirements.txt' : 'The camera stopped.'));
  });

  // If the website itself is closed, take the picture folder with it.
  process.once('exit', cleanUp);
  return () => { stopped = true; python.kill(); };
}

module.exports = { startCamera, parse };
