import { Text } from '../../dist/views.js';
import { attachScrollPager } from '../../dist/scroll-pager.js';
import { appear } from '../../dist/presentation-effects.js';
import {
  artwork,
  homeRow,
  mediaCard,
  mountScreen,
  movieCredits,
  movieDetails,
  revealArtwork,
} from './screen.js';
import { items, initialState } from './catalog.js';
import { startSlideshow } from './player.js';
import {
  createCarousel,
  genreCollections,
  groupShows,
  homeCollections,
  resumeEpisode,
} from './home.js';
import { createGridNavigation, setupSearch } from './discover.js';

// WebKit can run a cached module while the layout stylesheet is still in flight.
// The first scroll stops depend on its computed insets. Artwork loads after mount.
const sheets = [...document.querySelectorAll('link[rel="stylesheet"]')];
if (document.readyState !== 'complete' && sheets.some(link => !link.sheet)) {
  await new Promise(resolve => window.addEventListener('load', resolve, { once: true }));
}
mountScreen();
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));
const tabs = $('nav');
const topButton = $('#scrollToTop');
const categoryPage = $('#categoryPage');
const categoryGrid = $('#categoryGrid');
const categoryScroll = $('#categoryScroll');
const gridNavigation = createGridNavigation(categoryScroll);
const [player, finder, scroller, stage, rows, rotation] = [
  '#player',
  '#finder',
  '#browser',
  '#stage',
  '#homeRows',
  '#rotation',
].map($);
const films = items.filter((item) => !item.season);
const series = groupShows(items);
const index = new Map([...items, ...series].map((item) => [item.id, item]));
const byId = (id) => index.get(id);
const state = initialState();
const time = (s) =>
  [Math.floor(s / 3600) || null, Math.floor(s / 60) % 60, Math.floor(s) % 60]
    .filter((n) => n !== null)
    .map((v, i) => (i ? String(v).padStart(2, '0') : v))
    .join(':');
const full = (s) =>
  s >= 3600
    ? [Math.floor(s / 3600) + 'h', Math.floor(s / 60) % 60 ? (Math.floor(s / 60) % 60) + 'm' : '']
        .join(' ')
        .trim()
    : s >= 60
      ? Math.round(s / 60) + ' min'
      : Math.floor(s) + ' sec';

let view, current, show, movie, playing, selectedCard, toastTimer, backTo, hoverTimer;
let browsing = false,
  focusOnReturn = false,
  pager;
const features = films.filter((item) => item.featured);
// Home and a show's overview have their own stop before the first row.
const genreTab = () => view === 'movies' || view === 'tv';
const firstPage = () => (genreTab() ? 0 : 1);
const pageFor = (row) => [...rows.children].indexOf(row) + firstPage();
const isShow = (item) => item?.type === 'series';
const inContinue = (card) => !!card?.closest('[data-track="continue"]');
const canPreview = () =>
  (!browsing || (genreTab() && rows.firstElementChild?.contains(selectedCard))) &&
  !playing &&
  !finder.open &&
  !categoryPage.open &&
  !$('#searchPage').open &&
  !document.hidden;
const carousel = createCarousel(
  features,
  (item, direction) => choose(item, null, direction),
  canPreview,
  (item, src) => present({ ...item, id: src, backdrop: src }, 0, true),
);
const search = setupSearch({
  items,
  series,
  select: openTitle,
  onOpen: () => {
    cancelHover();
    finishRowTurn();
    carousel.hold();
  },
  onClose: carousel.resume,
});
let revision = 0,
  displayed,
  pending;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const details = $('#movieDetails');
async function decoded(item, kind) {
  const image = artwork(item, kind);
  try {
    await image.decode();
    return image;
  } catch {
    return null;
  }
}

