const crypto = require('crypto');
const { startCamera, parse } = require('../services/camera');
let local = null;
const codes = new Map();

function isLocal({ handshake: { address, headers } }) {
  const host = headers.host || '';
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address)
    && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)
    && (headers.origin ? headers.origin === `http://${host}` : headers['sec-fetch-site'] === 'same-origin')
    && !headers['x-forwarded-for'] && !headers.forwarded;
}

const isShown = (seat) => Boolean(seat && seat.room.showsCamera(seat.player));

function showOthers(io, seat, jpeg) {
  if (!isShown(seat)) return;
  seat.room.players.forEach((p) => { if (p !== seat.player && p.connected) io.to(p.socketId).volatile.emit('artist:camera', jpeg); });
}

function mark(page, on) {
  const seat = page.seat();
  if (!seat || Boolean(seat.player.cameraOn) === on) return;
  seat.player.cameraOn = on;
  seat.room.sync();
}

module.exports = (io, socket, on, seat) => {
  const self = { socket, seat, helper: null };
  let code = null;
  let page = null;
  let sharing = false;
  const off = () => {
    if (local && local.page === self) { local.stop(); local = null; }
    codes.delete(code);
    const { helper } = self;
    self.helper = null;
    if (helper) helper.disconnect(true);
    mark(self, false);
  };
  const receive = (to, line) => {
    const message = parse(line);
    if (message) { to.socket.emit('camera', message); mark(to, true); }
  };
  const ended = (to, message) => { mark(to, false); to.socket.emit('camera', { type: 'off', message }); };

  on('camera:start', (data, reply) => {
    off();
    if (!isLocal(socket)) {
      code = crypto.randomBytes(4).toString('hex');
      codes.set(code, self);
      reply({ code });
      return;
    }
    if (local) { local.stop(); ended(local.page, 'The camera is now used in another window.'); }
    local = {
      page: self,
      stop: startCamera({
        onLine: (line) => receive(self, line),
        onPreview: (jpeg) => { socket.volatile.emit('camera:preview', jpeg); showOthers(io, seat(), jpeg); },
        onEnd: (message) => { local = null; ended(self, message); },
      }),
    };
    reply({});
  });
  on('camera:stop', off);
  on('camera:pair', (data, reply) => {
    page = codes.get(data.code) || null;
    codes.delete(data.code);
    if (page) page.helper = socket;
    reply({ ok: Boolean(page) });
  });
  on('camera:line', (data, reply, line) => {
    if (!page || page.helper !== socket) return;
    receive(page, line);
    if (isShown(page.seat()) === sharing) return;
    sharing = !sharing;
    socket.emit('camera:share', sharing);
  });
  on('camera:picture', (data, reply, jpeg) => {
    if (page && page.helper === socket && Buffer.isBuffer(jpeg)) showOthers(io, page.seat(), jpeg);
  });
  socket.on('disconnect', () => {
    off();
    if (!page || page.helper !== socket) return;
    page.helper = null;
    ended(page, 'The camera stopped.');
  });
};
['SIGINT', 'SIGTERM'].forEach((s) => process.once(s, () => process.exit()));
