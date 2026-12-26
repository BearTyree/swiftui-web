import movies from './art/movies/data.json';
import shows from './art/series/data.json';

export const catalog = [...movies, ...shows].map(title => ({
  ...title, path: title.seasons ? './art/series/' : './art/movies/',
}));

function artwork({ path, poster, landscape, logo, stills }) {
  const frames = stills.map(file => path + file);
  const [hero] = frames;
  return {
    hero, thumb: hero, backdrop: hero, landscape: path + landscape,
    logo: path + logo, poster: path + poster, stills: frames,
  };
}

// Curate the carousel and square shelf separately so the opening shot
// doesn't immediately repeat in the first tile.
const lineup = ['dune', 'spider-verse', 'the-batman', 'barbie', 'interstellar'];
const picks = ['spider-verse', 'blade-runner-2049', 'the-batman', 'barbie',
  'grand-budapest', 'wild-robot', 'everything-everywhere', 'knives-out'];
const films = catalog.filter(film => !film.seasons).map(film => {
  const { id, title, year, minutes, genres, synopsis, cast, director } = film;
  return {
    id, title, year, duration: minutes * 60, added: year,
    details: { genres, synopsis, cast, director },
    weeklyRank: picks.indexOf(id), featured: lineup.includes(id),
    ...artwork(film),
  };
});
function rank(item) {
  return item.featured ? lineup.indexOf(item.id) : lineup.length;
}
films.sort((a, b) => rank(a) - rank(b));

// Each sampled episode has its own still. Keep the series title and poster
// for the series overview, where the preview can cycle through the season.
const episodes = catalog.filter(show => show.seasons).flatMap(show => {
  const seriesArt = artwork(show);
  const scenes = show.episodes.flat().map(file => show.path + file);
  seriesArt.stills.push(...scenes);
  return show.seasons.flatMap((titles, s) => titles.map((title, n) => {
    const scene = show.path + show.episodes[s][n];
    return {
      id: [show.id, s + 1, n + 1].join('-'),
      seriesId: show.id, seriesTitle: show.title, seriesSynopsis: show.synopsis,
      seriesArt, seriesDetails: { genres: show.genres, cast: show.cast }, added: show.year,
      season: s + 1, number: n + 1, title, duration: show.episodeMinutes[s][n] * 60,
      hero: scene, thumb: scene, backdrop: scene, landscape: scene,
      stills: [scene, seriesArt.hero],
    };
  }));
});

export const items = [...films, ...episodes];

// Sample progress is confined to this page. Reload to reset the demo.
export function initialState() {
  const progress = {};
  const samples = ['severance-1-2', 'arrival', 'stranger-things-2-1', 'inception',
    'ted-lasso-1-4', 'everything-everywhere', 'loki-1-2', 'oppenheimer'];
  const fractions = [.34, .72, .18, .53, .84, .23, .39, .62];
  samples.forEach((id, i) => {
    const item = items.find(entry => entry.id === id);
    if (item) progress[id] = Math.floor(item.duration * fractions[i]);
  });
  return { progress, done: {}, lastPlayed: {} };
}