// A single revision guards both layers, including when the title has scrolled away.
async function present(item, direction, artworkOnly = false) {
  const version = ++revision;
  const bg = $('#backdrop');
  const newPhoto = bg.lastElementChild?.dataset.id !== item.id;
  const newTitle = !artworkOnly && item !== displayed;
  if (selectedCard && pager?.isAnimating) {
    // Skip decoding the intermediate stills during a fast scroll.
    await new Promise((resolve) => setTimeout(resolve, 80));
    if (version !== revision) return;
  }
  // Commit the title artwork and background together, even on slow connections.
  const [photo, logo] = await Promise.all([
    newPhoto && decoded(item, item.backdrop ? 'backdrop' : 'hero'),
    newTitle && item.logo && decoded(item, 'logo'),
  ]);
  if (version !== revision) return;
  if (photo) {
    const previous = [...bg.children];
    photo.dataset.id = item.id;
    photo.classList.add('visible');
    bg.append(photo);
    void appear(photo, { distance: 0 }).then(() => previous.forEach((node) => node.remove()));
  } else if (newPhoto) bg.replaceChildren();
  if (artworkOnly) return;
  if (!newTitle) return describe(item);
  displayed = item;
  const title = $('#title');
  const previousTitle = !reduceMotion.matches && title.firstElementChild;
  const distance = previousTitle ? 24 * direction : 0;
  let previousBox, opacity;
  if (previousTitle) {
    // Capture the live position even if another switch interrupts the spring.
    // The incoming synopsis and logo can change the height of the whole stack.
    previousBox = previousTitle.getBoundingClientRect();
    const style = getComputedStyle(previousTitle);
    opacity = style.opacity;
    previousTitle.style.width = previousBox.width + 'px';
    previousTitle.style.fontSize = style.fontSize;
    for (const animation of previousTitle.getAnimations()) animation.cancel();
    previousTitle.setAttribute('aria-hidden', 'true');
    previousTitle.classList.add('outgoing');
  } else title.replaceChildren();
  title.setAttribute('aria-label', item.title);
  title.classList.toggle('long', item.title.length > 19);
  const nextTitle = logo || Text(item.title);
  nextTitle.dataset.title = item.id;
  title.prepend(nextTitle);
  describe(item);
  if (previousTitle) {
    const box = previousTitle.getBoundingClientRect();
    const x = previousBox.left - box.left;
    const y = previousBox.top - box.top;
    const exit = previousTitle.animate(
      [
        { opacity, translate: `${x}px ${y}px` },
        { opacity: 0, translate: `${x}px ${y - distance}px` },
      ],
      { duration: 205, easing: 'ease-out', fill: 'both' },
    );
    exit.onfinish = exit.oncancel = () => previousTitle.remove();
  }
  void appear(nextTitle, { distance });
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 1800);
}
function watched(i, isDone) {
  state.done[i.id] = isDone;
  if (isDone) state.lastPlayed[i.id] = Date.now();
  else delete state.lastPlayed[i.id];
  delete state.progress[i.id];
  if (view === 'home') refreshContinue();
  else paint();
}
function paint() {
  const i = displayed || current,
    progress = state.progress[i.id],
    done = !!state.done[i.id];
  const collection = isShow(i);
  const resume = collection && resumeEpisode(i, state);
  const overview = i === show;
  $('#play span').textContent = collection
    ? resume
      ? 'Continue Watching'
      : overview
        ? 'Preview Episode'
        : 'View Show'
    : progress
      ? 'Resume ' + time(progress)
      : done
        ? 'Preview Again'
        : 'Preview';
  $('#play').classList.toggle('openShow', collection && !resume && !overview);
  $('#viewShow').hidden = !resume || overview;
  $('#restart').hidden = collection || !progress;
  $('#watched').hidden = collection;
  $('#watched').setAttribute('aria-pressed', done);
  $('#watched').setAttribute(
    'aria-label',
    ($('#watched').title = done ? 'Mark unwatched' : 'Mark watched'),
  );
  paintCards();
}
function paintCards() {
  for (const card of $$('.card')) {
    const m = byId(card.dataset.id);
    const video = isShow(m) ? resumeEpisode(m, state) : m;
    const pos = video && state.progress[video.id];
    if (isShow(m)) {
      const action = video && inContinue(card) ? 'Continue watching ' : 'View show ';
      card.setAttribute('aria-label', action + m.title);
    }
    // The grid uses native focus and hover. Only shelves have a persistent selection.
    if (!categoryGrid.contains(card)) card.setAttribute('aria-current', card === selectedCard);
    card.querySelector('.tick').textContent = state.done[m.id] ? '  ✓ Watched' : '';
    card.querySelector('.track').hidden = !pos;
    if (pos) card.querySelector('.track i').style.width = (100 * pos) / video.duration + '%';
  }
}
function choose(item, card = null, direction) {
  if (!item) return;
  const changed = current !== item || selectedCard !== card || !!peekCard;
  clearPeek();
  if (!direction) {
    const earlier =
      selectedCard?.isConnected &&
      (!card || card.compareDocumentPosition(selectedCard) & Node.DOCUMENT_POSITION_FOLLOWING);
    direction = earlier ? -1 : 1;
  }
  current = item;
  selectedCard = card;
  paintCards();
  if (changed || !card) {
    const artworkOnly = card && !rows.firstElementChild.contains(card);
    pending = present(item, direction, artworkOnly);
    if (card && !artworkOnly && genreTab()) carousel.open(item, { ready: pending });
  }
  return pending;
}

