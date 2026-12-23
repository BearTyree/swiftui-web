const events = ["loadedmetadata", "durationchange", "seeked", "ratechange", "playing", "pause", "ended"];

/** Optional lock-screen controls. Browsers can implement just a subset of the actions. */
export function attachMediaSession(audio, { onNext, onPrevious, onToggle, onSeek }) {
  const session = globalThis.navigator?.mediaSession;
  if (!session) return { update() {}, dispose() {} };

  const registered = [];
  function listen(action, callback) {
    try {
      session.setActionHandler(action, callback);
      registered.push(action);
    } catch { /* Unsupported media action. */ }
  }
  listen("play", () => onToggle(true));
  listen("pause", () => onToggle(false));
  listen("nexttrack", onNext);
  listen("previoustrack", onPrevious);
  listen("seekto", ({ seekTime }) => onSeek(seekTime));
  listen("seekforward", ({ seekOffset = 10 }) => onSeek(audio.currentTime + seekOffset));
  listen("seekbackward", ({ seekOffset = 10 }) => onSeek(audio.currentTime - seekOffset));

  // The OS extrapolates the timeline. Avoid sending IPC on every timeupdate.
  function sync() {
    const { duration, playbackRate, currentTime } = audio;
    try {
      session.playbackState = audio.paused || audio.ended ? "paused" : "playing";
      if (Number.isFinite(duration) && duration > 0 && playbackRate) {
        const position = Math.max(0, Math.min(duration, currentTime));
        session.setPositionState?.({ duration, playbackRate, position });
      } else {
        session.setPositionState?.();
      }
    } catch { /* Position state is optional. */ }
  }

  for (const event of events) audio.addEventListener(event, sync);
  return {
    update({ title, artist, album = "", artwork }) {
      if (typeof MediaMetadata === "function") {
        try {
          session.metadata = new MediaMetadata({ title, artist, album, artwork: artwork ? [{ src: artwork }] : [] });
        } catch {
          session.metadata = new MediaMetadata({ title, artist, album });
        }
      }
      sync();
    },
    dispose() {
      for (const event of events) audio.removeEventListener(event, sync);
      for (const action of registered) session.setActionHandler(action, null);
      session.metadata = null;
      session.playbackState = "none";
      session.setPositionState?.();
    },
  };
}
