import { once } from "node:events";
import { readdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

const host = "127.0.0.1";

export async function startLab(port = 4173) {
  // Keep the request URL out of filesystem paths. Re-read each file on refresh.
  const routes = new Map([
    ["/", ["text/html", new URL("../lab/index.html", import.meta.url)]],
    ["/lab.css", ["text/css", new URL("../lab/lab.css", import.meta.url)]],
    ["/lab.js", ["text/javascript", new URL("../lab/lab.js", import.meta.url)]],
  ]);
  const dist = new URL("../dist/", import.meta.url);
  for (const file of await readdir(dist, { withFileTypes: true })) {
    if (file.isFile() && /^[\w-]+\.js$/.test(file.name)) {
      routes.set(`/dist/${file.name}`, ["text/javascript", new URL(file.name, dist)]);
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
        "Content-Type": type + "; charset=utf-8",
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
  const port = Number(process.env.PORT ?? 4173);
  try {
    const server = await startLab(port);
    console.log(`Engine lab at http://${host}:${server.address().port}/`);
  } catch (error) {
    console.error(error.code === "EADDRINUSE"
      ? `Port ${port} is busy. Try PORT=0 node tools/lab.mjs to use a free port.`
      : error.message);
    process.exitCode = 1;
  }
}
