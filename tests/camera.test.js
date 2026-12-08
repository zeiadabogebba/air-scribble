const test = require('node:test');
const assert = require('node:assert');
const { parse } = require('../services/camera');

test('camera lines', () => {
  assert.deepEqual(parse('hand 512 300 draw'), { type: 'hand', x: 512, y: 300, gesture: 'draw' });
  assert.deepEqual(parse('hand 512.4 300.0 draw'), { type: 'hand', x: 512.4, y: 300, gesture: 'draw' });
  assert.deepEqual(parse('lost'), { type: 'lost' });
  [undefined, 5, {}, '', 'hand -1 0 draw', 'hand 1 2 fly', 'hand 1 2', 'step x', 'preview'].forEach((bad) => assert.equal(parse(bad), null));
});

test('webcam pictures from a browser', () => {
  const { jpegOk } = require('../services/onlineCamera');
  const jpeg = (w, h) => Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]), Buffer.alloc(14),
    Buffer.from([0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3]), Buffer.alloc(200)]);
  assert.equal(jpegOk(jpeg(480, 360)), true);
  assert.equal(jpegOk(jpeg(60000, 60000)), false);
  [null, 'x', Buffer.alloc(0), Buffer.alloc(500), Buffer.from([0xff, 0xd8]), jpeg(480, 360).subarray(0, 100).fill(0, 2)].forEach((bad) => assert.equal(jpegOk(bad), false));
});
