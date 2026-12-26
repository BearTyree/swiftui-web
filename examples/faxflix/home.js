import { Button, Group } from '../../dist/views.js';
import { setPauseButton } from './screen.js';

export function groupShows(items) {
  const shows = new Map();
  for (const episode of items.filter((item) => item.season)) {
    if (!shows.has(episode.seriesId)) {
      shows.set(episode.seriesId, {
        id: episode.seriesId,
        type: 'series',
        title: episode.seriesTitle,
        added: episode.added,
        episodes: [],
        seasons: [],
        ...episode.seriesArt,
        details: episode.seriesDetails,
        synopsis: episode.seriesSynopsis,
      });
    }
    const show = shows.get(episode.seriesId);
    show.added = Math.max(show.added, episode.added);
    show.episodes.push(episode);
    if (!show.seasons.includes(episode.season)) show.seasons.push(episode.season);
  }
  for (const show of shows.values()) {
    show.seasons.sort((a, b) => a - b);
    show.episodes.sort((a, b) => a.season - b.season || a.number - b.number);
  }
  return [...shows.values()];
}

// Rank a show by what was watched, even when the next episode hasn't started.
// Browsing a different season never changes the playback target.
function continuation(title, { progress, done, lastPlayed }) {
  const videos = title.episodes ?? [title];
  let latest = -1;
  let playedAt = 0;
  for (const [index, { id }] of videos.entries()) {
    if (!(progress?.[id] > 0) && !done?.[id]) continue;
    const stamp = lastPlayed?.[id] ?? 0;
    // Older history has no timestamps. Prefer the later episode on a tie.
    if (stamp >= playedAt) {
      latest = index;
      playedAt = stamp;
    }
  }
  if (latest < 0) return;
  const target = videos.find((video, index) => index >= latest && !done?.[video.id]);
  if (target) return { title, target, playedAt };
}

export function resumeEpisode(show, state) {
  return continuation(show, state)?.target;
}

export function homeCollections(items, series, state) {
  const films = items.filter((item) => !item.season);
  const titles = [...films, ...series];
  const unfinished = titles
    .map((title) => continuation(title, state))
    .filter(Boolean)
    .sort((a, b) => b.playedAt - a.playedAt)
    .map((entry) => entry.title);
  const watching = ['continue', 'Continue Watching', unfinished];
  const short = films.filter(
    ({ id, duration }) =>
      duration > 0 && duration < 2 * 3600 && !state.done?.[id] && !(state.progress?.[id] > 0),
  );
  // A fourth entry adds a second category at the same vertical stop.
  if (short.length) watching.push(['short', 'Movies Under 2 Hours', short]);
  const recent = titles.sort((a, b) => b.added - a.added);
  const weekly = films.filter(film => film.weeklyRank >= 0).sort((a, b) => a.weeklyRank - b.weeklyRank);
  return [
    ['weekly', 'This Week’s Picks', weekly],
    watching,
    ['movies', 'Movies', films],
    ['tv', 'TV Shows', series],
    ['recent', 'Recently Added', recent],
  ].filter(([, , list]) => list.length);
}

// Catalog providers sometimes tag both halves of the same genre separately.
const genreNames = new Map(
  [
    ['Action & Adventure', ['Action', 'Adventure']],
    ['Sci-Fi & Fantasy', ['Sci-Fi', 'Science Fiction', 'Science-Fiction', 'Fantasy']],
    ['Mystery & Thriller', ['Mystery', 'Thriller', 'Thrillers']],
    ['Music & Musicals', ['Music', 'Musical']],
  ].flatMap(([name, tags]) => [name, ...tags].map((tag) => [tag.toLowerCase(), name])),
);

