import {
  Button,
  FullScreenCover,
  focusLift,
  Grid,
  Group,
  HStack,
  Image,
  ScrollView,
  Text,
  TextField,
} from '../../dist/views.js';
import { interactiveTransition } from '../../dist/interactive.js';
import { Spring } from '../../dist/spring.js';

function icon(name) {
  const svg = document
    .querySelector('#icons')
    .content.querySelector('[data-icon="' + name + '"]')
    .cloneNode(true);
  svg.setAttribute('aria-hidden', 'true');
  return svg;
}

export function searchScreen() {
  return FullScreenCover(
    { id: 'searchPage', 'aria-label': 'Search library' },
    HStack(
      { class: 'searchBar', role: 'search' },
      HStack(
        { class: 'searchField', cornerRadius: 40 },
        icon('search'),
        TextField({
          type: 'search',
          placeholder: 'Search',
          autocomplete: 'off',
          autofocus: true,
          spellcheck: 'false',
          'aria-label': 'Search movies, TV shows, people and genres',
          'aria-controls': 'searchResults',
        }),
        Button(
          { class: 'clearSearch circle', hidden: true, 'aria-label': 'Clear search' },
          icon('close'),
        ),
      ),
      Button({ class: 'cancelSearch', 'aria-label': 'Close search', cornerRadius: 24 }, 'Cancel'),
    ),
    Text({ class: 'searchStatus', role: 'status' }),
    ScrollView({ id: 'searchResults' }),
  );
}

const normalize = (text) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

function result(item, activate) {
  const show = item.type === 'series';
  const subtitle = show
    ? item.seasons.length + (item.seasons.length === 1 ? ' season' : ' seasons')
    : [item.year, item.details?.genres?.[0]].filter(Boolean).join(' · ');
  const terms = [item.title, subtitle, item.details?.genres, item.details?.cast, item.details?.director];
  // Episode titles and codes are search aliases for a single series card.
  const episodes = (item.episodes || []).map(({ title, season, number }) => {
    const code = 's' + String(season).padStart(2, '0') + 'e' + String(number).padStart(2, '0');
    return normalize(`${title} ${code} s${season}e${number} season ${season} episode ${number}`);
  });
  const view = Button(
    {
      class: 'result',
      'data-id': item.id,
      cornerRadius: 0,
      pressedScale: 0.98,
      action: () => activate(item),
    },
    focusLift(
      Group(
        { as: 'span', class: 'art', 'aria-hidden': true },
        Group(
          { as: 'span', class: 'face' },
          Image({
            loading: 'lazy',
            src: item.landscape || (show && item.hero) || item.thumb,
            alt: '',
            decoding: 'async',
          }),
        ),
      ),
      { glassEdge: true },
    ),
    Text({ as: 'strong' }, item.title),
    Text({ as: 'small' }, subtitle),
  );
  return { view, keywords: normalize(terms.flat().join(' ')), episodes };
}

// Use the rendered grid so wrapping and partial rows work at every width.
function gridNeighbor(matches, active, key, before, pageHeight) {
  if (key === 'Home') return matches[0];
  if (key === 'End') return matches.at(-1);
  const down = key === 'ArrowDown' || key === 'PageDown';
  const index = matches.indexOf(active);
  if (index < 0) return down ? matches[0] : before;
  if (key === 'ArrowLeft') return matches[index - 1] || before;
  if (key === 'ArrowRight') return matches[index + 1];
  const direction = down ? 1 : -1;
  const rect = active.getBoundingClientRect();
  const center = rect.left + rect.width / 2;
  const stride = key.startsWith('Page') ? pageHeight : 0;
  let best,
    rowDistance = Infinity,
    distance = Infinity;
  for (let i = index + direction; matches[i]; i += direction) {
    const target = matches[i].getBoundingClientRect();
    if (Math.abs(target.top - rect.top) < 1) continue;
    const dy = Math.abs(Math.abs(target.top - rect.top) - stride);
    if (dy > rowDistance + 1) break;
    if (dy < rowDistance - 1) {
      rowDistance = dy;
      distance = Infinity;
    }
    const delta = Math.abs(target.left + target.width / 2 - center);
    if (delta < distance) {
      best = matches[i];
      distance = delta;
    }
  }
  return best || (direction < 0 ? before : null);
}

