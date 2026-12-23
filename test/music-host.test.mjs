import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { buildMusic, startMusic } from "../tools/music.mjs";

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "music-host-"));
  const root = pathToFileURL(directory + "/");
  const site = new URL("examples/music/", root);
  await mkdir(new URL("assets/", site), { recursive: true });
  await mkdir(new URL("dist/", root));
  await writeFile(new URL("index.html", site), '<script type="module" src="./dist/index.js"></script>');
  await writeFile(new URL("dist/index.js", root), "export {};");
  const server = await startMusic(0, root);
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(root, { recursive: true });
  });
  const base = "http://127.0.0.1:" + server.address().port;
  return { root, site, get: (path, init) => fetch(base + path, init) };
}

test("the player streams newly added audio and responds to Safari probes, seeks and HEAD", async t => {
  const { site, get } = await fixture(t);
  const path = "/assets/0.mp3";
  assert.equal((await get(path)).status, 404);
  await writeFile(new URL("assets/0.mp3", site), "0123456789");
  const head = await get(path, { method: "HEAD", headers: { Range: "bytes=0-1" } });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("content-length"), "10");
  assert.equal(head.headers.get("content-type"), "audio/mpeg");
  assert.equal(head.headers.get("accept-ranges"), "bytes");
  assert.equal(await head.text(), "");
  for (const [range, start, end] of [
    ["0-1", 0, 1], ["4-4", 4, 4], ["3-", 3, 9], ["9-99", 9, 9], ["-3", 7, 9], ["-11", 0, 9],
  ]) {
    const response = await get(path, { headers: { Range: "bytes=" + range } });
    assert.equal(response.status, 206, range);
    assert.equal(response.headers.get("content-range"), `bytes ${start}-${end}/10`);
    assert.equal(response.headers.get("content-length"), String(end + 1 - start));
    assert.equal(await response.text(), "0123456789".slice(start, end + 1));
  }
  for (const range of ["10-", "20-30", "-0", "7-2"]) {
    const response = await get(path, { headers: { Range: "bytes=" + range } });
    assert.equal(response.status, 416);
    assert.equal(response.headers.get("content-range"), "bytes */10");
    assert.equal(await response.text(), "");
  }
  for (const headers of [{}, { Range: "samples=2-3" }, { Range: "bytes=0-1,4-8" }]) {
    const response = await get(path, { headers });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "0123456789");
  }
});

test("the live player and portable build share a strict public file list", async t => {
  const { root, site, get } = await fixture(t);
  for (const name of ["vue.js", "react.js", "svelte.js", "pretext.js", "index.d.ts", "button-face.js"]) {
    await writeFile(new URL("dist/" + name, root), "private");
  }
  await writeFile(new URL("assets/art.webp", site), "cover");
  await writeFile(new URL("assets/master.wav", site), "private");
  await writeFile(new URL("app.js", site), "import './dist/index.js';");
  if (process.platform !== "win32") {
    await symlink("master.wav", new URL("assets/alias.mp3", site));
  }
  for (const path of [
    "/assets/master.wav", "/assets/alias.mp3", "/assets/%2e%2e%2fapp.js", "/app%2ejs",
    "/dist/index.d.ts", "/dist/pretext.js", "/dist/vue.js", "/dist/react.js", "/dist/svelte.js",
  ]) assert.equal((await get(path)).status, 404, path);
  const post = await get("/app.js", { method: "POST" });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("allow"), "GET, HEAD");
  const output = await buildMusic(root);
  assert.deepEqual(await readdir(new URL("dist/", output)), ["index.js"]);
  assert.deepEqual(await readdir(new URL("assets/", output)), ["art.webp"]);
  for (const [path, filename] of [
    ["/", "index.html"], ["/app.js?v=2", "app.js"], ["/dist/index.js", "dist/index.js"],
    ["/assets/art.webp", "assets/art.webp"],
  ]) {
    const response = await get(path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cross-origin-resource-policy"), "same-origin");
    assert.equal(response.headers.get("access-control-allow-origin"), null);
    assert.equal(await response.text(), await readFile(new URL(filename, output), "utf8"));
  }
});
