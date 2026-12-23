import { once } from "node:events";
import { constants } from "node:fs";
import { copyFile, mkdir, open, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const host = "127.0.0.1";
const workspace = new URL("../", import.meta.url);
const types = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  svg: "image/svg+xml",
  mp3: "audio/mpeg",
};

// Server and static build use the same exact, single-directory file list.
// Rescan on each request so newly composed tracks can be played immediately.
const folders = new Map([
  ["/", ["examples/music/", /^[\w-]+\.(?:js|css|html)$/]],
  ["/assets/", ["examples/music/assets/", /^[\w-]+\.(?:png|jpg|webp|svg|mp3)$/]],
  ["/dist/", ["dist/", /^(?!(?:react|vue|svelte|pretext|button-face)[.-])[\w-]+\.js$/]],
]);

async function publicFiles(root, prefix) {
  const folder = folders.get(prefix);
  const files = new Map();
  if (!folder) return files;
  const [directory, pattern] = folder;
  const base = new URL(directory, root);
  const entries = await readdir(base, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isFile() && pattern.test(entry.name)) files.set(entry.name, new URL(entry.name, base));
  }
  return files;
}

// Audio players probe small byte ranges before requesting the rest of a track.
// Ignore unsupported units and multipart requests, as for a non-range server.
function byteRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!match || (!match[1] && !match[2])) return;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (start > end) return null;
  return { start, end };
}

export async function startMusic(port = 4176, root = workspace) {
  const server = createServer(async (request, response) => {
    const path = request.url.split("?", 1)[0];
    const name = path === "/" ? "/index.html" : path;
    const prefix = name.slice(0, name.lastIndexOf("/") + 1);
    let file;
    try {
      const files = await publicFiles(root, prefix);
      const url = files.get(name.slice(prefix.length));
      if (!url) return response.writeHead(404).end();
      if (request.method !== "GET" && request.method !== "HEAD") {
        return response.writeHead(405, { Allow: "GET, HEAD" }).end();
      }
      file = await open(url, constants.O_RDONLY | constants.O_NOFOLLOW);
      const { size } = await file.stat();
      const ext = name.split(".").at(-1);
      const headers = {
        "Content-Type": types[ext],
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Resource-Policy": "same-origin",
      };
      let range;
      if (ext === "mp3") {
        headers["Accept-Ranges"] = "bytes";
        if (request.method === "GET" && !request.headers["if-range"]) {
          range = byteRange(request.headers.range, size);
          if (range === null) {
            return response.writeHead(416, { ...headers, "Content-Range": `bytes */${size}` }).end();
          }
          if (range) headers["Content-Range"] = `bytes ${range.start}-${range.end}/${size}`;
        }
      }
      headers["Content-Length"] = range ? range.end - range.start + 1 : size;
      response.writeHead(range ? 206 : 200, headers);
      if (request.method === "HEAD") return response.end();
      await pipeline(file.createReadStream(range), response);
    } catch (error) {
      // Browsers routinely cancel an in-flight response when seeking.
      if (response.headersSent || response.destroyed) return response.destroy();
      response.writeHead(error.code === "ENOENT" || error.code === "ELOOP" ? 404 : 500).end();
    } finally {
      await file?.close();
    }
  });
  server.listen(port, host);
  await once(server, "listening");
  return server;
}

export async function buildMusic(root = workspace, output = new URL("build/music/", root)) {
  for (const prefix of folders.keys()) {
    const directory = new URL(prefix.slice(1), output);
    await mkdir(directory, { recursive: true });
    for (const [name, file] of await publicFiles(root, prefix)) {
      await copyFile(file, new URL(name, directory));
    }
  }
  return output;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "--build") {
    console.log("Static player ready in " + fileURLToPath(await buildMusic()));
  } else {
    const port = Number(process.env.PORT ?? 4176);
    try {
      const server = await startMusic(port);
      console.log(`Music at http://${host}:${server.address().port}/`);
    } catch (error) {
      console.error(error.code === "EADDRINUSE"
        ? `Port ${port} is busy. Try PORT=0 node tools/music.mjs to use a free port.`
        : error.message);
      process.exitCode = 1;
    }
  }
}
