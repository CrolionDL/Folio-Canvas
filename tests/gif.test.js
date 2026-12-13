"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { GifPlayer } = require("../src/media/gif.ts");

function playerFor(t, context, decode) {
  const timers = [];
  const previous = globalThis.window;
  globalThis.window = { clearTimeout, setTimeout: fn => timers.push(fn) };
  t.after(() => {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  });
  const image = { hidden: false };
  const player = new GifPlayer(image, {});
  player.canvas = { hidden: true, getContext: () => context, remove() {} };
  player.decoder = { decode, close() {} };
  player.count = 2;
  return { player, image, timers };
}

for (const context of [null, { clearRect() {}, drawImage() { throw Error("lost"); } }]) {
  test("GIF draw releases the frame and restores native playback on " + (context ? "drawing failure" : "missing context"), async t => {
    let closed = 0;
    const { player, image, timers } = playerFor(t, context, async () => ({ image: { close: () => closed++ } }));
    await player.tick();
    assert.equal(closed, 1);
    assert.equal(image.hidden, false);
    assert.equal(timers.length, 0);
    await player.pause();
    assert.equal(image.hidden, false);
  });
}

test("GIF pause and step tolerate decoder failure and keep the picture visible", async t => {
  const { player, image } = playerFor(t, { clearRect() {}, drawImage() {} }, async () => { throw Error("decode"); });
  await player.step(1);
  assert.equal(image.hidden, false);
  assert.equal(player.native, true);
  assert.equal(player.playing, true);
});

test("GIF playback resumed during a decode ignores and closes the stale frame", async t => {
  const pending = Promise.withResolvers();
  let closed = 0;
  const { player, image, timers } = playerFor(t, { clearRect() {}, drawImage() {} }, () => pending.promise);
  const draw = player.tick();
  player.play();
  pending.resolve({ image: { close: () => closed++ } });
  await draw;
  assert.equal(closed, 1);
  assert.equal(image.hidden, false);
  assert.equal(timers.length, 0);
});

test("destroying a paused GIF during decode closes the frame without resuming", async t => {
  const pending = Promise.withResolvers();
  let closed = 0;
  const { player, image, timers } = playerFor(t, { clearRect() {}, drawImage() {} }, () => pending.promise);
  const step = player.step(1);
  player.destroy();
  pending.resolve({ image: { close: () => closed++ } });
  await step;
  assert.equal(closed, 1);
  assert.equal(image.hidden, false);
  assert.equal(timers.length, 0);
});

test("GIF decoders are released when initialization fails or the image has only one frame", async t => {
  playerFor(t, null, null);
  let closed = 0;
  for (const damaged of [true, false]) {
    window.ImageDecoder = class {
      tracks = { ready: damaged ? Promise.reject(Error("tracks")) : Promise.resolve(), selectedTrack: { frameCount: 1 } };
      completed = Promise.resolve();
      close() { closed++; }
    };
    const player = new GifPlayer({}, {}, { read: async () => new ArrayBuffer(1) });
    assert.equal(await player.ready, false);
    assert.equal(player.decoder, null);
    player.destroy();
  }
  assert.equal(closed, 2);
});
