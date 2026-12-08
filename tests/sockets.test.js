const test = require('node:test');
const assert = require('node:assert');
const { io: connect } = require('socket.io-client');
const { TIMING } = require('../config/game');

TIMING.reconnectGrace = 300;
const { server, io } = require('../app');

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

test('join, drop, come back, drop for good, and bad input', async () => {
  await new Promise((r) => { server.listen(0, r); });
  const url = `http://localhost:${server.address().port}`;
  const client = () => {
    const s = connect(url, { transports: ['websocket'], reconnection: false, forceNew: true });
    s.on('state', (state) => { s.state = state; });
    s.ask = (event, data) => s.timeout(1000).emitWithAck(event, data);
    return s;
  };
  const a = client();
  assert.equal((await a.ask('enter', { mode: 'create', name: '   ' })).ok, false);
  const { code } = await a.ask('enter', { mode: 'create', name: 'A' });
  const b = client();
  assert.equal((await b.ask('enter', { mode: 'join', name: 'B', code: 'NOPE' })).ok, false);
  const seat = await b.ask('enter', { mode: 'join', name: 'B', code: code.toLowerCase().replace('-', '') });
  assert.ok(seat.ok);

  b.disconnect();
  await sleep(100);
  assert.equal(a.state.players[1].connected, false);
  const b2 = client();
  assert.ok((await b2.ask('resume', seat)).ok);
  await sleep(400);
  assert.equal(a.state.players[1].connected, true);

  // Junk must neither crash the server nor change anything
  ['settings', 'draw', 'chat', 'choose', 'rate', 'kick', 'start'].forEach((event) => [null, 5, 'x', [], {}, { a: 1 }].forEach((junk) => b2.emit(event, junk)));
  await sleep(100);
  assert.equal(a.state.phase, 'lobby');
  assert.ok((await a.ask('start', {})).ok);
  await sleep(50);
  assert.equal(b2.state.phase, 'choosing');

  b2.disconnect();
  await sleep(600);
  assert.equal(a.state.players.length, 1);
  assert.equal(a.state.phase, 'lobby');
  a.disconnect();
  await sleep(500);
  await io.close();
});
