const { LIMITS } = require('../config/game');
const rooms = require('../services/rooms');
const camera = require('./camera');

// Turns socket messages into Room calls. Nothing a browser sends is trusted.

const clean = (text, max) => (typeof text === 'string'
  ? [...text.replace(/\s+/g, ' ').replace(/[\p{Cc}‎‏‪-‮]/gu, '').trim()].slice(0, max).join('').trim() : '');

// Allows `max` calls per `ms` for one socket.
function limiter(max, ms) {
  let hits = [];
  return () => {
    const now = Date.now();
    hits = hits.filter((t) => now - t < ms);
    if (hits.length >= max) return false;
    hits.push(now);
    return true;
  };
}

module.exports = (io) => {
  const send = (player, event, data) => { if (player.socketId) io.to(player.socketId).emit(event, data); };

  io.on('connection', (socket) => {
    let room = null;
    let player = null;
    const canJoin = limiter(10, 30000);
    const canChat = limiter(6, 4000);
    const canDraw = limiter(120, 1000);

    const attach = (r, p, isNew, reply) => {
      // The same seat opened in a second tab: the first tab lets go.
      if (p.socketId && p.socketId !== socket.id) io.to(p.socketId).emit('replaced');
      room = r;
      player = p;
      player.socketId = socket.id;
      reply({ ok: true, code: room.code, token: player.token });
      room.welcome(player, isNew);
    };
    // Still in the room, and this socket still owns the seat?
    const seated = () => Boolean(player && room.players.includes(player) && player.socketId === socket.id);

    // Handlers get (data as an object, reply function, data as it came).
    const on = (event, handler) => socket.on(event, (data, ack) => {
      const reply = [ack, data].find((x) => typeof x === 'function') || (() => {});
      try {
        handler(data && typeof data === 'object' ? data : {}, reply, data);
      } catch (err) {
        console.error(event, err);
        reply({ ok: false, message: 'Something went wrong. Please try again.' });
      }
    });
    const inRoom = (event, handler) => on(event, (data, reply, raw) => { if (seated()) handler(data, reply, raw); });

    // mode: 'quick' | 'create' | 'join'
    on('enter', (data, reply) => {
      if (seated()) return;
      const fail = (message) => reply({ ok: false, message });
      if (!canJoin()) { fail('Slow down a little and try again.'); return; }
      const name = clean(data.name, LIMITS.name);
      if (!name) { fail('Pick a nickname first.'); return; }
      const language = data.language === 'ar' ? 'ar' : 'en';
      let target;
      if (data.mode === 'join') {
        target = rooms.find(data.code);
        if (!target) { fail("We couldn't find that room. Check the code."); return; }
        if (target.full) { fail('That room is full.'); return; }
      } else if (data.mode === 'create') {
        target = rooms.create({ isPublic: false, language, send });
      } else {
        target = rooms.findPublic(language) || rooms.create({ isPublic: true, language, send });
      }
      if (!target) { fail('All rooms are taken right now. Try again in a minute.'); return; }
      attach(target, target.join({ name, face: data.face }), true, reply);
    });

    // After a refresh or a dropped connection.
    on('resume', (data, reply) => {
      const target = rooms.find(data.code);
      const seat = target && target.players.find((p) => p.token === data.token);
      if (!seat) { reply({ ok: false }); return; }
      attach(target, seat, false, reply);
    });

    inRoom('settings', (data) => room.updateSettings(player, data));
    inRoom('start', (data, reply) => { const message = room.hostStart(player); reply({ ok: !message, message }); });
    inRoom('lobby', () => room.hostToLobby(player));
    inRoom('choose', (data, reply, index) => room.choose(player, index));
    inRoom('draw', (data, reply, op) => { if (canDraw()) room.draw(player, op); });
    inRoom('rate', (data, reply, value) => room.rate(player, value));
    inRoom('kick', (data, reply, id) => room.kick(player, id));
    inRoom('gallery', (data, reply) => reply(room.phase === 'gameover' ? room.gallery : []));
    inRoom('chat', (data, reply, raw) => {
      const text = clean(raw, LIMITS.message);
      if (!text) return;
      if (canChat()) room.chat(player, text);
      else send(player, 'chat', { type: 'leave', name: 'Slow down!', text: 'Too many messages.' });
    });
    inRoom('leave', (data, reply) => {
      player.connected = false;
      room.remove(player);
      player = null;
      reply({ ok: true });
    });

    inRoom('camera:ok', () => room.acceptCamera(player));
    camera(io, socket, on, () => (seated() ? { room, player } : null));

    socket.on('disconnect', () => { if (seated()) room.disconnect(player); });
  });
};
