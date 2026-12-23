import { PlayQueue } from "./queue.js";
import { attachMediaSession } from "./media.js";

/**
 * Bind one audio element to a queue of { id, url, title, artist, artwork?, duration? }.
 * onChange tracks queue mutations. Observe the element's media events for actual playback.
 * Object URLs belong to the caller, so they can be reused elsewhere in the library.
 */
export function createTransport(audio, tracks, { onChange = () => {}, onError = () => {} } = {}) {
  const library = new PlayQueue(tracks.map(track => track.id));
  let queue = library;
  const catalog = new Map(tracks.map(track => [track.id, track]));
  let loaded, disposed = false, reported = false, generation = 0;

  function report() {
    if (disposed || reported) return;
    reported = true;
    onError(`Couldn’t play “${catalog.get(queue.current).title}”. Try another track.`);
  }

  function seek(seconds) {
    if (disposed || !Number.isFinite(seconds)) return;
    const duration = Number.isFinite(audio.duration) ? audio.duration : catalog.get(queue.current).duration;
    audio.currentTime = Math.max(0, Number.isFinite(duration) ? Math.min(seconds, duration) : seconds);
  }

  function toggle(shouldPlay) {
    if (disposed) return;
    const token = ++generation;
    if (typeof shouldPlay !== "boolean") shouldPlay = audio.paused || audio.ended;
    if (!shouldPlay) return audio.pause();

    // Start directly in the activation event, including on mobile Safari.
    reported = false;
    if (audio.error) audio.load();
    else if (audio.ended) seek(0);
    return audio.play().catch(error => {
      // An intervening load, pause or skip can reject the previous play request.
      if (generation !== token || disposed || error.name === "AbortError") return;
      if (error.name === "NotAllowedError") onError("Press Play to start listening.");
      else report();
    });
  }

  function load(id, play) {
    ++generation;
    if (loaded !== id) {
      const track = catalog.get(id);
      loaded = id;
      reported = false;
      audio.src = track.url;
      audio.load();
      media.update(track);
    } else {
      seek(0);
    }
    return play ? toggle(true) : audio.pause();
  }

  function change(id, play) {
    const result = load(id, play);
    onChange();
    return result;
  }

  function next() {
    if (!disposed) return change(queue.next(), !audio.paused);
  }

  function previous() {
    if (disposed) return;
    if (audio.currentTime > 3 && !audio.ended) return seek(0);
    return change(queue.previous(), !audio.paused);
  }

  function ended() {
    if (!audio.ended) return;
    const target = queue.next(true);
    if (target !== null) change(target, true);
  }

  const media = attachMediaSession(audio, {
    onNext: next, onPrevious: previous, onToggle: toggle, onSeek: seek,
  });
  audio.addEventListener("error", report);
  audio.addEventListener("ended", ended);
  load(queue.current, false);

  return {
    get current() { return queue.current; },
    get upcoming() { return queue.upcoming; },
    neighbor(direction) { return queue.neighbor(direction); },
    step(direction) {
      if (!disposed) return change(direction > 0 ? queue.next() : queue.previous(), !audio.paused);
    },
    get repeat() { return queue.repeat; },
    get shuffled() { return queue.shuffled; },
    toggle, next, previous, seek,
    select(id) {
      if (disposed) return;
      queue = library;
      return change(queue.select(id), true);
    },
    playCollection(ids, id) {
      if (disposed) return;
      if (!ids.every(key => catalog.has(key))) throw new RangeError("Unknown track in playlist");
      queue = new PlayQueue(ids, id);
      return change(id, true);
    },
    selectQueued(id) {
      if (!disposed) return change(queue.select(id), true);
    },
    add(track) {
      if (disposed) return;
      library.add(track.id);
      catalog.set(track.id, track);
      onChange();
    },
    setVolume(value) {
      if (disposed || !Number.isFinite(value)) return;
      audio.volume = Math.min(1, Math.max(0, value));
      if (audio.volume > 0 && audio.muted) audio.muted = false;
    },
    move(id, delta) {
      if (!disposed && queue.move(id, delta)) onChange();
    },
    toggleShuffle() {
      if (disposed) return;
      queue.toggleShuffle();
      onChange();
    },
    cycleRepeat() {
      if (disposed) return;
      queue.cycleRepeat();
      onChange();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      ++generation;
      audio.removeEventListener("error", report);
      audio.removeEventListener("ended", ended);
      media.dispose();
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    },
  };
}