function describe(item) {
  $('#context').hidden = !item.season;
  $('#context').textContent = item.seriesTitle || '';
  $('#details').hidden = !item.details || isShow(item);
  const info = movie
    ? [['Movie', ...(item.details?.genres || []).slice(0, 2)].join(' · ')]
    : isShow(item)
      ? [
          item.seasons.length + (item.seasons.length === 1 ? ' season' : ' seasons'),
          item.episodes.length + (item.episodes.length === 1 ? ' episode' : ' episodes'),
        ]
      : item.season
        ? ['S' + item.season + ', E' + item.number, full(item.duration)]
        : [item.year, item.details?.genres[0], full(item.duration)];
  $('#meta').replaceChildren(...info.filter(Boolean).map((value) => Text(value)));
  if (item.details?.rating)
    $('#meta').append(Text({ class: 'rating', cornerRadius: 5 }, item.details.rating));
  // Let the previous synopsis collapse as the rows come into view.
  if (!selectedCard) {
    const description = item.synopsis || item.details?.synopsis || '';
    $('#summary').hidden = !description;
    $('#summary').textContent = movie
      ? description
      : description.match(/^.{42,140}?[.!?](?=\s|$)/)?.[0] || description;
  }
  if (movie) {
    $('#movieFacts').textContent = [item.year, full(item.duration)].filter(Boolean).join(' · ');
    $('#movieCredits').replaceChildren(...movieCredits(item.details));
  }
  paint();
}

function selectCard(item, card) {
  choose(item, card);
  const page = pageFor(card.closest('.homeRow'));
  if (page !== pager?.page) pager?.goTo(page);
}
function openTitle(item, returnSearch) {
  navigate(isShow(item) ? 'series' : 'movie', item, true, returnSearch);
  $('#play').focus({ preventScroll: true });
}
function activate(item, card) {
  finishRowTurn();
  // Tapping a button in WebKit doesn't always move focus to it.
  if (card && categoryGrid.contains(card)) card.focus({ preventScroll: true });
  if (card && !item.season && !isShow(item)) return openTitle(item);
  if (!isShow(item)) return start(item);
  // Browsing opens the show. Only the explicit playback action and the
  // Continue Watching shelf start an episode directly.
  const episode = resumeEpisode(item, state);
  if (item === show) start(episode || show.episodes[0]);
  else if (episode && (!card || inContinue(card))) start(episode);
  else openTitle(item);
}
function finishRowTurn() {
  if (pager?.isAnimating) pager.goTo(pager.page, false);
}
function layoutFor(key) {
  if (key === 'weekly' || key === 'recent') return key;
  return show || key === 'continue' || key === 'short' ? 'landscape' : 'poster';
}
function makeRow([key, name, items, companion], back) {
  const lines = [[key, name, items]];
  if (companion) lines.push(companion);
  const tracks = lines.map(([id, heading, list]) => {
    const layout = layoutFor(id);
    // Only cap the shelf. The full page includes every addition in date order.
    const shelf = id === 'recent' ? list.slice(0, 16) : list;
    const cards = shelf.map((item) =>
      mediaCard(item, time(item.duration || 0), selectCard, activate, layout),
    );
    return [id, heading, cards];
  });
  return homeRow(tracks, back, openCategory);
}
function collections() {
  return show
    ? show.seasons.map((season) => [
        'season-' + season,
        'Season ' + season,
        show.episodes.filter((item) => item.season === season),
      ])
    : view === 'home'
      ? homeCollections(items, series, state)
      : genreCollections(view === 'tv' ? series : films);
}
function renderRows() {
  const groups = collections();
  rows.replaceChildren(
    ...groups.map((group, i) => makeRow(group, i === groups.length - 1 ? returnToTop : null)),
  );
}

function saveLocation(returnSearch, heading) {
  // One title can appear in multiple shelves and in multiple grids.
  const row = selectedCard?.closest('.homeRow')?.dataset.row;
  const grid = categoryPage.open
    ? { id: categoryGrid.querySelector(':focus')?.dataset.id, top: gridNavigation.scrollTop }
    : undefined;
  history.replaceState(
    { ...history.state, view, row, id: selectedCard?.dataset.id, heading, grid, returnSearch },
    '',
  );
}
function openCategory(key, saved) {
  const group = collections()
    .flatMap((line) => (line[3] ? [line, line[3]] : [line]))
    .find(([id]) => id === key);
  if (!group) return;
  cancelHover();
  clearPeek();
  finishRowTurn();
  carousel.hold();
  if (!saved) {
    saveLocation(undefined, key);
    const url = new URL(location.href);
    url.searchParams.set('category', key);
    history.pushState({ view, category: key }, '', url);
  }
  const [, name, list] = group;
  const layout = layoutFor(key);
  $('#categoryTitle').textContent = name;
  categoryGrid.dataset.track = key;
  categoryGrid.dataset.layout = layout;
  const cards = list.map((item) =>
    mediaCard(item, time(item.duration || 0), null, activate, layout),
  );
  categoryGrid.replaceChildren(...cards);
  paintCards();
  categoryPage.showModal();
  const target = cards.find((card) => card.dataset.id === saved?.id) || cards[0];
  target.focus({ preventScroll: true });
  categoryScroll.scrollTop = saved?.top || 0;
  void appear(categoryPage, { distance: 0 });
}
function closeCategory() {
  gridNavigation.cancel();
  categoryPage.close();
  categoryGrid.replaceChildren();
}
function categoryBack() {
  if (history.state?.category) return history.back();
  // A direct link has no shelf entry in browser history.
  const url = new URL(location.href);
  url.searchParams.delete('category');
  history.replaceState({ view }, '', url);
  closeCategory();
  const heading = $('#heading-' + categoryGrid.dataset.track + ' button');
  focus(heading);
  carousel.resume();
}
$('#categoryBack').onclick = categoryBack;
categoryPage.addEventListener('cancel', (event) => {
  event.preventDefault();
  categoryBack();
});
function returnToTop() {
  if (pager) {
    focusOnReturn = true;
    pager.goTo(0);
  } else {
    scroller.scrollTo({ top: 0, behavior: reduceMotion.matches ? 'instant' : 'smooth' });
    $('#play').focus({ preventScroll: true });
  }
}
function returnToFeatures() {
  browsing = false;
  rotation.inert = false;
  if (show || features.length) carousel.open(show, { episodes: !!show });
  else choose(films[0] || series[0]);
}

