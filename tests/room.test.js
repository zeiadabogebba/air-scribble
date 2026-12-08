const test = require('node:test');
const assert = require('node:assert');
const Room = require('../services/Room');
const { TIMING } = require('../config/game');
const { isCorrect, isClose, hintPositions } = require('../services/guess');
const Drawing = require('../public/js/drawing');

// A room with `names` seated and the clock under our control.
function setup(t, names, options = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const log = [];
  const room = new Room({ code: 'TST-1000', send: (p, event, data) => log.push({ to: p.name, event, data }), ...options });
  const players = names.map((name) => { const p = room.join({ name, face: 'pink' }); room.welcome(p, true); return p; });
  const chats = (name, type) => log.filter((m) => m.to === name && m.event === 'chat' && m.data.type === type);
  return { room, players, log, chats, tick: (ms) => t.mock.timers.tick(ms) };
}

test('only the host starts, and only with two players', (t) => {
  const { room, players: [a] } = setup(t, ['A']);
  assert.match(room.hostStart(a), /2 players/);
  const b = room.join({ name: 'B' });
  assert.match(room.hostStart(b), /host/);
  assert.equal(room.hostStart(a), null);
  assert.equal(room.phase, 'choosing');
});

test('a full game: everyone draws once per round, then game over', (t) => {
  const { room, players, tick } = setup(t, ['A', 'B', 'C']);
  room.updateSettings(players[0], { rounds: 2 });
  room.hostStart(players[0]);
  const drawers = [];
  while (room.phase !== 'gameover') {
    drawers.push(`${room.round}${room.drawer.name}`);
    room.choose(room.drawer, 1);
    tick(80000);
    assert.equal(room.phase, 'reveal');
    tick(TIMING.reveal);
  }
  assert.deepEqual(drawers, ['1A', '1B', '1C', '2A', '2B', '2C']);
});

test('the word is hidden from guessers until they get it', (t) => {
  const { room, players: [a, b, c], chats } = setup(t, ['A', 'B', 'C']);
  room.hostStart(a);
  assert.equal(room.stateFor(b).choices, null);
  assert.equal(room.stateFor(a).choices.length, 3);
  room.choose(b, 0); // not the drawer
  assert.equal(room.phase, 'choosing');
  room.choose(a, 0);
  const word = room.word.word;
  assert.ok(!JSON.stringify({ ...room.stateFor(b), settings: 0 }).includes(`"${word}"`));
  assert.equal(room.stateFor(b).word, null);
  room.chat(b, ` ${word.toUpperCase()}! `);
  assert.equal(room.stateFor(b).word, word);
  assert.equal(chats('C', 'guess').length, 0, 'the right answer is never shown in chat');
  room.chat(b, 'so easy');
  assert.equal(chats('A', 'inside').length, 1);
  assert.equal(chats('C', 'inside').length, 0);
  room.chat(a, word); // the artist can't give it away
  assert.equal(chats('C', 'guess').length, 0);
});

test('faster guesses earn more, the artist earns the average, all guessed ends the turn', (t) => {
  const { room, players: [a, b, c], tick } = setup(t, ['A', 'B', 'C']);
  room.hostStart(a);
  room.choose(a, 0); // easy: 100 + up to 200
  room.chat(b, room.word.word);
  tick(40000);
  room.chat(c, room.word.word);
  assert.equal(room.phase, 'reveal');
  assert.deepEqual([a, b, c].map((p) => p.score), [250, 300, 200]);
});

test('picking times out to a random word and hints appear', (t) => {
  const { room, players: [a, b], tick } = setup(t, ['A', 'B']);
  room.hostStart(a);
  tick(15000);
  assert.equal(room.phase, 'drawing');
  tick(79000);
  assert.ok(room.stateFor(b).hintsShown >= 1);
  assert.ok(room.stateFor(b).mask.includes('_'));
});

test('drawer leaving ends the turn; falling to one player ends the game', (t) => {
  const { room, players: [a, b, c], tick } = setup(t, ['A', 'B', 'C']);
  room.hostStart(a);
  room.choose(a, 0);
  room.remove(a);
  assert.equal(room.phase, 'reveal');
  assert.equal(room.hostId, b.id);
  tick(TIMING.reveal);
  assert.equal(room.drawer, b);
  room.remove(b); // while choosing
  assert.equal(room.phase, 'lobby');
  assert.equal(room.players.length, 1);
  room.remove(c);
});

test('a dropped player keeps the seat for a while, and does not hold up the turn', (t) => {
  const { room, players: [a, b, c], tick } = setup(t, ['A', 'B', 'C']);
  room.hostStart(a);
  room.choose(a, 0);
  room.chat(b, room.word.word);
  room.disconnect(c);
  assert.equal(room.phase, 'reveal');
  tick(1000);
  room.welcome(c, false);
  tick(TIMING.reconnectGrace);
  assert.ok(room.players.includes(c));
  room.disconnect(c);
  tick(TIMING.reconnectGrace);
  assert.ok(!room.players.includes(c));
});

test('late joiners get a turn in the current round', (t) => {
  const { room, players: [a, b], tick } = setup(t, ['A', 'B']);
  room.hostStart(a);
  room.choose(a, 0);
  const d = room.join({ name: 'a' });
  room.welcome(d, true);
  assert.equal(d.name, 'a 2');
  room.chat(b, room.word.word);
  room.chat(d, room.word.word);
  tick(TIMING.reveal);
  assert.equal(room.drawer, b);
  room.choose(b, 0);
  tick(80000);
  tick(TIMING.reveal);
  assert.equal(room.drawer, d);
  assert.equal(room.round, 1);
});

