import { once } from "node:events";
import { readdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

const host = "127.0.0.1";
const sample = new URL("../examples/parks/", import.meta.url);

export async function startParks(port = 4174) {
  // Map exact public URLs to local files. Never use a request path for a disk read.
  const routes = new Map([
    ["/", ["text/html", new URL("index.html", sample)]],
    ["/app.css", ["text/css", new URL("app.css", sample)]],
    ["/app.js", ["text/javascript", new URL("app.js", sample)]],
    ["/icons.js", ["text/javascript", new URL("icons.js", sample)]],
    ["/parks.json", ["application/json", new URL("parks.json", sample)]],
    ["/PHOTOS.md", ["text/markdown", new URL("PHOTOS.md", sample)]],
    ["/SOURCES.md", ["text/markdown", new URL("SOURCES.md", sample)]],
  ]);
  for (const [prefix, dir, pattern, type] of [
    ["/photos/", new URL("photos/", sample), /^[a-z0-9]+(?:-[a-z0-9]+)*\.jpg$/, "image/jpeg"],
    ["/dist/", new URL("../dist/", import.meta.url), /^[\w-]+\.js$/, "text/javascript"],
  ]) {
    for (const file of await readdir(dir, { withFileTypes: true })) {
      if (file.isFile() && pattern.test(file.name)) {
        routes.set(prefix + file.name, [type, new URL(file.name, dir)]);
      }
    }
  }

  const server = createServer(async (request, response) => {
    const route = routes.get(request.url.split("?", 1)[0]);
    if (!route) return response.writeHead(404).end();
    if (request.method !== "GET" && request.method !== "HEAD") {
      return response.writeHead(405, { Allow: "GET, HEAD" }).end();
    }
    const [type, file] = route;
    try {
      const content = await readFile(file);
      response.writeHead(200, {
        "Content-Type": type === "image/jpeg" ? type : type + "; charset=utf-8",
        "Content-Length": content.length,
        "Cache-Control": "no-store",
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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 4174);
  try {
    const server = await startParks(port);
    console.log(`Parks at http://${host}:${server.address().port}/`);
  } catch (error) {
    console.error(error.code === "EADDRINUSE"
      ? `Port ${port} is busy. Try PORT=0 node tools/parks.mjs to use a free port.`
      : error.message);
    process.exitCode = 1;
  }
}