function navigate(destination, initial = null, push = true, returnSearch) {
  const from = returnSearch
    ? 'Search'
    : categoryPage.open
      ? $('#categoryTitle').textContent
      : {
          home: 'Home',
          tv: 'TV Shows',
          movies: 'Movies',
          movie: movie?.title,
          series: show?.title,
        }[view];
  if (push) saveLocation(returnSearch);
  if (categoryPage.open) closeCategory();
  pager?.dispose();
  pager = null;
  carousel.stop();
  cancelHover();
  show = destination === 'series' ? (isShow(initial) ? initial : byId(initial?.seriesId)) : null;
  if (destination === 'series' && !show) destination = 'tv';
  movie = destination === 'movie' && films.includes(initial) ? initial : null;
  if (destination === 'movie' && !movie) destination = 'movies';
  view = destination;
  const home = view === 'home';
  browsing = false;
  focusOnReturn = false;
  $('#scene').dataset.viewing = view;
  $('#scene').toggleAttribute('data-paged', !movie);
  $('#home').setAttribute('aria-pressed', home);
  $('#shows').setAttribute('aria-pressed', !!show || view === 'tv');
  $('#movies').setAttribute('aria-pressed', !!movie || view === 'movies');
  $('#movieFacts').hidden = $('#movieCredits').hidden = !movie;
  rows.hidden = !!movie;
  $('#allShows').hidden = !show && !movie;
  rotation.hidden = true;
  rotation.inert = false;
  stage.inert = false;
  rows.replaceChildren();
  scroller.scrollTop = 0;
  scroller.style.removeProperty('--movie-fold');
  if (movie) {
    carousel.open(movie);
  } else {
    renderRows();
    if (genreTab()) {
      browsing = true;
      chooseVisible(rows.firstElementChild);
    } else returnToFeatures();
  }
  const url = new URL(location.href);
  url.searchParams.delete('category');
  url.searchParams.set('view', view);
  if (show) url.searchParams.set('series', show.id);
  else url.searchParams.delete('series');
  if (movie) url.searchParams.set('movie', movie.id);
  else url.searchParams.delete('movie');
  if (push && (url.href !== location.href || returnSearch))
    history.pushState({ view, from }, '', url);
  if (show || movie) {
    const label = 'Back to ' + (history.state?.from || (movie ? 'Movies' : 'TV Shows'));
    $('#allShows').setAttribute('aria-label', ($('#allShows').title = label));
  }
  measureRows();
  if (!movie) {
    // Give the next shelf's visible images a head start during the tab glide.
    void revealArtwork(rows);
    void appear(rows, { distance: 0 });
  }
}
function restore(event) {
  const params = new URL(location.href).searchParams;
  const requested = params.get('view');
  const saved = event?.state;
  if (player.open) player.close();
  if ($('#searchPage').open) search.close();
  if (
    categoryPage.open &&
    saved?.heading === categoryGrid.dataset.track &&
    !params.has('category')
  ) {
    closeCategory();
    $('#heading-' + saved.heading + ' button')?.focus({ preventScroll: true });
    carousel.resume();
    return;
  }
  navigate(
    ['series', 'tv', 'movies', 'movie'].includes(requested) ? requested : 'home',
    requested === 'series' || requested === 'movie' ? byId(params.get(requested)) : null,
    false,
  );
  if (pager && saved?.row) {
    const line = [...rows.children].find((el) => el.dataset.row === saved.row);
    const matches = $$('.homeRow .card').filter((card) => card.dataset.id === saved.id);
    focus(matches.find((card) => line?.contains(card)) || matches[0]);
    pager.goTo(pager.page, false);
  }
  if (params.has('category')) openCategory(params.get('category'), saved?.grid || {});
  else if (saved?.heading)
    $('#heading-' + saved.heading + ' button')?.focus({ preventScroll: true });
  if (saved?.returnSearch) {
    search.open(saved.returnSearch);
    history.replaceState({ ...saved, returnSearch: undefined }, '');
  }
}
function goBack() {
  if (history.state?.from) return history.back();
  // Bookmarked titles may have no previous page in this viewer.
  const id = (movie || show).id;
  navigate(movie ? 'movies' : 'tv');
  focus($$('.homeRow .card').find((card) => card.dataset.id === id));
}
window.addEventListener('popstate', restore);
$('#home').onclick = () => navigate('home');
$('#shows').onclick = () => navigate('tv');
$('#allShows').onclick = goBack;
topButton.onclick = returnToTop;
$('#browseEpisodes').onclick = () => focus(rows.querySelector('.card'));
$('#movies').onclick = () => navigate('movies');
$('#play').onclick = () => activate(movie || displayed || current);
$('#viewShow').onclick = () => openTitle(displayed || current);
$('#search').onclick = search.open;
$('#details').onclick = () => {
  finishRowTurn();
  if (!movie) return openTitle(displayed || current);
  carousel.hold();
  details.replaceChildren(...movieDetails(movie));
  finder.showModal();
  details.scrollTop = 0;
  $('#finder .close').focus();
  void appear($('.panel'), { distance: 9 });
};
$('#finder .close').onclick = () => finder.close();
finder.onclick = (e) => {
  if (e.target === finder) finder.close();
};
finder.onclose = carousel.resume;
$('#watched').onclick = () => {
  const item = movie || displayed || current;
  watched(item, !state.done[item.id]);
  toast(state.done[item.id] ? 'Marked as watched' : 'Marked as unwatched');
};
$('#restart').onclick = () => start(movie || displayed || current, true);
$('#expand').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    toast('Fullscreen unavailable in this window');
  }
};
document.onfullscreenchange = () =>
  $('#expand').setAttribute(
    'aria-label',
    ($('#expand').title = document.fullscreenElement ? 'Exit full screen' : 'Enter full screen'),
  );
