import {
  Button, HStack, Slider, setSliderValue, Text,
  attachInspector, attachMatchedPresentation, attachPagerMotion, contentTransition, symbolTransition, withAnimation,
} from "./dist/index.js";
import { $, all, art, audio, reduced, reveal, row, timecode, tracks } from "./views.js";
import { icon } from "./icons.js";
import { lyricIndex } from "./lrc.js";

function controls(kind, actions) {
  const full = kind === "full";
  const button = (name, label, size) => Button({
    class:name, id:kind + "-" + name, "aria-label":label, action:actions[name],
  }, icon(name === "mute" && audio.volume && !audio.muted ? "volume" : name,size));
  $(`#${kind}Controls`).replaceChildren(
    HStack({ class:"transport" },
      button("shuffle","Shuffle",full?23:18),
      button("previous","Previous track",full?38:23),
      button("play","Play",full?35:22),
      button("next","Next track",full?38:23),
      button("repeat","Repeat",full?23:18),
    ),
    HStack({ class:"timeline" },
      Text({ as:"time" }, "0:00"),
      Slider({ id:kind + "-seek", step:.1, min:0, value:0, "aria-label":"Playback position",
        thumbVisibility:full ? "always" : "onInteraction" }, actions.seek),
      Text({ as:"time" }),
    ),
  );
  $(`#${kind}Volume`).replaceChildren(HStack({ class:"volume" },
    button("mute","Mute",full?21:18),
    Slider({ min:0, max:1, step:.01, "aria-label":"Volume" }, actions.volume),
    ...(full ? [icon("volume",21)] : []),
  ));
}

