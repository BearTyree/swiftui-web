import { Group, Grid, HStack, Image, Text, VStack, mountView, attachButtonStyle } from "./coda/dist/index.js";

const demos = [
  ["coda", "Coda", "Drag the cover from Now Playing back to the mini player."],
  ["vista", "Vista", "Swipe through 32 landscapes beneath refractive glass controls."],
  ["parks", "Parks", "Explore eight national parks and swipe back from a photo."],
  ["lab", "Spring Lab", "Adjust a spring and reverse its motion while it’s moving."],
];

function example([path, title, description]) {
  const link = VStack({as:"a", href:"./" + path + "/", class:"example", alignment:"leading", spacing:0},
    Image({src:"./" + path + ".jpg", alt:"", width:1100, height:646, cornerRadius:20}),
    HStack({class:"title"}, Text({as:"h2"}, title), Text({"aria-hidden":"true"}, "↗")),
    Text({as:"p"}, description));
  attachButtonStyle(link,{pressedScale:.985});
  return link;
}

mountView(document.body, Group({as:"main"},
  HStack({as:"header"},
    Text({as:"h1"}, "SwiftUI Web"),
    Text({class:"category"}, "Demos")),
  Grid({class:"demos"}, ...demos.map(example)),
  HStack({as:"footer"},
    Text({as:"a",href:"https://github.com/BearTyree/swiftui-web"}, "GitHub ↗"),
    Text({as:"a",href:"./parks/PHOTOS.md"}, "Photo credits"),
    Text({as:"a",href:"./parks/SOURCES.md"}, "Park sources"))));