if (!document.fullscreenEnabled) $('#expand').hidden = true;
function start(item, restart = false) {
  carousel.stop();
  cancelHover();
  backTo = document.activeElement;
  player.showModal();
  playing = startSlideshow(item, restart ? 0 : state.progress[item.id] || 0, (position, ended) => {
    if (position < 1 && !restart) return;
    state.lastPlayed[item.id] = Date.now();
    state.done[item.id] = ended;
    if (ended) delete state.progress[item.id];
    else state.progress[item.id] = Math.floor(position);
  });
}
player.onclose = () => {
  playing?.();
  playing = null;
  paint();
  if (view === 'home') refreshContinue();
  carousel.schedule();
  // The dialog's close event arrives after native focus restoration. A
  // newer selection (including a move to another season) takes precedence.
  if (document.activeElement === document.body && backTo?.isConnected && !backTo.hidden)
    backTo.focus({ preventScroll: true });
};

function refreshContinue() {
  const old = rows.querySelector('[data-row=continue]');
  const groups = homeCollections(items, series, state);
  const index = groups.findIndex(([key]) => key === 'continue');
  const group = groups[index];

  const next = group && makeRow(group);
  if (old?.contains(selectedCard)) {
    selectedCard =
      next && [...next.querySelectorAll('.card')].find((c) => c.dataset.id === current.id);
    backTo = selectedCard || $('#play');
  }
  old?.remove();
  if (next) rows.insertBefore(next, rows.children.item(index));
  if (browsing && !selectedCard) chooseVisible(rows.firstElementChild);
  measureRows();
  paint();
}

function chooseVisible(row, track = row?.querySelector('.rowTrack')) {
  if (!track) return;
  // Tracks retain their horizontal position as the user changes rows.
  // Keep an explicit selection while it is visible, then follow the artwork.
  const clipped = (node) => {
    const rect = node.getBoundingClientRect();
    return Math.max(0, -rect.left, rect.right - innerWidth);
  };
  if (track.contains(selectedCard) && clipped(selectedCard) < 1) return;
  let card,
    least = Infinity;
  for (const candidate of track.children) {
    const loss = clipped(candidate);
    if (loss < least) {
      card = candidate;
      least = loss;
    }
    if (least < 1) break;
  }
  if (!card) return;
  choose(byId(card.dataset.id), card);
  if (rows.contains(document.activeElement) && !document.activeElement.matches('.categoryLink'))
    card.focus({ preventScroll: true });
}

let trackTimer;
rows.addEventListener(
  'scroll',
  ({ target }) => {
    if (!target.classList.contains('rowTrack') || !target.contains(selectedCard)) return;
    clearTimeout(trackTimer);
    trackTimer = setTimeout(() => {
      if (
        browsing &&
        target.contains(selectedCard) &&
        !playing &&
        !finder.open &&
        !categoryPage.open &&
        !$('#searchPage').open
      )
        chooseVisible(target.closest('.homeRow'), target);
    }, 120);
  },
  { capture: true, passive: true },
);