test('quick play starts by itself and starts over after the podium', (t) => {
  const { room, tick } = setup(t, ['A', 'B'], { isPublic: true });
  tick(TIMING.publicStart);
  assert.equal(room.phase, 'choosing');
  for (let i = 0; i < 6; i += 1) { room.choose(room.drawer, 0); tick(80000); tick(TIMING.reveal); }
  assert.equal(room.phase, 'gameover');
  tick(TIMING.publicRestart);
  assert.equal(room.phase, 'choosing');
});

test('vote kick needs a majority; the host kicks at once', (t) => {
  const { room, players: [a, b, c, d] } = setup(t, ['A', 'B', 'C', 'D']);
  room.kick(b, d.id);
  room.kick(b, d.id);
  assert.ok(room.players.includes(d));
  room.kick(c, d.id);
  assert.ok(!room.players.includes(d));
  room.kick(a, c.id);
  assert.ok(!room.players.includes(c));
});

test('the difficulty decides the words and their points', (t) => {
  const { room, players: [a] } = setup(t, ['A', 'B']);
  const levels = () => { room.hostStart(a); const c = room.choices; room.backToLobby(); return c.map((w) => `${w.level} ${w.points}`); };
  room.updateSettings(a, { difficulty: 'medium', rounds: 99 });
  assert.equal(room.settings.rounds, 3); // not an allowed value
  assert.deepEqual(levels(), Array(3).fill('medium 200'));
  room.updateSettings(a, { difficulty: 'easy' });
  assert.deepEqual(levels(), Array(3).fill('easy 100'));
  room.updateSettings(a, { difficulty: 'hard' });
  assert.deepEqual(levels(), Array(3).fill('hard 300'));
  room.updateSettings(a, { difficulty: 'mixed' });
  assert.deepEqual(levels(), ['easy 100', 'medium 200', 'hard 300']);
});

test('guess matching', () => {
  assert.ok(isCorrect('Ice-cream', 'ice cream'));
  assert.ok(isCorrect('déjà vu', 'deja vu'));
  assert.ok(isCorrect('تفاحه', 'تفاحة'));
  assert.ok(isCorrect('ارنب', 'أرنب'));
  assert.ok(!isCorrect('!!!', 'cat'));
  assert.ok(isClose('pizzas', 'pizza'));
  assert.ok(!isClose('pasta', 'pizza'));
  assert.equal(hintPositions('cat', 5).length, 1);
});

test('drawing operations', () => {
  const d = Drawing.create();
  Drawing.apply(d, ['b', 0, 1, 10, 10]);
  Drawing.apply(d, ['p', 20, 20, 30, 30]);
  assert.equal(d.done[0].p.length, 6);
  Drawing.apply(d, ['u']);
  assert.equal(Drawing.apply(d, ['p', 1, 1]), false, 'no open stroke after undo');
  Drawing.apply(d, ['r']);
  Drawing.apply(d, ['c']);
  Drawing.apply(d, ['u']);
  assert.equal(d.done.length, 1, 'clear can be undone');
  assert.ok(!Drawing.valid(['b', 99, 0, 1, 1]));
  assert.ok(!Drawing.valid(['p', 1]));
  assert.ok(!Drawing.valid(['f', 0, 0.5, 1]));
  assert.ok(!Drawing.valid('x'));
});

test('only the drawer draws', (t) => {
  const { room, players: [a, b], log } = setup(t, ['A', 'B']);
  room.hostStart(a);
  room.choose(a, 0);
  room.draw(b, ['b', 0, 0, 5, 5]);
  assert.equal(room.drawing.done.length, 0);
  room.draw(a, ['b', 0, 0, 5, 5]);
  assert.deepEqual(log.filter((m) => m.event === 'draw').map((m) => m.to), ['B']);
});

test('a room takes players as they join, up to 15', (t) => {
  const { room, players } = setup(t, Array.from({ length: 14 }, (_, i) => `P${i}`));
  assert.equal(room.full, false);
  room.join({ name: 'Last', face: 'pink' });
  assert.equal(room.full, true);
  room.remove(players[3]);
  assert.equal(room.full, false);
});

test("the artist's camera is only shown with the host's setting and the artist's OK", (t) => {
  const { room, players: [a, b] } = setup(t, ['A', 'B']);
  room.updateSettings(b, { showCamera: true }); // not the host
  assert.equal(room.settings.showCamera, false);
  room.updateSettings(a, { showCamera: true });
  assert.equal(room.stateFor(a).cameraOk, true);
  assert.equal(room.stateFor(b).cameraOk, false);
  const turn = () => { room.choose(room.drawer, 0); return room.drawer; };
  room.hostStart(a);
  assert.equal(room.showsCamera(room.drawer), false); // still choosing
  assert.equal(turn(), a);
  assert.equal(room.showsCamera(a), true);
  assert.equal(room.showsCamera(b), false); // not drawing
  a.cameraOk = false;
  assert.equal(room.showsCamera(a), false);
  room.acceptCamera(a);
  assert.equal(room.showsCamera(a), true);
  const late = room.join({ name: 'C', face: 'pink' });
  assert.equal(room.stateFor(late).cameraOk, false);
});
