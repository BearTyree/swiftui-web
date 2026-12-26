import { Group, Grid, HStack, Image, Text, VStack, mountView, attachButtonStyle } from "./coda/dist/index.js";

const demos = [
  ["faxflix", "Faxflix", "Browse movie posters, search the cast and explore TV seasons."],
  ["coda", "Coda", "Drag the cover down to keep listening in the mini player."],
  ["vista", "Vista", "Swipe between landscapes beneath the glass controls."],
  ["parks", "Parks", "Explore eight parks and save places to visit."],
  ["lab", "Spring Lab", "Change the bounce and reverse a spring in motion."],
];

function example([path, title, description]) {
  const link = VStack({as:"a", href:"./" + path + "/", class:"example", alignment:"leading", spacing:0},
    Image({src:"./" + path + ".jpg", alt:"", width:1100, height:646, cornerRadius:18}),
    Text({as:"h2"}, title),
    Text({as:"p"}, description));
  attachButtonStyle(link,{pressedScale:.985});
  return link;
}

mountView(document.body, Group({as:"main"},
  HStack({as:"header"},
    Text({as:"h1"}, "SwiftUI Web"),
    Text({as:"a", href:"https://github.com/BearTyree/swiftui-web"}, "GitHub")),
  Grid({class:"demos", "aria-label":"Demos"}, ...demos.map(example)),
  HStack({as:"footer"},
    Text({as:"a",href:"./faxflix/credits.html"}, "Film and TV credits"),
    Text({as:"a",href:"./parks/PHOTOS.md"}, "Photo credits"),
    Text({as:"a",href:"./parks/SOURCES.md"}, "Park sources"))));