// Use the same bottom inset as the shelves so resizing never leaves the
// compact tab bar inert. Only switch controls when crossing the top edge.
let bottomTabs;
function updateHeader() {
  const away = !bottomTabs && scroller.scrollTop > 0;
  if (tabs.inert === away) return;
  const moveFocus = (away ? tabs : topButton).contains(document.activeElement);
  tabs.inert = away;
  topButton.inert = !away;
  if (moveFocus) {
    const target = away ? topButton : tabs.querySelector('[aria-pressed=true]');
    target.focus({ preventScroll: true });
  }
}

function measureRows() {
  const inset = parseFloat(getComputedStyle(scroller).scrollPaddingBottom);
  bottomTabs = inset > 0;
  updateHeader();
  if (movie) return;
  pager?.dispose();
  const lines = [...rows.children];
  const scene = $('#scene');
  const height = scroller.clientHeight - inset;
  const clearance = show ? $('#allShows').getBoundingClientRect().bottom + 8 : 0;
  const half = (height - clearance) / 2;
  rows.style.setProperty('--shelf-height', half + 'px');
  // Measure the first shelf, including its captions, before placing the preview.
  const track = lines[0]?.querySelector('.rowTrack:last-child');
  const firstHeight = track
    ? track.offsetTop + track.offsetHeight - parseFloat(getComputedStyle(track).paddingBottom)
    : 0;
  // On launch expose part of the artwork, independent of caption length.
  // Measure the fixed button edge. The artwork can be lifted or tilted during resize.
  const first = lines[0]?.querySelector('.card');
  const art = first?.querySelector('.art');
  const artTop = first
    ? first.getBoundingClientRect().top - lines[0].getBoundingClientRect().top
    : 0;
  scene.style.setProperty('--first-art-top', artTop + 'px');
  scene.style.setProperty('--first-art-height', (art?.offsetHeight || 0) + 'px');
  scene.style.setProperty('--row-height', firstHeight + 'px');
  const start = firstPage();
  const intro = stage.offsetHeight;
  const collapse = start ? Math.max(1, -parseFloat(getComputedStyle(stage).top)) : 0;
  const top = Math.round(clearance + Math.min(height * 0.06, 64));
  const offsets = start ? [0, collapse] : [0];
  // Center the whole shelf between the back control and the bottom tabs.
  // Measure actual heights too, since captions can wrap in short windows.
  const center = clearance + half;
  for (const row of lines.slice(1)) {
    offsets.push(Math.round(intro + row.offsetTop + row.offsetHeight / 2 - center));
  }
  const last = lines.at(-1);
  const end = intro + (last?.offsetTop || 0) + (last?.offsetHeight || 0);
  rows.style.paddingBottom = Math.max(0, offsets.at(-1) + scroller.clientHeight - end) + 'px';
  const initialPage = Math.max(0, pageFor(selectedCard?.closest('.homeRow')));
  function destination(page) {
    cancelHover();
    if (page) focusOnReturn = false;
    else if (start && rows.contains(document.activeElement)) focusOnReturn = true;
    const row = lines[page - start];
    if (!row) return;
    if (!browsing) {
      browsing = true;
      rotation.inert = true;
      if (!selectedCard) chooseVisible(row);
      carousel.stop();
    }
    if (page > start && genreTab()) carousel.stop();
    if (stage.contains(document.activeElement) && page > start)
      row.querySelector('.card')?.focus({ preventScroll: true });
  }
  function draw(position, y) {
    const fold = start ? Math.min(1, position) : 1;
    const line = intro - y;
    const depart = Math.min(1, Math.max(0, (y - collapse) / Math.max(1, intro - collapse - top)));
    scene.style.setProperty('--line', line + 'px');
    scene.style.setProperty('--travel', fold);
    scene.style.setProperty('--ease-fold', fold);
    scene.style.setProperty('--depart', depart);
    stage.inert = depart >= 0.99;
    if (genreTab()) rotation.inert = stage.inert;
    if (start && browsing && fold < 0.5 && !pager?.page) returnToFeatures();
    if (focusOnReturn && !position) {
      focusOnReturn = false;
      $('#play').focus({ preventScroll: true });
    }
    rows.style.setProperty('--covered', clearance - line + 'px');
    // The exposed strip below the carousel is a scroll cue until its row arrives.
    rows.toggleAttribute('data-teaser', view === 'home' && fold < 1);
    const active = Math.max(0, Math.round(position) - start);
    const currentRow = lines[active];
    if (
      browsing &&
      pager?.page === active + start &&
      currentRow &&
      !currentRow.contains(selectedCard)
    )
      chooseVisible(currentRow);
    // Let the gesture bring each row into focus continuously, including
    // when a flick reverses halfway between two stops.
    const index = Math.max(0, position - start);
    const remaining = lines.length - 1 - index;
    scene.style.setProperty('--credits', Math.max(0, Math.min(1, 1 - remaining)));
    lines.forEach((row, i) => {
      const distance = Math.min(1, Math.abs(i - index));
      const softness = distance * distance * (3 - 2 * distance);
      const blur = softness * (i < index ? 3.5 : 0.4 + fold);
      row.style.filter = blur > 0.005 ? 'blur(' + blur.toFixed(2) + 'px)' : 'none';
      row.toggleAttribute('data-active', active === i);
    });
  }
  pager = attachScrollPager(scroller, {
    offsets,
    wheelArea: scene,
    initialPage,
    onChange: destination,
    onUpdate: draw,
  });
  pager.goTo(initialPage, false);
}
window.addEventListener('resize', measureRows);
// Inter can change caption wrapping after the first layout.
document.fonts.addEventListener('loadingdone', measureRows);