export function attachPlayer(transport, onPlayback) {
  const player = $("#player"), lines = $("#lines"), cover = $("#cover");
  let id, currentLine = -1, followAt = 0;
  const queue = attachInspector($("#queue"), {
    owner:player, triggers:all("[data-queue]"), closeButton:$("#closeQueue"),
    hostClass:"queue-open", fallbackFocus:$("#miniOpen"), onPresent:updateQueue,
  });
  const faces = $("#faces");
  const pager = attachPagerMotion(faces, { onStep:direction => transport.step(direction) });
  function refreshFaces() {
    for (let i = -1; i <= 1; ++i) art(faces.children[i + 1],transport.neighbor(i));
  }
  function fullPlayerStep(direction) {
    if (direction < 0 && audio.currentTime > 3 && !audio.ended) return transport.previous();
    if (player.open) pager.step(direction);
    else transport.step(direction);
  }
  const presentation = attachMatchedPresentation(player, {
    trigger:$("#miniOpen"), source:$("#thumb"), destination:cover,
    layers:{ background:$("#ambience"), content:all("#player .fade"), overlay:lines },
    paging:pager,
    onProgress(p) {
      if (p === 0) pager.reset();
      if (p < .93 && !lines.hidden) setLyrics(false);
    },
  });
  $("#expand").onclick = () => presentation.present();
  $("#collapse").onclick = () => presentation.dismiss();

  function centerLine() {
    if (lines.hidden) return;
    const button = lines.children[Math.max(0,currentLine)];
    if (button) lines.scrollTo({
      top: button.offsetTop - (lines.clientHeight - button.offsetHeight) * .42,
      behavior: reduced.matches ? "instant" : "smooth",
    });
  }
  function setLyrics(on) {
    lines.hidden = !on;
    player.classList.toggle("lyrical", on);
    $("#showLyrics").ariaPressed = String(on);
    if (on) {
      followAt = 0;
      reveal(lines);
      centerLine();
    }
  }
  $("#showLyrics").onclick = () => setLyrics(lines.hidden);
  $("#miniLyrics").onclick = async () => {
    await presentation.present();
    if (presentation.isPresented) setLyrics(true);
  };
  for (const action of ["wheel", "touchmove"]) {
    lines.addEventListener(action, () => { followAt = performance.now() + 3200; }, {passive:true});
  }
  function buildLyrics(track) {
    currentLine = -1;
    lines.replaceChildren(...track.lyrics.map(([at, text]) =>
      Button(text || "♪", () => { followAt = 0; transport.seek(at); })));
    const instrumental = !track.lyrics.length;
    for (const button of [$("#showLyrics"),$("#miniLyrics")]) {
      button.disabled = instrumental;
      button.title = instrumental ? "No timed lyrics for this track" : "Show lyrics";
    }
    if (instrumental) setLyrics(false);
  }
  function updateQueue() {
    const list = $("#upcoming");
    const upcoming = transport.upcoming;
    const focused = list.contains(document.activeElement) && document.activeElement;
    const focusKey = focused && focused.closest(".song")?.dataset.track;
    const focusMove = focused && focused.dataset.move;
    withAnimation(list, () => {
      list.replaceChildren(...upcoming.map((key,i) => {
        const item = row(tracks[key], true);
        item.querySelector('[data-move="-1"]').disabled = i === 0;
        item.querySelector('[data-move="1"]').disabled = i === upcoming.length - 1;
        return item;
      }));
      if (!upcoming.length) {
        list.textContent = "No more songs in the queue.";
      }
    });
    if (focusKey) {
      const item = list.querySelector(`[data-track="${focusKey}"]`);
      const action = focusMove === undefined ? "[data-song]" : `[data-move="${focusMove}"]:enabled`;
      (item?.querySelector(action) ?? item?.querySelector("[data-move]:enabled") ??
        list.querySelector("[data-song]") ?? $("#closeQueue")).focus({preventScroll:true});
    }
  }
  $("#upcoming").onclick = event => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.dataset.move) {
      transport.move(Number(button.closest(".song").dataset.track),Number(button.dataset.move));
    } else {
      transport.selectQueued(Number(button.dataset.song));
      if (queue.isCompact) queue.dismiss();
    }
  };

  const actions = {
    play: () => transport.toggle(),
    previous: () => fullPlayerStep(-1),
    next: () => fullPlayerStep(1),
    shuffle: () => transport.toggleShuffle(),
    repeat: () => transport.cycleRepeat(),
    seek(time) { transport.seek(time); updateTime(); },
    volume: level => transport.setVolume(level),
    mute() {
      if (!audio.volume) transport.setVolume(.65);
      else audio.muted = !audio.muted;
    },
  };
  for (const kind of ["mini","full"]) controls(kind,actions);
  const sliders = all(".timeline input");
  function updateTime() {
    const duration = Number.isFinite(audio.duration) ? audio.duration : tracks[id].duration;
    const time = audio.currentTime;
    for (const slider of sliders) {
      setSliderValue(slider,time,duration);
      const elapsed = timecode(time), remaining = "−" + timecode(Math.ceil(duration - time));
      slider.setAttribute("aria-valuetext", elapsed + " of " + timecode(duration));
      slider.previousElementSibling.textContent = elapsed;
      slider.nextElementSibling.textContent = remaining;
    }
    const next = lyricIndex(tracks[id].lyrics, time);
    if (next !== currentLine) {
      lines.children[currentLine]?.removeAttribute("aria-current");
      currentLine = next;
      lines.children[next]?.setAttribute("aria-current","true");
      if (performance.now() >= followAt) centerLine();
    }
  }
  function volume() {
    const amount = audio.muted ? 0 : audio.volume;
    for (const slider of all(".volume input")) {
      setSliderValue(slider,amount);
      const button = slider.previousElementSibling;
      button.ariaLabel = amount ? "Mute" : "Unmute";
      symbolTransition(button, icon(amount ? "volume" : "mute", 19), { type:"opacity" });
    }
  }
  const featuredContent = $("#featuredPlay span"), featuredLabel = document.createTextNode("");
  featuredContent.append(featuredLabel);
  function playing() {
    const active = !audio.paused && !audio.ended;
    for (const button of all(".play")) {
      symbolTransition(button, icon(active ? "pause":"play",button.id === "full-play" ? 35 : 22));
      button.ariaLabel = active ? "Pause":"Play";
    }
    const featured = active && id === 0;
    symbolTransition(featuredContent, icon(featured ? "pause":"play",17));
    featuredLabel.data = featured ? "Pause" : "Play";
    onPlayback(active);
  }
  function render() {
    const changed = id !== transport.current;
    id = transport.current;
    const track = tracks[id];
    if (changed) {
      for (const node of [$("#thumb"), $("#ambience .art")]) art(node,id);
      for (const label of all("[data-title]")) contentTransition(label,track.title,{type:"slide"});
      for (const label of all("[data-artist]")) contentTransition(label,track.artist);
      $("#miniOpen").ariaLabel = "Open Now Playing, " + track.title + " by " + track.artist;
      document.title = track.title + " · Coda";
      buildLyrics(track);
      updateTime();
    }
    refreshFaces();
    for (const button of all(".repeat")) {
      const mode = transport.repeat;
      button.ariaPressed = String(mode !== "off");
      button.ariaLabel = "Repeat " + mode;
      symbolTransition(button, icon(mode === "one" ? "repeatOne":"repeat",button.id === "full-repeat" ? 23 : 18));
    }
    for (const button of all(".shuffle")) button.ariaPressed = String(transport.shuffled);
    playing();
    if (queue.isPresented) updateQueue();
  }
  for (const event of ["timeupdate","seeked","durationchange"]) audio.addEventListener(event, updateTime);
  for (const event of ["play","pause","ended"]) audio.addEventListener(event, playing);
  audio.addEventListener("volumechange",volume);
  volume();
  render();
  return {render, presentation, queue, step:fullPlayerStep};
}
