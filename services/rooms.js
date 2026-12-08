const { LIMITS, OPTIONS } = require('../config/game');
const Room = require('./Room');

// Every room that is open right now. Like skribbl, nothing is saved: a room is gone when its last player is.
const rooms = new Map();
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O: they read like 1 and 0

function newCode() {
  let code;
  do {
    const letters = Array.from({ length: 3 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
    code = `${letters}-${1000 + Math.floor(Math.random() * 9000)}`;
  } while (rooms.has(code));
  return code;
}

function create(options) {
  if (rooms.size >= LIMITS.rooms) return null;
  const language = OPTIONS.language.includes(options.language) ? options.language : 'en';
  const room = new Room({ ...options, language, code: newCode(), onEmpty: (r) => rooms.delete(r.code) });
  rooms.set(room.code, room);
  return room;
}

// People type codes in all sorts of ways: "hci2026", "HCI 2026".
function find(code) {
  const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return rooms.get(`${clean.slice(0, 3)}-${clean.slice(3)}`) || null;
}

// The fullest public room that still has a seat, so quick play fills rooms up.
function findPublic(language) {
  return [...rooms.values()]
    .filter((r) => r.isPublic && !r.full && r.settings.language === language)
    .sort((a, b) => b.players.length - a.players.length)[0] || null;
}

module.exports = { create, find, findPublic };
