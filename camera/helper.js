const { io } = require('socket.io-client');
const { startCamera } = require('../services/camera');
const [url, code] = process.argv.slice(2);
if (!url || !code) {
  console.log('Use: npm run camera -- <website address> <code from the page>');
  process.exit(1);
}

process.once('SIGINT', () => process.exit());
const socket = io(url, { reconnection: false });
let stop = () => {};
let share = false;
const quit = (message) => { stop(); console.log(message); setTimeout(() => process.exit(), 300); };
socket.on('camera:share', (on) => { share = on; });
socket.on('connect_error', () => quit("Can't reach the website. Check the address."));
socket.on('disconnect', () => quit('Disconnected.'));
socket.on('connect', () => socket.emit('camera:pair', { code }, (res) => {
  if (!res.ok) { quit('That code is wrong or was already used. Turn the camera on again on the page.'); return; }
  console.log('Connected! Press q in the camera window to stop.');
  stop = startCamera({ script: 'camera_window.py', onLine: (line) => socket.emit('camera:line', line), onPreview: (jpeg) => { if (share) socket.volatile.emit('camera:picture', jpeg); }, onEnd: quit });
}));
