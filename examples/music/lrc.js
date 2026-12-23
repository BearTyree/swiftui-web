const offsetTag = /^\[offset\s*:\s*([+-]?\d+(?:\.\d+)?)\s*\]$/i;
const timeTag = /^\[(\d+):([0-5]\d)(?:[.:](\d+))?\][ \t]*/;

/** Parse plain LRC into stable, ascending [seconds, text] pairs. */
export function parseLRC(source) {
  if (typeof source !== "string") return [];
  const lyrics = [];
  let offsetMs = 0;
  for (const line of source.split(/\r\n?|\n/)) {
    let rest = line.trim();
    const offset = offsetTag.exec(rest);
    if (offset) {
      const value = Number(offset[1]);
      if (Math.abs(value) <= Number.MAX_SAFE_INTEGER) offsetMs = value;
      continue;
    }
    // A repeated refrain can have several time codes on one line.
    const times = [];
    let match;
    while ((match = timeTag.exec(rest))) {
      const seconds = Number(match[1]) * 60 + Number(match[2]) +
        (match[3] ? Number("0." + match[3]) : 0);
      if (seconds * 1000 <= Number.MAX_SAFE_INTEGER) times.push(seconds);
      rest = rest.slice(match[0].length);
    }
    for (const time of times) lyrics.push([time, rest]);
  }
  lyrics.sort((a, b) => a[0] - b[0]);
  // Global offset applies even when its tag follows the lyrics.
  if (offsetMs) {
    for (const entry of lyrics) {
      entry[0] = Math.max(0, Math.round(entry[0] * 1000 - offsetMs) / 1000);
    }
  }
  return lyrics;
}

/** Last active line, including after a backwards seek. -1 during the intro. */
export function lyricIndex(lyrics, time) {
  if (!Array.isArray(lyrics) || !Number.isFinite(time)) return -1;
  let lo = 0, hi = lyrics.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (lyrics[mid][0] <= time) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}
