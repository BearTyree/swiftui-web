import test from "node:test";
import assert from "node:assert/strict";
import { PlayQueue } from "../examples/music/queue.js";
import { createTransport } from "../examples/music/transport.js";

const catalog = [0, 4, 9].map(id => ({
  id, url: `./${id}.mp3`, title: `Song ${id}`, artist: "Group", duration: 64,
}));

class Player extends EventTarget {
  playbackRate = 1;
  volume = 1;
  duration = NaN;
  load() {
    this.currentTime = 0;
    this.paused = true;
    this.ended = false;
    this.error = null;
    this.duration = NaN;
  }
  removeAttribute(name) { delete this[name]; }
  play() {
    this.ended = this.paused = false;
    this.dispatchEvent(new Event("playing"));
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
    this.dispatchEvent(new Event("pause"));
  }
  finish() {
    this.ended = this.paused = true;
    this.currentTime = this.duration = 64;
    this.dispatchEvent(new Event("ended"));
  }
}

function fixture() {
  const audio = new Player(), changes = [], errors = [];
  const transport = createTransport(audio, catalog, {
    onChange: () => changes.push(transport.current),
    onError: message => errors.push(message),
  });
  return { transport, audio, changes, errors };
}

test("shuffle is reversible, keeps the current track playing and accepts new tracks", () => {
  const queue = new PlayQueue([0, 1, 2, 3], 1, () => 0);
  assert.equal(queue.move(3, -200), true);
  assert.equal(queue.move(1, 1), false);
  assert.equal(queue.move(0, 1), false);
  queue.toggleShuffle();
  assert.equal(queue.current, 1);
  assert.deepEqual(queue.upcoming, [3, 2, 0]);
  queue.upcoming.reverse();
  assert.equal(queue.next(), 3);
  queue.add(8);
  assert.deepEqual(queue.upcoming, [2, 0, 8]);
  queue.move(8, -1);
  queue.toggleShuffle();
  assert.equal(queue.current, 3);
  assert.deepEqual(queue.upcoming, [2, 8]);
  assert.throws(() => queue.select(21), RangeError);
  assert.throws(() => queue.add(8), RangeError);
  assert.equal(queue.current, 3);
});

test("select plays immediately, skips preserve pause, previous restarts beyond three seconds", async () => {
  const { transport, audio, changes } = fixture();
  assert.equal(audio.src, "./0.mp3");
  assert.ok(audio.paused);
  assert.deepEqual(changes, []);
  transport.previous();
  assert.equal(transport.current, 9);
  assert.ok(audio.paused);
  transport.next();
  assert.equal(transport.current, 0);
  await transport.select(4);
  assert.equal(audio.src, "./4.mp3");
  assert.equal(audio.paused, false);
  transport.seek(7);
  transport.previous();
  assert.equal(audio.currentTime, 0);
  assert.equal(transport.current, 4);
  transport.seek(2);
  transport.previous();
  assert.equal(transport.current, 0);
  assert.equal(audio.paused, false);
  assert.deepEqual(changes, [9, 0, 4, 0]);
  transport.toggle(false);
  transport.toggleShuffle();
  transport.add({ id: 23, url: "blob:local", title: "My song" });
  assert.equal(transport.upcoming.at(-1), 23);
  transport.move(23, -2);
  transport.next();
  assert.equal(audio.src, "blob:local");
  assert.ok(audio.paused);
  assert.ok(transport.shuffled);
});

test("natural completion advances, stops or repeats according to user choice", () => {
  const { transport, audio } = fixture();
  transport.toggle(true);
  audio.finish();
  assert.equal(transport.current, 4);
  assert.equal(audio.paused, false);
  audio.finish();
  audio.finish();
  assert.equal(transport.current, 9);
  assert.equal(transport.repeat, "off");
  assert.ok(audio.paused && audio.ended);
  transport.toggle();
  assert.equal(audio.currentTime, 0);
  transport.cycleRepeat();
  audio.finish();
  assert.equal(transport.current, 0);
  assert.equal(transport.repeat, "all");
  transport.cycleRepeat();
  audio.finish();
  assert.equal(transport.current, 0);
  assert.equal(transport.repeat, "one");
  assert.equal(audio.currentTime, 0);
  assert.equal(audio.paused, false);
  transport.next();
  assert.equal(transport.current, 4);
  transport.cycleRepeat();
  assert.equal(transport.repeat, "off");
});

test("seek and volume are bounded before and after metadata arrives", () => {
  const { transport, audio } = fixture();
  transport.seek(65);
  assert.equal(audio.currentTime, 64);
  audio.duration = 62;
  transport.seek(64);
  transport.seek(NaN);
  assert.equal(audio.currentTime, 62);
  transport.seek(-12);
  assert.equal(audio.currentTime, 0);
  audio.muted = true;
  transport.setVolume(-1);
  assert.equal(audio.volume, 0);
  transport.setVolume(1.3);
  assert.equal(audio.volume, 1);
  assert.equal(audio.muted, false);
});

test("stale rejections are ignored, one source error reports once, disposal detaches", async () => {
  const { transport, audio, errors } = fixture();
  let reject;
  audio.play = () => new Promise((_, fail) => { reject = fail; });
  const request = transport.select(4);
  transport.next();
  reject(new Error("previous request failed"));
  await request;
  assert.deepEqual(errors, []);
  audio.play = () => Promise.reject(new Error("unsupported"));
  const latest = transport.toggle(true);
  audio.dispatchEvent(new Event("error"));
  await latest;
  assert.equal(errors.length, 1);
  assert.match(errors[0], /Song 9/);
  transport.dispose();
  transport.dispose();
  transport.next();
  audio.dispatchEvent(new Event("error"));
  audio.finish();
  assert.equal(transport.current, 9);
  assert.equal(audio.src, undefined);
  assert.equal(errors.length, 1);
});

test("lock-screen handlers, metadata and position state track playback and release cleanly", t => {
  const handlers = new Map();
  const session = {
    setActionHandler(action, callback) {
      if (action === "seekto") throw new Error("unsupported action");
      if (callback) handlers.set(action, callback);
      else handlers.delete(action);
    },
    setPositionState(state) { this.position = state; },
  };
  const oldNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { value: { mediaSession: session }, configurable: true });
  globalThis.MediaMetadata = class { constructor(data) { Object.assign(this, data); } };
  t.after(() => {
    delete globalThis.MediaMetadata;
    if (oldNavigator) Object.defineProperty(globalThis, "navigator", oldNavigator);
    else delete globalThis.navigator;
  });

  const { transport, audio } = fixture();
  handlers.get("play")();
  assert.equal(session.playbackState, "playing");
  handlers.get("nexttrack")();
  assert.equal(session.metadata.title, "Song 4");
  handlers.get("seekforward")({ seekOffset: 5 });
  audio.duration = 66;
  audio.dispatchEvent(new Event("loadedmetadata"));
  assert.deepEqual(session.position, { duration: 66, playbackRate: 1, position: 5 });
  handlers.get("pause")();
  assert.ok(audio.paused);
  transport.dispose();
  assert.equal(handlers.size, 0);
  assert.equal(session.metadata, null);
  assert.equal(session.playbackState, "none");
});
test("playlists honor their own sequence and leave the library intact", () => {
  const { transport, audio } = fixture();
  transport.playCollection([4, 0], 4);
  assert.deepEqual(transport.upcoming, [0]);
  transport.add({id: 10, url: "blob:local", title: "Recorded"});
  transport.selectQueued(0);
  audio.finish();
  assert.ok(audio.ended);
  transport.select(4);
  assert.deepEqual(transport.upcoming, [9, 10]);
});
