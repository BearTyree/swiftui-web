import { parseLRC } from "./lrc.js";

const stem = file => file.name.replace(/\.[^.]+$/, "").trim();
const key = file => stem(file).normalize("NFC").toLowerCase();

function readDuration(url) {
  const audio = new Audio();
  audio.preload = "metadata";
  return new Promise(resolve => {
    const timeout = setTimeout(finish, 8000);
    function finish(duration = 0) {
      clearTimeout(timeout);
      audio.onloadedmetadata = audio.onerror = null;
      audio.removeAttribute("src");
      audio.load();
      resolve(duration);
    }
    audio.onloadedmetadata = () => finish(audio.duration);
    audio.onerror = () => finish();
    audio.src = url;
  });
}

async function readTrack(file, sidecar) {
  let url;
  try {
    url = URL.createObjectURL(file);
    const duration = await readDuration(url);
    if (Number.isFinite(duration) && duration > 0) {
      const name = stem(file) || file.name;
      const parts = /^(.+?)\s+[-–—]\s+(.+)$/.exec(name);
      const artist = parts?.[1] || "On this device";
      const title = parts?.[2] || name;
      let lyrics = [];
      if (sidecar) {
        try { lyrics = parseLRC(await sidecar.text()); }
        catch { /* Unreadable lyrics don't prevent playback. */ }
      }
      return { title, artist, url, duration, lyrics };
    }
  } catch { /* A file may have been moved since selection. */ }
  if (url) URL.revokeObjectURL(url);
  return null;
}

/**
 * Pair local audio with optional same-name .lrc files, keeping selection
 * order. The caller owns each returned object URL until the track is removed.
 */
export async function importTracks(files, firstId) {
  const sidecars = new Map();
  const songs = [];
  for (const file of files) {
    if (!file.size) continue;
    if (/\.lrc$/i.test(file.name)) sidecars.set(key(file), file);
    else if (/^audio\//i.test(file.type) || /\.(?:aac|aiff?|caf|flac|m4a|mp3|mp4|oga|ogg|opus|wav|webm)$/i.test(file.name)) {
      songs.push(file);
    }
  }
  const tracks = [];
  // Bound active decoders when a whole album is selected.
  for (let i = 0; i < songs.length; i += 4) {
    const batch = songs.slice(i, i + 4).map(file => readTrack(file, sidecars.get(key(file))));
    for (const track of await Promise.all(batch)) {
      if (track) tracks.push({ id: firstId + tracks.length, ...track });
    }
  }
  return tracks;
}
