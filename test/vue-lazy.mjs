import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium, firefox, webkit } from "playwright";
import * as Vue from "vue";
import { renderToString } from "vue/server-renderer";
import { LazyVStack, stackCSS } from "swiftui-web-engines/vue";

function playlist({ createSSRApp, h, inject, onMounted, onUnmounted, provide, ref }, LazyVStack) {
  const tracks = ref(Array.from({ length: 50_000 }, (_, id) => ({ id, title: "Track " + id })));
  const live = new Set();
  const accent = ref("A");
  let builds = 0;
  const Row = {
    props: ["item"],
    setup(props) {
      const prefix = inject("prefix");
      const id = props.item.id;
      builds++;
      onMounted(() => live.add(id));
      onUnmounted(() => live.delete(id));
      return () => h("button", { id: "t" + id, style: { height: "40px" } },
        prefix.value + " " + props.item.title);
    },
  };
  const app = createSSRApp({
    setup() {
      provide("prefix", accent);
      return () => [
        h(LazyVStack, {
          id: "tracks", items: tracks.value, itemKey: track => track.id, overscan: 2, spacing: 0,
          estimatedRowHeight: 40, alignment: "leading", style: { height: "200px", width: "350px" },
        }, { default: ({ item }) => h(Row, { item }) }),
        h(LazyVStack, { id: "static" }, () => h("p", "All records")),
      ];
    },
  });
  return { app, tracks, live, accent, builds: () => builds };
}

test("Vue lazily hydrates the visible window, preserves context and focus across edits and retires slots", async t => {
  const server = playlist(Vue, LazyVStack);
  const html = await renderToString(server.app);
  assert.equal(server.builds(), 0);
  assert.doesNotMatch(html, /items=|itemkey=|overscan=|<button/i);
  assert.match(html, /All records/);
  const script = await build({
    stdin: {
      contents: `import * as Vue from "vue";
        import { LazyVStack } from "swiftui-web-engines/vue";
        window.ui = (${playlist.toString()})(Vue, LazyVStack);
        ui.app.mount("main");`,
      resolveDir: fileURLToPath(new URL(".", import.meta.url)),
    },
    bundle: true, write: false, platform: "browser",
    define: {
      "process.env.NODE_ENV": '"development"', __VUE_OPTIONS_API__: "true",
      __VUE_PROD_DEVTOOLS__: "false", __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "true",
    },
  });
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const browser = process.env.BROWSER === "webkit" ? await webkit.launch()
    : process.env.BROWSER === "firefox" ? await firefox.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (["error", "warning"].includes(message.type())) errors.push(message.text());
  });
  await page.setContent(`<!doctype html><style>${stackCSS}</style><main>${html}</main>
    <script>window.original = document.getElementById("tracks")</script>`);
  await page.addScriptTag({ content: script.outputFiles[0].text });
  await page.waitForFunction(() => window.ui?.live.size === 7);
  assert.deepEqual(await page.evaluate(() => [
    original === document.getElementById("tracks"), ui.builds(), original.scrollHeight, original.clientWidth,
    document.querySelector("#static p").textContent, document.querySelector("#t0").textContent,
  ]), [true, 7, 2_000_000, 350, "All records", "A Track 0"]);
  await page.evaluate(() => { original.scrollTop = 1_000_000; });
  await page.waitForFunction(() => ui.live.has(25000) && !ui.live.has(0));
  assert.equal(await page.evaluate(() => ui.live.size), 9);
  await page.evaluate(() => {
    window.current = document.querySelector("#t25000");
    current.focus();
    ui.tracks.value[25000].title = "Renamed";
    ui.accent.value = "B";
    ui.tracks.value.unshift({ id: -1, title: "First" });
  });
  await page.waitForFunction(() => current.closest("[aria-posinset]")?.ariaPosInSet === "25002");
  assert.deepEqual(await page.evaluate(() => [
    current === document.activeElement, current.textContent, original.scrollTop,
    current.closest("[aria-setsize]").getAttribute("aria-setsize"),
  ]), [true, "B Renamed", 1_000_040, "50001"]);
  await page.evaluate(() => {
    ui.tracks.value[25001] = { id: 25000, title: "Replaced" };
  });
  await page.waitForFunction(() => !current.isConnected && document.activeElement?.textContent === "B Replaced");
  await page.keyboard.press("End");
  await page.waitForFunction(() => document.activeElement?.id === "t49999");
  await page.evaluate(() => { ui.tracks.value = []; });
  await page.waitForFunction(() => ui.live.size === 0 && original === document.activeElement);
  await page.evaluate(() => { ui.tracks.value = [{ id: 1, title: "Again" }]; });
  await page.waitForFunction(() => ui.live.has(1));
  await page.evaluate(() => ui.app.unmount());
  assert.deepEqual(await page.evaluate(() => [ui.live.size, original.childElementCount]), [0, 0]);
  assert.deepEqual(errors, []);
});
