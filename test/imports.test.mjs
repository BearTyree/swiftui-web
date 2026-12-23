import assert from "node:assert/strict";
import test from "node:test";
import { importTracks } from "../examples/music/imports.js";
import { lyricIndex, parseLRC } from "../examples/music/lrc.js";

test("multi-stamp lyrics apply global offset, retain brackets, Unicode and stable ties", () => {
  const input = "\uFEFF[al: Low Tide]\r[1:00.505][0:00.2]  Hé, [oh] 🌊\r\n" +
    "[00:02:23]first\n[00:02.230]second\n[00:12.5]\n[offset:+300]";
  const lines = parseLRC(input);
  assert.deepEqual(lines, [
    [0, "Hé, [oh] 🌊"], [1.93, "first"], [1.93, "second"], [12.2, ""], [60.205, "Hé, [oh] 🌊"],
  ]);
  for (const [time, index] of [[12.2, 3], [1.93, 2], [0, 0], [-1, -1], [64, 4], [NaN, -1]]) {
    assert.equal(lyricIndex(lines, time), index);
  }
  assert.deepEqual(parseLRC("[offset:-300]\n[00:05]Later"), [[5.3, "Later"]]);
});

test("malformed timestamps and absent LRC don't create active lines", () => {
  assert.deepEqual(parseLRC(null), []);
  assert.deepEqual(parseLRC("[1:60]bad\n[01:xx]bad\n[00:00.]bad\n[" + "1".repeat(500) + ":00]bad"), []);
  assert.equal(lyricIndex([], 0), -1);
  assert.equal(lyricIndex(undefined, 0), -1);
  assert.equal(lyricIndex([[3, "song"]], 2.999), -1);
});

function probes(t, durations) {
  const released = [], unloaded = [];
  t.mock.method(URL, "createObjectURL", file => file.name);
  t.mock.method(URL, "revokeObjectURL", url => released.push(url));
  const originalAudio = Object.getOwnPropertyDescriptor(globalThis, "Audio");
  t.after(() => {
    if (originalAudio) Object.defineProperty(globalThis, "Audio", originalAudio);
    else delete globalThis.Audio;
  });
  globalThis.Audio = class {
    set src(url) {
      assert.equal(this.preload, "metadata");
      this.url = url;
      this.duration = durations[url];
      if (this.duration !== "timeout") queueMicrotask(() => {
        if (this.duration === undefined) this.onerror();
        else this.onloadedmetadata();
      });
    }
    removeAttribute(name) {
      assert.equal(name, "src");
      assert.equal(this.onloadedmetadata, null);
      assert.equal(this.onerror, null);
    }
    load() { unloaded.push(this.url); }
  };
  return { released, unloaded };
}

test("local imports preserve order, pair lyrics, skip unusable files and release only rejected URLs", async t => {
  const song = "Söley – Night.v2.mp3";
  const { released, unloaded } = probes(t, { [song]: 3.23, "Cold.wav": 45, "Silent.mp3": 0, "Live.ogg": Infinity });
  const badLRC = new File(["x"], "Cold.lrc");
  badLRC.text = async () => { throw new Error("Unavailable"); };
  const files = [
    new File(["x"], "Missing.m4a"), new File(["x"], song),
    new File(["x"], "Silent.mp3"), new File(["x"], "note.txt"), new File([], "Empty.mp3"),
    badLRC, new File(["x"], "Live.ogg"), new File(["x"], "Cold.wav"),
    new File(["[0:01.2]Line"], "SO\u0308LEY – NIGHT.V2.LRC"),
  ];
  assert.deepEqual(await importTracks(files, 8), [
    { id: 8, title: "Night.v2", artist: "Söley", duration: 3.23, url: song, lyrics: [[1.2, "Line"]] },
    { id: 9, title: "Cold", artist: "On this device", duration: 45, url: "Cold.wav", lyrics: [] },
  ]);
  assert.deepEqual(released, ["Missing.m4a", "Silent.mp3", "Live.ogg"]);
  assert.deepEqual(unloaded, ["Missing.m4a", song, "Silent.mp3", "Live.ogg", "Cold.wav"]);
});

test("a stalled metadata probe times out and releases its object URL", async t => {
  const { released, unloaded } = probes(t, { "Stalled.wav": "timeout" });
  t.mock.method(globalThis, "setTimeout", (finish, ms) => {
    assert.equal(ms, 8000);
    queueMicrotask(finish);
  });
  assert.deepEqual(await importTracks([new File(["x"], "Stalled.wav")], 3), []);
  assert.deepEqual(released, ["Stalled.wav"]);
  assert.deepEqual(unloaded, ["Stalled.wav"]);
});