// Move focus immediately and retarget a single spring on held or reversed keys.
// Keep the real ScrollView offset so touch, wheel and Tab can take over.
export function createGridNavigation(scroller) {
  let destination = scroller.scrollTop,
    pending = 0;
  const motion = interactiveTransition((top) => scroller.scrollTo({ top, behavior: 'instant' }), {
    initialValue: destination,
    spring: Spring.smooth({ duration: 0.21 }),
  });
  function cancel() {
    cancelAnimationFrame(pending);
    pending = 0;
    motion.stop();
  }
  function settle() {
    pending = 0;
    void motion.animate(destination);
  }
  scroller.addEventListener(
    'wheel',
    (event) => {
      if (!motion.isAnimating || !event.deltaY || event.defaultPrevented || event.ctrlKey) return;
      cancel();
      // WebKit can drop the first wheel delta when it interrupts a scroll write.
      if (!event.cancelable) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? scroller.clientHeight : 1;
      scroller.scrollBy({ top: event.deltaY * unit, behavior: 'instant' });
    },
    { passive: false },
  );
  scroller.addEventListener('pointerdown', cancel);
  scroller.addEventListener('keydown', ({ key }) => {
    if (key === 'Tab' || key === 'Backspace') cancel();
  });

  function nearestOffset(card) {
    const view = scroller.getBoundingClientRect();
    const rect = card.getBoundingClientRect();
    const margin = getComputedStyle(card);
    const padding = getComputedStyle(scroller);
    const start = view.top + (parseFloat(padding.scrollPaddingTop) || 0);
    const end = view.bottom - (parseFloat(padding.scrollPaddingBottom) || 0);
    const top = rect.top - parseFloat(margin.scrollMarginTop) - start;
    const bottom = rect.bottom + parseFloat(margin.scrollMarginBottom) - end;
    const nearest = scroller.scrollTop + Math.min(top, Math.max(0, bottom));
    return Math.max(0, Math.min(scroller.scrollHeight - scroller.clientHeight, nearest));
  }

  function scrollTo(target) {
    const y = scroller.scrollTop;
    if (motion.isAnimating && Math.abs(target - destination) < 0.5) return;
    if (Math.abs(target - y) < 0.5) return cancel();
    destination = target;
    // Let the current frame advance even when keys repeat faster than paint.
    if (motion.isAnimating) pending ||= requestAnimationFrame(settle);
    else {
      motion.set(y);
      settle();
    }
  }

  return {
    handleKey(event, items, before) {
      const { key, target } = event;
      if (!key.startsWith('Arrow') && !['Home', 'End', 'PageUp', 'PageDown'].includes(key)) return;
      if (target.matches('input') && key !== 'ArrowDown' && key !== 'PageDown') return;
      event.preventDefault();
      const next = gridNeighbor(items, target, key, before, scroller.clientHeight);
      if (!next) return;
      if (next === before || key === 'Home') scrollTo(0);
      else if (key === 'End') scrollTo(scroller.scrollHeight - scroller.clientHeight);
      else scrollTo(nearestOffset(next));
      next.focus({ preventScroll: true });
    },
    get scrollTop() {
      return motion.isAnimating ? destination : scroller.scrollTop;
    },
    cancel,
  };
}

export function setupSearch({ items, series, select, onOpen, onClose }) {
  const page = document.querySelector('#searchPage');
  const input = page.querySelector('input');
  const clear = page.querySelector('.clearSearch');
  const results = page.querySelector('#searchResults');
  const grid = createGridNavigation(results);
  const status = page.querySelector('.searchStatus');
  let closing = false,
    matches = [];
  const groups = [];
  function group(label, list) {
    if (!list.length) return;
    const entries = list.map((item) => result(item, dismiss));
    const section = Group(
      { as: 'section', 'aria-label': label },
      Text({ as: 'h2' }, label),
      Grid({ class: 'searchGrid' }, ...entries.map((entry) => entry.view)),
    );
    groups.push({ section, entries });
    results.append(section);
  }
  const empty = Group(
    { class: 'emptySearch' },
    Text({ as: 'h2' }, 'No matches'),
    Text({ as: 'p' }, 'Try a different title, actor or genre.'),
  );
  function buildResults() {
    const movies = items.filter((item) => !item.season);
    // Keep a single series beside the films instead of leaving a mostly empty row.
    if (series.length === 1 && movies.length) group('Movies & TV Shows', [...movies, ...series]);
    else {
      group('Movies', movies);
      group('TV Shows', series);
    }
    results.append(empty);
  }

  function find() {
    grid.cancel();
    const terms = normalize(input.value).split(' ');
    clear.hidden = !input.value;
    matches = [];
    for (const { section, entries } of groups) {
      const start = matches.length;
      for (const { view, keywords, episodes } of entries) {
        const remaining = terms.filter((term) => !keywords.includes(term));
        view.hidden =
          remaining.length > 0 &&
          !episodes.some((text) => remaining.every((term) => text.includes(term)));
        if (!view.hidden) matches.push(view);
      }
      section.hidden = matches.length === start;
    }
    empty.hidden = matches.length > 0;
    status.textContent = matches.length + (matches.length === 1 ? ' result' : ' results');
    results.scrollTop = 0;
  }

  function open({ query = '', id, scrollTop = 0 } = {}) {
    if (page.open) return;
    onOpen?.();
    if (!results.childElementCount) buildResults();
    input.value = query;
    find();
    page.showModal();
    const result = matches.find((view) => view.dataset.id === id);
    (result || input).focus({ preventScroll: true });
    results.scrollTop = scrollTop;
    // Establish the empty first frame before fading the entire surface at once.
    void page.offsetWidth;
    document.body.classList.add('searching');
  }

  async function dismiss(selection) {
    if (!page.open || closing) return;
    closing = true;
    const position = { query: input.value, id: selection?.id, scrollTop: grid.scrollTop };
    grid.cancel();
    document.body.classList.remove('searching');
    const fade = page.getAnimations().find((a) => a.transitionProperty === 'opacity');
    if (fade) await fade.finished.catch(() => {});
    page.close();
    closing = false;
    onClose?.();
    if (selection) select(selection, position);
  }

  const close = () => dismiss();
  page.querySelector('.cancelSearch').addEventListener('click', close);
  clear.addEventListener('click', () => {
    input.value = '';
    find();
    input.focus();
  });
  input.addEventListener('input', find);
  page.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });
  page.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
    const { key, target } = event;
    if (key === 'Escape' || key === 'BrowserBack') {
      event.preventDefault();
      close();
    } else if (key === 'Enter' && target === input) {
      event.preventDefault();
      matches[0]?.click();
    } else if (key === 'Backspace' && target !== input) {
      event.preventDefault();
      input.focus();
    } else grid.handleKey(event, matches, input);
  });
  return { open, close };
}
