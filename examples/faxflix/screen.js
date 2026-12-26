import { player } from './player.js';
import { searchScreen } from './discover.js';
import { interactiveTransition } from '../../dist/interactive.js';
import { Spring } from '../../dist/spring.js';
import {
  Button,
  FullScreenCover,
  focusLift,
  Grid,
  Group,
  HStack,
  Image,
  ScrollView,
  TabBar,
  Text,
  VStack,
  glassEffect,
  mountView,
} from '../../dist/views.js';

function icon(name) {
  const icons = document.querySelector('#icons').content;
  const symbol = icons.querySelector('[data-icon="' + name + '"]').cloneNode(true);
  symbol.setAttribute('aria-hidden', 'true');
  return symbol;
}

function iconButton(name, title, props = {}) {
  return Button({ id: name, class: 'circle', title, 'aria-label': title, ...props }, icon(name));
}

// The shared clear material handles local dimming under the white labels.
const lensMaterial = { artwork: '#backdrop img', material: 'clear' };
const material = { ...lensMaterial, interactive: false };
function navigation() {
  const tab = (id, name) => Button({ id, 'aria-pressed': id === 'home' }, icon(id), Text(name));
  return Group(
    { as: 'header' },
    glassEffect(iconButton('back', 'Back', { id: 'allShows', hidden: true }), lensMaterial),
    TabBar(
      { 'aria-label': 'Library', glass: material },
      Group({ id: 'tabSelection', 'aria-hidden': true, cornerRadius: 999 }),
      Button(
        { id: 'home', 'aria-label': 'Home', 'aria-pressed': true },
        Group({ as: 'span', class: 'wordmark', 'aria-hidden': true }),
      ),
      tab('shows', 'TV Shows'),
      tab('movies', 'Movies'),
      glassEffect(iconButton('search', 'Search'), lensMaterial),
      iconButton('expand', 'Enter full screen'),
    ),
    iconButton('back', 'Back to Top', { id: 'scrollToTop', inert: true }),
  );
}

function trackTabSelection(bar) {
  const selection = bar.querySelector('#tabSelection');
  const spring = Spring.smooth({ duration: 0.29 });
  const x = interactiveTransition(
    (left) => (selection.style.transform = `translateX(${left}px)`),
    { spring },
  );
  const width = interactiveTransition((size) => (selection.style.width = `${size}px`), { spring });
  let active;

  // Layout offsets exclude the button's press scale and the bar's scroll animation.
  function place(tab, animate) {
    const { offsetLeft } = tab;
    const { width: size, height } = getComputedStyle(tab);
    selection.style.height = height;
    if (animate) {
      void x.animate(offsetLeft);
      void width.animate(parseFloat(size));
    } else {
      x.set(offsetLeft);
      width.set(parseFloat(size));
    }
  }
  const changes = new MutationObserver(() => {
    const tab = bar.querySelector('[aria-pressed=true]');
    if (!tab || tab === active) return;
    place(tab, !!active);
    active = tab;
  });
  changes.observe(bar, { subtree: true, attributeFilter: ['aria-pressed'] });
  const sizes = new ResizeObserver(() => {
    if (active) place(active, false);
  });
  for (const tab of bar.querySelectorAll('[aria-pressed]')) sizes.observe(tab, { box: 'border-box' });
  return () => {
    changes.disconnect();
    sizes.disconnect();
    x.dispose();
    width.dispose();
  };
}

