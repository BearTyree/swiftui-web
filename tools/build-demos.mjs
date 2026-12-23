// Only this generated directory is published to Cloudflare Pages.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { buildVista } from "./vista.mjs";
import { copyFile, mkdir, rm, readdir, readFile, writeFile } from "node:fs/promises";
import { buildMusic } from "./music.mjs";

const root = new URL("../", import.meta.url);
const pages = new URL("build/pages/",root);

async function copyMatching(from, to, pattern) {
  await mkdir(to, { recursive: true });
  for (const file of await readdir(from, { withFileTypes: true })) {
    if (file.isFile() && pattern.test(file.name)) {
      await copyFile(new URL(file.name, from), new URL(file.name, to));
    }
  }
}

async function exportLabOrParks(name) {
  const parks = name === "parks";
  const source = new URL(parks ? "examples/parks/" : "lab/", root);
  const output = new URL(name + "/", pages);
  const files = parks
    ? ["index.html", "app.css", "app.js", "icons.js", "parks.json", "PHOTOS.md", "SOURCES.md"]
    : ["index.html", "lab.css", "lab.js"];
  await copyMatching(new URL("dist/", root), new URL("dist/", output), /^[\w-]+\.js$/);
  if (parks) {
    await copyMatching(new URL("photos/", source), new URL("photos/", output), /^[a-z0-9]+(?:-[a-z0-9]+)*\.jpg$/);
  }
  for (const file of files) {
    const from = new URL(file, source), to = new URL(file, output);
    if (/\.(html|js)$/.test(file)) {
      // Keep hash navigation and external links intact when served from a subdirectory.
      const text = await readFile(from, "utf8");
      await writeFile(to, text.replace(/((?:src|href)=|from |fetch\()"\/(?!\/)/g, '$1"./'));
    } else {
      await copyFile(from, to);
    }
  }
}

await rm(pages,{recursive:true,force:true});
await copyMatching(new URL("examples/gallery/", root), pages, /^(index\.html|gallery\.(js|css)|(coda|vista|lab|parks)\.jpg)$/);
await Promise.all([
  buildMusic(root,new URL("coda/",pages)),
  buildVista(new URL("vista/",pages)),
  exportLabOrParks("lab"),
  exportLabOrParks("parks"),
]);
// Resolve and tree-shake the library once per entry point. Each demo
// needs just one script request even when it is opened independently.
const entries = ["gallery.js","coda/app.js","vista/app.js","parks/app.js","lab/lab.js"];
const { outputFiles } = await build({
  entryPoints: entries.map(file => fileURLToPath(new URL(file, pages))),
  outdir: fileURLToPath(pages), outbase: fileURLToPath(pages),
  bundle: true, write: false, minify: true, format: "esm", target: "es2022",
});
for (const name of ["coda","vista","parks","lab"]) {
  const directory = new URL(name + "/", pages);
  await rm(new URL("dist/",directory),{recursive:true,force:true});
  for (const file of await readdir(directory)) {
    if (file.endsWith(".js")) await rm(new URL(file,directory));
  }
}
for (const file of outputFiles) await writeFile(file.path, file.contents);
console.log("Built the gallery and four demos in build/pages/");