// Short movie pages can still scroll when their credits wrap.
scroller.addEventListener(
  'scroll',
  () => {
    updateHeader();
    if (movie) {
      scroller.style.setProperty('--movie-fold', Math.min(1, scroller.scrollTop / 160));
    }
  },
  { passive: true },
);

// Hovering a neighboring shelf must not move the scroll snap point or keyboard focus.
let peekCard, restoreTimer, pointerX, pointerY;
function cancelHover() {
  clearTimeout(hoverTimer);
  hoverTimer = undefined;
}
function clearPeek() {
  clearTimeout(restoreTimer);
  peekCard?.closest('.homeRow')?.removeAttribute('data-peek');
  peekCard = null;
}
// WebKit sends a pointermove at the same coordinates when the page scrolls.
scroller.addEventListener('pointermove', (event) => {
  if (event.pointerType !== 'mouse' || !browsing) return;
  if (event.clientX === pointerX && event.clientY === pointerY) return;
  pointerX = event.clientX;
  pointerY = event.clientY;
  const card = event.target.closest('.card');
  if (!card || card === selectedCard || hoverTimer) return;
  if (card === peekCard) return clearTimeout(restoreTimer);
  hoverTimer = setTimeout(function hover() {
    hoverTimer = undefined;
    if (
      !browsing ||
      !card.matches(':hover') ||
      !card.isConnected ||
      playing ||
      finder.open ||
      categoryPage.open ||
      $('#searchPage').open
    )
      return;
    if (pager?.isAnimating) {
      hoverTimer = setTimeout(hover, 50);
      return;
    }
    if (!card.closest('[data-active]')) {
      // A neighboring card can change the backdrop only after the hero has left.
      if (!stage.inert) return;
      clearPeek();
      peekCard = card;
      card.closest('.homeRow').setAttribute('data-peek', '');
      pending = present(byId(card.dataset.id), 1, true);
    } else if (document.activeElement.matches('.card') && document.activeElement !== card)
      card.focus({ preventScroll: true });
    else selectCard(byId(card.dataset.id), card);
  }, 155);
});
scroller.addEventListener('pointerout', (event) => {
  const card = event.target.closest('.card');
  if (!card || card.contains(event.relatedTarget)) return;
  cancelHover();
  if (card !== peekCard) return;
  // Bridge the gap between posters without flashing the selected artwork.
  restoreTimer = setTimeout(() => {
    clearPeek();
    pending = present(current, -1, stage.inert);
  }, 230);
});

