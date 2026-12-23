import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium, firefox, webkit } from "playwright";
import { compile } from "svelte/compiler";

const app = `<script>
  import { setContext } from "svelte";
  import { LazyVStack } from "swiftui-web-engines/svelte";
  import Track from "./Track.svelte";
  setContext("label", "Song");
  let songs = $state.raw(Array.from({ length: 50000 }, (_, id) => ({ id })));
  let count = $state(0);
</script>
<LazyVStack id="static"><span>Still searchable</span></LazyVStack>
<LazyVStack id="tracks" items={songs} itemKey={item => item.id}
  spacing={0} estimatedRowHeight={40} overscan={2} cornerRadius={12}
  style="height:200px" aria-label="Playlist">
  {#snippet renderRow(song)}
    <Track {song} {count} select={() => count++} />
  {/snippet}
</LazyVStack>
<button id="prepend" onclick={() => songs = [{ id: -1 }, ...songs]}>Prepend</button>
<button id="replace" onclick={() => songs = [{ id: 100000 }]}>Replace</button>`;

const track = `<script>
  import { getContext, onMount } from "svelte";
  let { song, count, select } = $props();
  const label = getContext("label");
  onMount(() => {
    window.created++;
    window.live++;
    return () => { window.live--; };
  });
</script>
<button style="height:40px" onclick={select}>{label} {song.id} · {count}</button>`;

async function bundle(server) {
  const resolveDir = fileURLToPath(new URL(".", import.meta.url));
  const { outputFiles } = await build({
    stdin: { resolveDir, contents: `
      import App from "./Playlist.svelte";
      ${server ? `import { render } from "svelte/server";
        export default render(App).body;` : `import { hydrate, unmount } from "svelte";
        window.live = window.created = 0;
        const view = hydrate(App, { target: document.querySelector("main") });
        window.teardown = () => unmount(view);`}
    ` },
    bundle: true, write: false, conditions: ["svelte"],
    platform: server ? "node" : "browser", format: server ? "esm" : "iife",
    plugins: [{
      name: "svelte-playlist",
      setup(builder) {
        builder.onResolve({ filter: /^\.\/(Playlist|Track)\.svelte$/ },
          ({ path }) => ({ path: fileURLToPath(new URL(path, import.meta.url)) }));
        builder.onLoad({ filter: /\.svelte$/ }, async ({ path: filename }) => {
          const source = filename.endsWith("/Playlist.svelte") ? app
            : filename.endsWith("/Track.svelte") ? track : await readFile(filename, "utf8");
          const { js, warnings } = compile(source, { filename, generate: server ? "server" : "client" });
          assert.deepEqual(warnings, []);
          return { contents: js.code };
        });
      },
    }],
  });
  if (!server) return outputFiles[0].text;
  const code = Buffer.from(outputFiles[0].contents).toString("base64");
  return (await import("data:text/javascript;base64," + code)).default;
}

test("Svelte hydrates a lazy playlist, preserves reactive snippets, context, focus and cleanup", async t => {
  const [html, content] = await Promise.all([bundle(true), bundle(false)]);
  assert.match(html, /Still searchable/);
  assert.doesNotMatch(html, /Song | (items|itemKey|renderRow|overscan|estimatedRowHeight|cornerRadius)=/i);
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const browser = process.env.BROWSER === "firefox" ? await firefox.launch()
    : process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", msg => {
    if (msg.type() === "error" || msg.type() === "warning") errors.push(msg.text());
  });
  await page.setContent(`<!doctype html><main>${html}</main>`);
  await page.addScriptTag({ content });
  await page.waitForSelector('#tracks[data-ui-rounded] [aria-setsize="50000"] button');
  assert.equal(await page.evaluate(() => window.created), 7);
  assert.equal(await page.locator("#static span").innerText(), "Still searchable");
  const first = page.getByRole("button", { name: "Song 0 · 0", exact: true });
  await first.click();
  await page.getByRole("button", { name: "Song 0 · 1", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.created), 7);
  await page.locator("#tracks").evaluate(el => { el.scrollTop = 1_000_000; });
  const middle = page.getByRole("button", { name: "Song 25000 · 1", exact: true });
  await middle.focus();
  await page.evaluate(() => {
    window.middle = document.activeElement;
    document.querySelector("#prepend").click();
  });
  await page.waitForSelector('#tracks [aria-setsize="50001"][aria-posinset="25002"]');
  assert.ok(await page.evaluate(() => document.activeElement === window.middle));
  assert.equal(await page.locator("#tracks").evaluate(el => el.scrollTop), 1_000_040);
  await page.keyboard.press("End");
  await page.waitForFunction(() => document.activeElement.textContent === "Song 49999 · 1");
  assert.ok(await page.evaluate(() => window.live <= 8 && window.created < 35));
  await page.locator("#replace").click();
  await page.getByRole("button", { name: "Song 100000 · 1", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.live), 1);
  await page.evaluate(() => window.teardown());
  assert.equal(await page.evaluate(() => window.live), 0);
  assert.deepEqual(errors, []);
});