function library() {
  const backdrop = Group({ id: 'backdrop', 'aria-hidden': true });
  const lens = (id, name, props) =>
    glassEffect(iconButton(id, name, { class: 'circle lens', ...props }), lensMaterial);
  return Group(
    { id: 'scene' },
    Group({ id: 'featureMedia', 'aria-hidden': true }, backdrop),
    navigation(),
    HStack(
      { id: 'rotation', role: 'group', 'aria-label': 'Preview controls', hidden: true },
      HStack({ id: 'positions', role: 'group', 'aria-label': 'Featured movies' }),
      iconButton('forward', 'Browse episodes', { id: 'browseEpisodes', hidden: true }),
      iconButton('pause', 'Pause previews', { id: 'pauseFeature' }),
    ),
    ScrollView(
      { as: 'main', id: 'browser' },
      Group(
        { as: 'section', id: 'stage', 'aria-label': 'Now selected' },
        VStack(
          { class: 'info', alignment: 'leading' },
          Text({ class: 'context', id: 'context' }),
          Text({ as: 'h1', id: 'title' }),
          HStack({ id: 'meta' }),
          Text({ as: 'p', id: 'summary', hidden: true }),
          Text({ id: 'movieFacts', hidden: true }),
          HStack(
            { class: 'actions' },
            Button({ id: 'play' }, icon('play'), Text('Play'), icon('forward')),
            glassEffect(Button({ id: 'viewShow', hidden: true }, 'View Show'), lensMaterial),
            lens('details', 'Movie details', { hidden: true }),
            lens('watched', 'Mark watched', { 'aria-pressed': false }),
            lens('restart', 'Restart from beginning', { hidden: true }),
          ),
        ),
        VStack({ as: 'aside', id: 'movieCredits', alignment: 'leading', hidden: true }),
      ),
      Group({ id: 'homeRows', hidden: true }),
    ),
  );
}

function closeButton(name, label) {
  return iconButton(name, label, { id: undefined, class: 'circle close' });
}

function categoryScreen() {
  return FullScreenCover(
    { id: 'categoryPage', 'aria-labelledby': 'categoryTitle' },
    HStack(
      { class: 'categoryHeading' },
      glassEffect(iconButton('back', 'Back', { id: 'categoryBack' }), { artwork: false }),
      Text({ id: 'categoryTitle', as: 'h1' }),
    ),
    ScrollView({ id: 'categoryScroll' }, Grid({ id: 'categoryGrid' })),
  );
}

function infoPanel() {
  return FullScreenCover(
    { id: 'finder', 'aria-label': 'Movie details' },
    glassEffect(
      VStack(
        { class: 'panel', cornerRadius: 34 },
        HStack({ class: 'searchRow' }, closeButton('close', 'Close details')),
        ScrollView({ id: 'movieDetails' }),
      ),
      { artwork: false, interactive: false },
    ),
  );
}

export function setPauseButton(paused) {
  const button = document.querySelector('#pauseFeature');
  button.setAttribute('aria-label', (button.title = paused ? 'Resume previews' : 'Pause previews'));
  button.querySelector('svg').replaceWith(icon(paused ? 'play' : 'pause'));
}

export function mountScreen() {
  const screen = mountView(
    document.body,
    library(),
    categoryScreen(),
    searchScreen(),
    infoPanel(),
    player(),
    Text({ as: 'div', id: 'toast', role: 'status' }),
  );
  const stopTracking = trackTabSelection(document.querySelector('nav'));
  return {
    dispose() {
      stopTracking();
      screen.dispose();
    },
  };
}

export function artwork(item, kind = 'thumb', loading = 'eager') {
  const image = Image({
    loading,
    alt: '',
    decoding: 'async',
    fetchpriority: loading === 'eager' ? 'high' : 'auto',
    src: item[kind],
  });
  if (item.type === 'series' || item.season) image.classList.add('showStill');
  return image;
}

// Give thumbnails at the edge of the viewport priority over the rest of the shelf.
export function revealArtwork(root) {
  const visible = [...root.querySelectorAll('.art')].filter((art) => {
    const { top, bottom, left, right } = art.getBoundingClientRect();
    return bottom > 0 && top < innerHeight && right > 0 && left < innerWidth;
  });
  const images = visible.flatMap((art) => [...art.querySelectorAll('img')]);
  for (const image of images) {
    image.fetchPriority = 'high';
    image.loading = 'eager';
  }
}

export function movieCredits(details) {
  const credits = [];
  if (details.cast?.length) {
    credits.push(Text({ as: 'p' }, Text('Starring '), details.cast.slice(0, 3).join(', ')));
  }
  if (details.director) credits.push(Text({ as: 'p' }, Text('Director '), details.director));
  return credits;
}

export function movieDetails(item) {
  const d = item.details;
  return [
    HStack(
      { class: 'detailHeading' },
      item.poster && Image({ class: 'poster', src: item.poster, alt: '', cornerRadius: 11 }),
      VStack(
        { alignment: 'leading', spacing: 6 },
        Text({ as: 'h2' }, item.title),
        Text(d.genres.join(', ')),
        Text([item.year, d.rating].filter(Boolean).join(' · ')),
      ),
    ),
    Text({ as: 'p' }, d.synopsis),
    ...movieCredits(d),
    Text({ as: 'p' }, 'This demo shows artwork only. It doesn’t play the movie.'),
    Text({ as: 'a', href: './credits.html#' + item.id, target: '_blank', rel: 'noopener' }, 'Artwork credits'),
  ];
}