function focus(el) {
  if (!el) return;
  el.focus({ preventScroll: true });
  if (el === topButton) return;
  const row = el.closest('.homeRow');
  if (row) {
    const index = pageFor(row);
    if (index !== pager.page) pager.goTo(index);
    if (el.matches('.categoryLink, .notice a')) return;
    const rect = el.getBoundingClientRect();
    const margin = parseFloat(getComputedStyle(row).paddingLeft) || 20;
    if (rect.right > innerWidth - margin)
      el.parentElement.scrollLeft += rect.right - innerWidth + margin;
    if (rect.left < margin) el.parentElement.scrollLeft += rect.left - margin;
  } else if (el.closest('header,.actions,#rotation')) {
    if (movie) scroller.scrollTop = 0;
    else if (el.closest('header,#rotation')) pager.goTo(0);
  } else el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function moveRows(key, active) {
  if (selectedCard && (active === document.body || active === scroller)) active = selectedCard;
  const dx = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0;
  const row = active.closest('.homeRow');
  const menu = active.closest('header');
  const actions = $$('.actions button').filter(visible);
  if (active.closest('.notice')) {
    if (key === 'ArrowUp') focus(selectedCard);
    if (key === 'ArrowDown') focus(bottomTabs ? $('#toTop') : topButton);
    return true;
  }
  if (active.id === 'toTop' || active === topButton) {
    if (key === 'ArrowUp' || key === 'ArrowLeft' || (active === topButton && key === 'ArrowDown'))
      focus(selectedCard || actions[0]);
    return true;
  }
  if (active.matches('.categoryLink')) {
    const track = document.querySelector(
      '.rowTrack[aria-labelledby="' + active.parentElement.id + '"]',
    );
    if (key === 'ArrowDown' || key === 'ArrowRight') {
      focus(track.contains(selectedCard) ? selectedCard : track.firstElementChild);
    } else if (key === 'ArrowUp') {
      const tracks = $$('.rowTrack');
      const previous = tracks[tracks.indexOf(track) - 1];
      if (previous) focus(previous.firstElementChild);
      else {
        pager.goTo(0);
        focus(actions[0]);
      }
    }
    return true;
  }
  if (dx) {
    if (menu || active.closest('.actions')) return false;
    if (row) {
      const heading = active.parentElement.getAttribute('aria-labelledby');
      focus(
        dx < 0
          ? active.previousElementSibling || $('#' + heading + ' button')
          : active.nextElementSibling,
      );
    } else if (!browsing && !show) carousel.step(dx);
    return true;
  }
  if (row) {
    const track = active.closest('.rowTrack');
    const down = key === 'ArrowDown';
    const tracks = [...rows.querySelectorAll('.rowTrack')];
    const next = tracks[tracks.indexOf(track) + (down ? 1 : -1)];
    if (next) {
      const column = [...track.children].indexOf(active);
      focus(next.children[column] || next.lastElementChild);
    } else if (down) focus($('.notice a'));
    else {
      pager.goTo(0);
      focus(actions[0]);
    }
    return true;
  }
  if (key === 'ArrowDown') {
    if (menu) focus(actions[0]);
    else focus(selectedCard || rows.querySelector('.card'));
  } else if (key === 'ArrowUp') {
    if (pager.page) {
      pager.goTo(0);
      focus(actions[0]);
    } else if (active.closest('.actions')) focus(tabs.querySelector('[aria-pressed=true]'));
    else focus(actions[0]);
  }
  return true;
}
const visible = (b) => !b.closest('[inert]') && b.getClientRects().length > 0;
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || $('#searchPage').open) return;
  const k = e.key,
    active = document.activeElement;
  if (player.open) {
    if (k === 'Backspace' || k === 'BrowserBack') {
      e.preventDefault();
      player.close();
    }
    return;
  }
  if (finder.open) {
    if (k === 'ArrowUp' || k === 'ArrowDown') {
      e.preventDefault();
      details.scrollBy(0, k === 'ArrowUp' ? -88 : 88);
    }
    if (k === 'Backspace' || k === 'BrowserBack') {
      e.preventDefault();
      finder.close();
    }
    return;
  }
  if (k === '/') {
    e.preventDefault();
    search.open();
    return;
  }
  if (categoryPage.open) {
    if (['Escape', 'Backspace', 'BrowserBack'].includes(k)) {
      e.preventDefault();
      categoryBack();
    } else gridNavigation.handleKey(e, [...categoryGrid.children], $('#categoryBack'));
    return;
  }
  if (['Escape', 'Backspace', 'BrowserBack'].includes(k)) {
    e.preventDefault();
    if (show || movie) {
      goBack();
    } else if (pager?.page) {
      returnToTop();
    } else focus($('#play'));
    return;
  }
  if (k === 'Home' && movie && scroller.scrollTop > 0) {
    e.preventDefault();
    returnToTop();
    return;
  }
  if (pager && ['PageUp', 'PageDown', 'Home', 'End'].includes(k)) {
    e.preventDefault();
    const target =
      k === 'Home'
        ? 0
        : k === 'End'
          ? rows.childElementCount - 1 + firstPage()
          : pager.page + (k === 'PageDown' ? 1 : -1);
    pager.goTo(target);
    return;
  }
  if (!k.startsWith('Arrow')) return;
  e.preventDefault();
  if (pager && moveRows(k, active)) return;
  const topControls = movie ? 'header button, #pauseFeature' : 'header button';
  const groups = [topControls, '.actions button']
    .map((s) => $$(s).filter(visible))
    .filter((r) => r.length);
  const ri = groups.findIndex((group) => group.includes(active));
  if (ri < 0) {
    focus(selectedCard || $('#play'));
    return;
  }
  const row = groups[ri],
    idx = row.indexOf(active),
    dx = k === 'ArrowLeft' ? -1 : k === 'ArrowRight' ? 1 : 0;
  if (dx) {
    focus(row[idx + dx]);
    return;
  }
  const dest = groups[ri + (k === 'ArrowUp' ? -1 : 1)];
  if (!dest) return;
  focus(
    dest.find((b) => b.getAttribute('aria-pressed') === 'true') ||
      dest[Math.min(idx, dest.length - 1)],
  );
});
restore();
