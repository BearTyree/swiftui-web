import { Grid, Group, Image, Text, VStack, mountView } from '../../dist/views.js';
import { catalog } from './catalog.js';

const tmdb = 'https://www.themoviedb.org';

function imageSources(item) {
  const labels = new Map([[item.poster, 'Poster'], [item.landscape, 'Widescreen poster'], [item.logo, 'Title logo']]);
  item.stills.forEach((file, i) => labels.set(file, 'Still ' + (i + 1)));
  item.episodes?.forEach((season, s) => season.forEach((file, e) => {
    labels.set(file, 'S' + (s + 1) + ' E' + (e + 1));
  }));
  const links = Object.entries(item.sources).map(([file, href], i) =>
    Text({ as: 'a', href }, labels.get(file) ?? 'Image ' + (i + 1)));
  return Group({ as: 'details' },
    Text({ as: 'summary' }, 'Image sources'),
    Group({ class: 'sources' }, ...links));
}

function entry(item) {
  const href = tmdb + (item.seasons ? '/tv/' : '/movie/') + item.tmdb;
  return Group({ as: 'section', id: item.id },
    VStack({ as: 'a', href, alignment: 'leading', spacing: 10 },
      Image({ src: item.path + item.poster, loading: 'lazy', width: 160, height: 240, alt: '', cornerRadius: 8 }),
      Text({ as: 'h2' }, item.title)),
    imageSources(item));
}

mountView(document.body, Group({ as: 'main' },
  Text({ as: 'a', href: './' }, 'Back to Faxflix'),
  Text({ as: 'h1' }, 'Artwork credits'),
  Text({ as: 'p' }, 'Posters, title logos, stills and episode information come from The Movie Database. This SwiftUI Web demo doesn’t stream movies or TV episodes.'),
  Group({ as: 'aside' },
    Group({ as: 'a', href: tmdb }, Image({ src: './tmdb.svg', width: 108, alt: 'The Movie Database (TMDB)' })),
    Text({ as: 'p' }, 'This product uses the TMDB API but is not endorsed or certified by TMDB.')),
  Grid({ class: 'gallery' }, ...[...catalog].sort((a, b) => a.title.localeCompare(b.title)).map(entry))));
document.getElementById(location.hash.slice(1))?.scrollIntoView();
