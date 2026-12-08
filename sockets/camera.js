const crypto = require('crypto');
const { startCamera, parse } = require('../services/camera');
const online = require('../services/onlineCamera');

// Connects a camera to a player's page. Three ways:
//  - the page is open on the computer that runs the website: we start the Python camera here.
//  - the website is hosted online (ONLINE_CAMERAS): the browser sends webcam pictures and Python looks at
//    them on the server, see services/onlineCamera.js.
//  - any other computer: the page shows a code, and that computer runs `npm run camera` with it.
// Otherwise only the fingertip position travels, and the webcam picture stays on its computer unless the
// host chose to show the artist's camera and the artist agreed (Room.showsCamera).

let local = null; // { socket, stop }: this computer has one webcam
const codes = new Map(); // code -> the page that asked for it: { socket, seat() }

// A website or another computer must never be able to turn this computer's webcam on, so every
// sign has to say "the page is open right here".
function isLocal({ handshake: { address, headers } }) {
  const host = headers.host || '';
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address)
    && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)
    // Browsers leave Origin out of a page's requests to its own site, and then say so in Sec-Fetch-Site.
    && (headers.origin ? headers.origin === `http://${host}` : headers['sec-fetch-site'] === 'same-origin')
    && !headers['x-forwarded-for'] && !headers.forwarded;
}

// Shows the artist's camera to the others in the room, if it may be shown.
function shared(seat) {
  const at = seat();
  return at && at.room.showsCamera(at.player) ? at : null;
}
function showOthers(io, seat, jpeg) {
  const at = shared(seat);
  if (!at) return;
  at.room.players.forEach((p) => { if (p !== at.player && p.connected) io.to(p.socketId).volatile.emit('artist:camera', jpeg); });
}

// Remembers whether a page's camera is on, so the others can be told why they see no picture.
function mark(page, on) {
  const at = page.seat();
  const id = on ? page.socket.id : null;
  if (!at || (at.player.cameraSocket || null) === id) return;
  at.player.cameraSocket = id;
  at.room.sync();
}

// seat() gives the page's { room, player }, or null outside a room.
module.exports = (io, socket, on, seat) => {
  const self = { socket, seat, helper: null }; // us, when we are a page; helper: another computer's camera
  let code = null;
  let page = null; // the page we send to, when we are another computer's camera
  let sharing = false; // that computer was told to send its picture too
  let lastPicture = 0;
  let sender = null; // us, when our browser sends webcam pictures
  let lastFrame = 0;
  let lastLine = 0;

  const off = () => {
    if (local && local.socket === socket) { local.stop(); local = null; }
    codes.delete(code);
    code = null;
    if (self.helper) { const { helper } = self; self.helper = null; helper.disconnect(true); }
    if (sender) { online.leave(sender); sender = null; }
    mark(self, false);
  };

  on('camera:start', (data, reply) => {
    off();
    if (!isLocal(socket) && online.enabled) {
      sender = {
        isArtist: () => { const at = seat(); return Boolean(at) && at.room.drawerId === at.player.id && ['choosing', 'drawing'].includes(at.room.phase); },
        onLine: (line) => { const message = parse(line); if (message) socket.emit('camera', message); },
        onPreview: (jpeg) => { socket.volatile.emit('camera:preview', jpeg); showOthers(io, seat, jpeg); },
      };
      reply({ ok: true, online: true });
      return;
    }
    if (!isLocal(socket)) {
      code = crypto.randomBytes(4).toString('hex');
      codes.set(code, self);
      reply({ ok: true, code });
      return;
    }
    if (local) { local.stop(); local.off(); local.socket.emit('camera', { type: 'off', message: 'The camera is now used in another window.' }); }
    local = {
      socket,
      off: () => mark(self, false),
      stop: startCamera({
        onLine: (line) => { const message = parse(line); if (message) { socket.emit('camera', message); mark(self, true); } },
        onPreview: (jpeg) => { socket.volatile.emit('camera:preview', jpeg); showOthers(io, seat, jpeg); },
        onEnd: (message) => {
          if (local && local.socket === socket) local = null;
          mark(self, false);
          socket.emit('camera', { type: 'off', message });
        },
      }),
    };
    reply({ ok: true });
  });
  on('camera:stop', off);

  // A webcam picture from our own browser. The answer tells it that the picture arrived.
  on('camera:frame', (data, reply, jpeg) => {
    reply();
    const now = Date.now();
    if (!sender || !seat() || now - lastFrame < 40 || !online.jpegOk(jpeg)) return;
    lastFrame = now;
    mark(self, true);
    const answer = online.look(sender, jpeg);
    if (answer === 'ok' || now - lastLine < 1000) return;
    lastLine = now;
    socket.emit('camera', { type: answer });
  });

  // From `npm run camera` on another computer
  on('camera:pair', (data, reply) => {
    const target = typeof data.code === 'string' && codes.get(data.code);
    if (!target) { reply({ ok: false }); setTimeout(() => socket.disconnect(true), 500); return; }
    codes.delete(data.code); // a code works once
    page = target;
    page.helper = socket;
    reply({ ok: true });
  });
  on('camera:line', (data, reply, line) => {
    if (!page) return;
    if (!page.socket.connected || page.helper !== socket) { socket.disconnect(true); return; }
    const message = parse(line);
    if (message) { page.socket.emit('camera', message); mark(page, true); }
    const share = Boolean(shared(page.seat));
    if (share !== sharing) { sharing = share; socket.emit('camera:share', share); }
  });
  on('camera:picture', (data, reply, jpeg) => {
    const now = Date.now();
    if (!page || page.helper !== socket || !Buffer.isBuffer(jpeg) || jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || now - lastPicture < 60) return;
    lastPicture = now;
    showOthers(io, page.seat, jpeg);
  });

  socket.on('disconnect', () => {
    off();
    if (!page || page.helper !== socket) return; // the page turned it off itself
    page.helper = null;
    page.socket.emit('camera', { type: 'off', message: 'The camera stopped.' });
    mark(page, false);
  });
};
// Ctrl+C ends the website in an orderly way, so services/camera.js can clean up.
['SIGINT', 'SIGTERM'].forEach((s) => process.once(s, () => process.exit()));