export function genreCollections(titles) {
  const genres = new Map();
  for (const title of titles) {
    const tags = title.details?.genres?.map((tag) => tag.trim()).filter(Boolean) || [];
    if (!tags.length) tags.push('Uncategorized');
    for (const tag of tags) {
      const name = genreNames.get(tag.toLowerCase()) || tag;
      const key = 'genre-' + name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-');
      if (!genres.has(key)) genres.set(key, [key, name, new Set()]);
      genres.get(key)[2].add(title);
    }
  }
  // Lead with the fullest shelves. Keep smaller genres when they're the
  // only way to reach a title, including local titles without metadata.
  const seen = new Set();
  const rows = [];
  const ranked = [...genres.values()].sort((a, b) => b[2].size - a[2].size);
  for (const [key, name, members] of ranked) {
    const list = [...members];
    const fresh = list.filter((title) => !seen.has(title));
    if (members.size < Math.min(8, Math.ceil(titles.length / 3)) && !fresh.length) continue;
    rows.push([key, name, [...fresh, ...list.filter((title) => seen.has(title))]]);
    for (const title of fresh) seen.add(title);
  }
  return rows;
}

// Advance the feature or cycle through a title’s stills. Waiting for the
// artwork before starting the timer keeps a slow first load from skipping it.
export function createCarousel(features, select, available, changeStill) {
  const positions = document.querySelector('#positions');
  const pause = document.querySelector('#pauseFeature');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let overview, timer;
  let index = 0, still = 0, revision = 0;
  let paused = reduce.matches;
  const dots = features.map((item, i) =>
    Button(
      {
        class: 'position',
        'aria-label': `Show ${item.title}, ${i + 1} of ${features.length}`,
        action: () => show(i),
      },
      Group({ as: 'span', class: 'indicator' }),
    ),
  );
  positions.replaceChildren(...dots);

  function open(title, { ready, episodes = false } = {}) {
    overview = title;
    still = 0;
    positions.hidden = !!title || features.length < 2;
    document.querySelector('#browseEpisodes').hidden = !episodes;
    pause.hidden = title ? title.stills.length < 2 : features.length < 2;
    document.querySelector('#rotation').hidden = !episodes && pause.hidden;
    if (title) schedule(ready ?? select(title));
    else show();
  }
  function stop() {
    revision++;
    clearTimeout(timer);
  }
  async function schedule(ready) {
    stop();
    const turn = revision;
    await ready;
    if (turn !== revision || paused || !available() || overview?.stills.length === 1) return;
    timer = setTimeout(() => {
      if (!available()) return;
      if (!overview) return show(index + 1);
      still = (still + 1) % overview.stills.length;
      schedule(changeStill(overview, overview.stills[still]));
    }, 7500);
  }
  function show(n = index) {
    if (overview || !features.length) return;
    const direction = Math.sign(n - index);
    index = (n + features.length) % features.length;
    dots.forEach((button, i) => button.setAttribute('aria-current', i === index));
    schedule(select(features[index], direction));
  }
  function step(dir) {
    show(index + dir);
    if (positions.contains(document.activeElement)) dots[index].focus({ preventScroll: true });
  }
  // Horizontal swipes between features leave vertical scrolling and the
  // episode and poster tracks to their native scroll views.
  const browser = document.querySelector('#browser');
  let swipe;
  browser.addEventListener(
    'touchstart',
    (event) => {
      swipe =
        !overview &&
        available() &&
        event.touches.length === 1 &&
        !event.target.closest('button, .homeRow')
          ? event.touches[0]
          : null;
    },
    { passive: true },
  );
  browser.addEventListener(
    'touchend',
    (event) => {
      if (!swipe || !available()) return;
      const end = event.changedTouches[0];
      const dx = swipe.clientX - end.clientX;
      const dy = swipe.clientY - end.clientY;
      swipe = null;
      if (Math.abs(dx) > Math.max(44, 1.5 * Math.abs(dy))) step(Math.sign(dx));
    },
    { passive: true },
  );
  function setPaused(value) {
    paused = value;
    setPauseButton(paused);
    if (paused) stop();
    else schedule();
  }
  pause.onclick = () => setPaused(!paused);
  setPauseButton(paused);
  reduce.addEventListener('change', () => setPaused(reduce.matches));
  document.addEventListener('visibilitychange', () => document.hidden ? stop() : schedule());
  return { open, step, schedule, stop, hold: stop, resume: () => schedule() };
}
