import { icon } from "./icons.js";
import {
  State, mountView, glassEffect, FileImporter, Button, FullScreenCover, Grid, Group, HStack, Image, Inspector, Label,
  List, NavigationSplitView, ScrollView, Section, Tab, TabBar, tabViewBottomAccessory, scrollEdgeEffect, Text, TextField, Toolbar, VStack,
} from "./dist/index.js";

export const searchText = new State("");
export const selectedTab = new State("home");

function iconButton(symbol, label, attributes = {}) {
  return Button({ "aria-label":label, ...attributes }, icon(symbol));
}

function sidebar() {
  return VStack({ as: "aside", alignment:"stretch", id: "sidebar" },
    HStack({ class: "brand" }, Text({},icon("wave")), "Coda"),
    List({ as: "nav", id: "sideNav", "aria-label": "Browse" }),
    Button({ id: "import", class: "navRow", "data-import": true },
      Text({},icon("plusCircle")), "Import music"));
}

function header() {
  return scrollEdgeEffect(Toolbar({ as: "header" },
    iconButton("left", "Back to library", { id: "back", hidden: true }),
    Text({ as: "h1", id: "heading" }, "Home"),
    Label({ class: "search" },
      Text({},icon("search")),
      TextField({ id: "search", type: "search", "aria-label": "Search music", placeholder: "Search", autocomplete: "off" }, searchText.projectedValue)),
    iconButton("plusCircle", "Import music", { class: "compact", "data-import": true })));
}

function lensButton(attributes) {
  return glassEffect(Button({ class: "lens", ...attributes }, Text({})), "clear");
}

function home() {
  return Section({ id: "home", "aria-labelledby": "heading" },
    Group({ id: "feature" },
      Image({ id: "hero", src: "./assets/coast.png", alt: "", fetchpriority: "high" }),
      VStack({ class: "featureCopy" },
        Text({ as: "div", class: "pretitle" }, "Featured single"),
        Text({ as: "h2" }, "Low Tide"),
        Text({ as: "p" }, "Lyra Vale"),
        HStack({ class: "featureActions", spacing:11 },
          lensButton({ id: "featuredPlay" }),
          lensButton({ id: "heroHeart", "data-fav": 0, "aria-label": "Favorite Low Tide" })))),
    HStack({ class: "sectionHead" },
      Text({ as: "h2" }, "New Releases"),
      HStack({ class: "railNav" },
        iconButton("left", "Previous releases", { id: "earlier" }),
        iconButton("right", "More releases", { id: "later" }))),
    Group({ class: "releases" },
      ScrollView({ id: "rail" })),
    HStack({ class: "sectionHead" }, Text({ as: "h2" }, "Quick Picks")),
    Grid({ id: "picks" }));
}

function library() {
  return Section({ id: "browse", hidden: true },
    List({ as: "nav", id: "libraryNav", "aria-label": "Library", hidden: true }),
    List({ id: "results" }));
}

function trackText(expanded) {
  return Group({ as: expanded ? "div" : "span", class: "trackText" },
    Text({ as: expanded ? "h2" : "strong", "data-title": true }),
    Text({ as: expanded ? "p" : "span", "data-artist": true }));
}

function dock(scrollView, onSelect) {
  const bar = TabBar({ id:"mobileNav", "aria-label":"Browse" },
    Tab("Home","home",icon("tabHome",25)),
    Tab("New","new",icon("tabNew",25)),
    Tab("Radio","radio",icon("tabRadio",25)),
    Tab("Library","library",icon("tabLibrary",25)),
    Tab("Search","search",icon("tabSearch",25),"search"));
  const accessory = Section({ id: "dock", "aria-label": "Mini player" },
      HStack({ class: "miniInfo" },
        Button({ id: "miniOpen", pressedScale:1, "aria-label": "Open Now Playing" },
          Group({ as: "span", id: "thumb", class: "art" }), trackText(false)),
        Button({ class: "miniFav", "data-current-fav": true })),
      Group({ id: "miniControls" }),
      HStack({ class: "extras" },
        Group({ id: "miniVolume" }),
        iconButton("lyrics", "Show lyrics", { id: "miniLyrics" }),
        iconButton("queue", "Open queue", { "data-queue": true }),
        iconButton("expand", "Expand player", { id: "expand" })));
  return tabViewBottomAccessory(bar, accessory,{
    scrollView, selection:selectedTab.projectedValue, tabBarMinimizeBehavior:"onScrollDown", onSelect,
  });
}

function player() {
  const artwork = () => Group({ class: "art" });
  return FullScreenCover({ id: "player", "aria-label": "Now Playing" },
    Group({ id: "ambience" }, artwork()),
    Toolbar({ class: "playerTop fade", glass:false },
      glassEffect(iconButton("down", "Minimize player", { id: "collapse", autofocus: true }), "clear"),
      Text({ as: "strong" }, "Now Playing"),
      iconButton("queue", "Open queue", { "data-queue": true })),
    Grid({ class: "stage" },
      Group({ class: "visual" },
        Group({ id: "cover" }, Group({ id: "faces" }, artwork(), artwork(), artwork())),
        ScrollView({ id: "lines", "data-gesture-ignore": true, hidden: true })),
      Section({ class: "controller fade" },
        HStack({ class: "byline" }, trackText(true), Button({ "data-current-fav": true })),
        Group({ id: "fullControls" }),
        glassEffect(Group({ id: "fullVolume" }), "clear"),
        glassEffect(HStack({ class: "mode" },
          iconButton("lyrics", "Lyrics", { id: "showLyrics", "aria-pressed": "false" }),
          iconButton("queue", "Up Next", { id: "showQueue", "data-queue": true })), "clear"))));
}

function queue() {
  return Inspector({ id: "queue", "data-gesture-ignore": true, "aria-labelledby": "queueHeading" },
    Section({ id: "panel" },
      HStack({ class: "sectionHead" },
        Text({ as: "h2", id: "queueHeading" }, "Up Next"),
        iconButton("close", "Close queue", { id: "closeQueue" })),
      List({ id: "upcoming" })));
}

export function mountShell(onSelect) {
  const detail = ScrollView({ as:"main", id:"scroller" },
    Group({ class:"page" }, header(), home(), library()));
  return mountView(document.body,
    FileImporter({id:"files",multiple:true,accept:"audio/*,.lrc"}),
    NavigationSplitView({sidebar:sidebar(), detail, toolbar:dock(detail,onSelect), inspector:queue()}),
    player(),
    Text({ as:"div", id:"toast", role:"status", hidden:true }),
  );
}
