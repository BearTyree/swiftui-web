// Render two original stripe fixtures at the same optical scale and layout.
// The upper image is SwiftUI ImageRenderer. The lower one runs our web binding.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { startVista } from "./vista.mjs";

const swift = fileURLToPath(new URL("./GlassReference.swift",import.meta.url));
const native = execFileSync("xcrun", ["--sdk","macosx","swift",swift,"--stripes"]);
const lakeSource = fileURLToPath(new URL("./GlassLakeReference.swift",import.meta.url));
const lake = execFileSync("xcrun", ["--sdk","macosx","swift",lakeSource]);
const server = await startVista(0);
const browser = await chromium.launch(existsSync("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
  ? { channel: "chrome" } : {});
try {
  const page = await browser.newPage({viewport: {width:528,height:300},deviceScaleFactor:2});
  await page.route("**/comparison", route => route.fulfill({contentType:"text/html",body:`<!doctype html><meta charset="utf-8">
  <style>
    body { font: 600 14px/1.3 system-ui; letter-spacing:-.02em; color:#242426; margin:0 24px; background:#f5f5f7 }
    header { display:flex; align-items:center; justify-content:space-between; height:52px }
    span { font-size:12px; color:#666; font-weight:400 }
    img { display:block; width:480px; height:86px; border-radius:10px }
    main { position:relative }
    canvas { position:absolute; top:18px; left:80px; width:320px; height:50px; border-radius:25px; clip-path: inset(0 round 25px) }
  </style>
  <header>SwiftUI · Clear glass<span>macOS · 50 pt</span></header>
  <img src="data:image/png;base64,${native.toString("base64")}">
  <header>Web · Clear glass<span>Chrome · 50 CSS px</span></header>
  <main><img><canvas></canvas></main>`}));
  await page.goto("http://127.0.0.1:"+server.address().port+"/comparison");
  await page.evaluate(async () => {
    const { attachGlassEffect } = await import("/dist/index.js");
    const img = document.querySelector("main img"), canvas = document.querySelector("canvas");
    const src = document.createElement("canvas");
    src.width = 960; src.height = 172;
    const ctx = src.getContext("2d");
    for (let x = 0; x < src.width; x += 14) {
      ctx.fillStyle = x % 28 ? "#f0f0f0" : "#212121";
      ctx.fillRect(x,0,14,172);
    }
    img.src = src.toDataURL();
    await img.decode();
    const lens = attachGlassEffect(canvas, { sources: [img], scale: 2 });
    if (!lens.render()) throw Error("Glass unavailable. Check transparency preferences.");
  });
  mkdirSync(new URL("../artifacts/",import.meta.url),{recursive:true});
  await page.screenshot({path:fileURLToPath(new URL("../artifacts/glass-comparison.png",import.meta.url))});

  // Match the photo, overlay location, aspect-fill crop and 2x raster of
  // GlassLakeReference.swift. Neither scene includes a scrim or foreground.
  await page.setViewportSize({width:1280, height:800});
  await page.setContent(`<!doctype html><style>
    img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover }
    canvas { position:absolute; left:456px; top:32px; width:368px; height:54px; border-radius:27px }
  </style><img src="/photos/glacier-1.jpg"><canvas></canvas>`);
  await page.evaluate(async () => {
    const {attachGlassEffect} = await import("/dist/index.js");
    const photo = document.querySelector("img");
    await photo.decode();
    const lens = attachGlassEffect(document.querySelector("canvas"), {sources:[photo],scale:2});
    if (!lens.render()) throw Error("Could not render the lake reference");
  });
  const web = await page.screenshot({clip:{x:416,y:4,width:448,height:110}});
  await page.setViewportSize({width:496,height:344});
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>
    body { margin:0 24px; font:600 14px system-ui; letter-spacing:-.016em; color:#181819; background:#f5f5f7 }
    header { display:flex; justify-content:space-between; align-items:center; height:44px }
    span, footer { color:#5e5e62; font-weight:400; font-size:11px }
    img { display:block; width:448px; height:110px; border-radius:10px }
    footer { text-align:center; line-height:36px }
  </style>
  <header>SwiftUI · Clear glass<span>macOS · 54 pt</span></header>
  <img src="data:image/png;base64,${lake.toString("base64")}">
  <header>Web · Clear glass<span>Chrome · 54 CSS px</span></header>
  <img src="data:image/png;base64,${web.toString("base64")}">
  <footer>Lake McDonald · Jacob W. Frank, National Park Service</footer>`);
  await page.screenshot({path:fileURLToPath(new URL("../artifacts/glass-lake.png",import.meta.url))});
} finally {
  await browser.close();
  server.close();
}