function choiceOverlay(item) {
  const info = item.type === 'series' ? 'TV Show' : item.year;
  return VStack(
    { as: 'span', class: 'choiceCopy', alignment: 'leading' },
    item.logo
      ? Image({ class: 'choiceLogo', src: item.logo, alt: '', loading: 'lazy', decoding: 'async' })
      : Text({ class: 'choiceTitle' }, item.title),
    Text(
      { class: 'choiceMeta' },
      [item.details?.genres?.[0], info].filter(Boolean).join(' · '),
      Text({ class: 'tick' }),
    ),
  );
}

export function mediaCard(item, duration, select, play, layout = 'landscape') {
  const isShow = item.type === 'series';
  const choice = layout === 'weekly' || layout === 'recent';
  const label = layout === 'weekly' ? 'Faxflix Choice' : 'Recently Added';
  const kind = choice ? 'backdrop' : layout;
  const source = item[kind]
    ? kind
    : (choice || layout === 'poster') && item.hero
      ? 'hero'
      : 'thumb';
  const photo = artwork(item, source, 'lazy');
  if (choice) photo.classList.add('choiceBackdrop');
  const number = isShow
    ? item.seasons.length + ' season' + (item.seasons.length > 1 ? 's' : '')
    : item.season
      ? 'Episode ' + item.number
      : String(item.year);
  const card = Button(
    {
      class: 'card ' + (choice ? 'choice' : layout) + 'Card' + (isShow ? ' showCard' : ''),
      cornerRadius: 0,
      pressedScale: 0.98,
      'data-id': item.id,
      'aria-label':
        (choice ? label + ', ' : '') +
        (item.season ? 'Preview ' : 'Open ') +
        (item.season ? 'episode ' + item.number + ', ' : '') +
        item.title,
      action: (event) => {
        select?.(item, event.currentTarget);
        play(item, event.currentTarget);
      },
    },
    focusLift(
      Group(
        { as: 'span', class: 'art' },
        Group(
          { as: 'span', class: 'face' },
          photo,
          choice && choiceOverlay(item),
          item.season && Text({ class: 'badge', cornerRadius: 7 }, duration),
          Group({ as: 'span', class: 'track', hidden: true }, Group({ as: 'i' })),
        ),
      ),
      { glassEdge: true },
    ),
    !choice && Text({ as: 'strong' }, item.title),
    !choice && Text({ class: 'num' }, number, Text({ class: 'tick' })),
  );
  if (select) card.addEventListener('focus', () => select(item, card));
  return card;
}

export function homeRow(tracks, returnToTop, openCategory) {
  // The section owns vertical focus. Each category owns its heading and scroll position.
  return Group(
    {
      as: 'section',
      class: tracks.length > 1 ? 'homeRow paired' : 'homeRow',
      'data-row': tracks[0][0],
      'aria-labelledby': tracks.map(([key]) => 'heading-' + key).join(' '),
    },
    ...tracks.flatMap(([key, name, cards], index) => {
      const id = 'heading-' + key;
      return [
        Text(
          { as: 'h2', id },
          Button(
            {
              class: 'categoryLink',
              cornerRadius: 0,
              'data-category': key,
              'aria-label': 'See all in ' + name,
              action: () => openCategory(key),
            },
            name,
            icon('forward'),
          ),
        ),
        index === 0 &&
          returnToTop &&
          Button(
            { id: 'toTop', 'aria-label': 'Back to Top', action: returnToTop },
            icon('back'),
            Text('Back to Top'),
          ),
        ScrollView({ class: 'rowTrack', 'data-track': key, 'aria-labelledby': id }, ...cards),
        returnToTop && index === tracks.length - 1 &&
          Group({ as: 'footer', class: 'notice' },
            Text({ as: 'p' }, 'This demo doesn’t play movies or TV episodes.'),
            Text({ as: 'a', href: './credits.html', target: '_blank', rel: 'noopener' },
              'Artwork from TMDB · Credits')),
      ];
    }),
  );
}
