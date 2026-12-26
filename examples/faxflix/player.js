import {
  Button, FullScreenCover, Group, Image, Slider, Text, Toolbar, VStack, setSliderValue,
} from '../../dist/views.js';

function symbol(name) {
  const icons = document.querySelector('#icons').content;
  const icon = icons.querySelector('[data-icon="' + name + '"]').cloneNode(true);
  icon.setAttribute('aria-hidden', 'true');
  return icon;
}

export function player() {
  const glass = { material: 'clear', interactive: false, artwork: '#player img.current' };
  return FullScreenCover(
    { id: 'player', 'aria-labelledby': 'previewTitle', 'aria-describedby': 'previewKind' },
    Group({ class: 'stills', 'aria-hidden': true }),
    Toolbar(
      { class: 'previewHeading', glass },
      Button(
        {
          class: 'circle',
          'aria-label': 'Back to library',
          action: (event) => event.currentTarget.closest('dialog').close(),
        },
        symbol('back'),
      ),
      VStack(
        { alignment: 'leading', spacing: 1 },
        Text({ id: 'previewTitle' }),
        Text({ id: 'previewKind' }, 'Artwork preview'),
      ),
    ),
    Toolbar(
      { class: 'timeline', glass },
      Button({ class: 'circle', 'aria-label': 'Pause', autofocus: true }, symbol('pause')),
      Text({ class: 'elapsed' }),
      Slider({ 'aria-label': 'Playback position', value: 0, step: 1 }),
      Text({ class: 'duration' }),
    ),
  );
}

function time(seconds) {
  const minutes = Math.floor(seconds / 60);
  const pad = (n) => String(n).padStart(2, '0');
  return (minutes >= 60 ? Math.floor(minutes / 60) + ':' + pad(minutes % 60) : minutes)
    + ':' + pad(Math.floor(seconds % 60));
}

// Model the full running time with the sample stills. No movie or stream is requested.
export function startSlideshow(item, startAt, onProgress) {
  const dialog = document.querySelector('#player');
  const stage = dialog.querySelector('.stills');
  const button = dialog.querySelector('.timeline button');
  const elapsed = dialog.querySelector('.elapsed');
  const seek = dialog.querySelector('input');
  const photos = item.stills.map((src) => Image({ src, alt: '', decoding: 'async' }));
  if (photos.length === 1) {
    photos.push(Image({ class: 'cover', src: item.poster, alt: '', decoding: 'async' }));
  }
  const { duration } = item;
  const hold = Math.min(8, duration / photos.length);
  let position = Math.min(duration, Math.max(0, startAt || 0));
  let lastTick = performance.now();
  let paused = false;
  let previous;

  dialog.querySelector('#previewTitle').textContent = item.title;
  dialog.querySelector('.duration').textContent = time(duration);
  stage.replaceChildren(...photos);
  seek.max = duration;

  function render() {
    const seconds = Math.floor(position);
    const current = photos[Math.floor(position / hold) % photos.length];
    if (previous !== current) {
      previous?.classList.remove('current');
      current.classList.add('current');
      previous = current;
    }
    setSliderValue(seek, seconds);
    elapsed.textContent = time(seconds);
    seek.setAttribute('aria-valuetext', time(seconds) + ' of ' + time(duration));
    if (position >= duration) dialog.close();
  }

  function tick() {
    const now = performance.now();
    const delta = (now - lastTick) / 1000;
    lastTick = now;
    if (paused || document.hidden || !dialog.open || seek.matches(':active')) return;
    const next = Math.min(duration, position + delta);
    const changed = Math.floor(next) !== Math.floor(position);
    position = next;
    if (changed) {
      render();
      if (position < duration) onProgress(Math.floor(position), false);
    }
  }

  function resetClock() {
    lastTick = performance.now();
    stage.classList.toggle('paused', paused || document.hidden);
  }

  button.onclick = () => {
    paused = !paused;
    resetClock();
    button.setAttribute('aria-label', paused ? 'Play' : 'Pause');
    button.replaceChildren(symbol(paused ? 'play' : 'pause'));
  };
  seek.oninput = () => {
    position = seek.valueAsNumber;
    resetClock();
    render();
  };
  dialog.onkeydown = (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === ' ' && event.target === seek) {
      event.preventDefault();
      button.click();
    } else if (event.target !== seek && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
      position = Math.max(0, Math.min(duration, position + (event.key === 'ArrowRight' ? 10 : -10)));
      resetClock();
      render();
    }
  };
  document.addEventListener('visibilitychange', resetClock);
  const timer = setInterval(tick, 200);
  render();
  button.focus({ preventScroll: true });

  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', resetClock);
    dialog.onkeydown = seek.oninput = button.onclick = null;
    stage.replaceChildren();
    stage.classList.remove('paused');
    button.replaceChildren(symbol('pause'));
    button.setAttribute('aria-label', 'Pause');
    onProgress(Math.floor(position), position >= duration);
  };
}
