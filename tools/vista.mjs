import { once } from "node:events";
import { copyFile, mkdir, readdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

const host = "127.0.0.1";
const site = new URL("../examples/vista/", import.meta.url);
const parks = new URL("../examples/parks/", import.meta.url);

async function publicFiles() {
  // Public paths are exact keys. No part of a request becomes a filesystem path.
  const routes = new Map([
    ["/", ["text/html", new URL("index.html", site)]],
    ["/index.html", ["text/html", new URL("index.html", site)]],
    ["/style.css", ["text/css", new URL("style.css", site)]],
    ["/app.js", ["text/javascript", new URL("app.js", site)]],
    ["/icons.js", ["text/javascript", new URL("icons.js", site)]],
    ["/photos.json", ["application/json", new URL("photos.json", site)]],
    ["/PHOTOS.md", ["text/markdown", new URL("PHOTOS.md", parks)]],
    ["/SOURCES.md", ["text/markdown", new URL("SOURCES.md", parks)]],
  ]);
  for (const [prefix, dir, pattern, mime] of [
    ["/photos/", new URL("photos/", parks), /^[a-z0-9]+(?:-[a-z0-9]+)*\.jpg$/, "image/jpeg"],
    ["/dist/", new URL("../dist/", import.meta.url), /^[\w-]+\.js$/, "text/javascript"],
  ]) {
    for (const file of await readdir(dir, { withFileTypes: true })) {
      if (file.isFile() && pattern.test(file.name)) {
        routes.set(prefix + file.name, [mime, new URL(file.name, dir)]);
      }
    }
  }

  return routes;
}

export async function startVista(port = 4175) {
  const routes = await publicFiles();
  const server = createServer(async (request, response) => {
    const route = routes.get(request.url.split("?", 1)[0]);
    if (!route) return response.writeHead(404).end();
    if (request.method !== "GET" && request.method !== "HEAD") {
      return response.writeHead(405, { Allow: "GET, HEAD" }).end();
    }
    const [mime, file] = route;
    try {
      const content = await readFile(file);
      const photo = mime === "image/jpeg";
      response.writeHead(200, {
        "Content-Type": photo ? mime : mime + "; charset=utf-8",
        "Content-Length": content.length,
        "Cache-Control": photo ? "private, max-age=3600" : "no-store",
        "X-Content-Type-Options": "nosniff",
      }).end(content);
    } catch (error) {
      response.writeHead(error.code === "ENOENT" ? 404 : 500).end();
    }
  });
  server.listen(port, host);
  await once(server, "listening");
  return server;
}

export async function buildVista(output = new URL("../build/vista/", import.meta.url)) {
  for (const [path, [, file]] of await publicFiles()) {
    if (path === "/") continue;
    const target = new URL(path.slice(1), output);
    await mkdir(new URL(".", target), { recursive: true });
    await copyFile(file, target);
  }
  return output;
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === "--build") {
  console.log("Static gallery ready in " + fileURLToPath(await buildVista()));
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 4175);
  try {
    const server = await startVista(port);
    console.log(`Vista at http://${host}:${server.address().port}/`);
  } catch (error) {
    console.error(error.code === "EADDRINUSE"
      ? `Port ${port} is busy. Try PORT=0 node tools/vista.mjs to use a free port.`
      : error.message);
    process.exitCode = 1;
  }
}
