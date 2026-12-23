import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium, firefox, webkit } from "playwright";
import { compile } from "svelte/compiler";
import * as Vue from "vue";
import { renderToString } from "vue/server-renderer";
import * as ui from "swiftui-web-engines/vue";

// Hydrate exactly the tree rendered on the server, via the public entry points.
function vueExample({ createSSRApp, h, inject, onUnmounted, provide }, { NavigationStack, NavigationLink, useDismiss }) {
  const Detail = {
    props: ["level"],
    setup(props) {
      const dismiss = useDismiss();
      const title = inject("title");
      onUnmounted(() => window.released++);
      return () => h("section", [
        h("h1", title + " " + props.level),
        h("button", { onClick: dismiss }, "Back"),
        props.level === 1 && h(NavigationLink, { destination: h(Detail, { level: 2 }) }, () => "Deeper"),
        h("input", { "aria-label": "Notes" }),
      ]);
    },
  };
  return createSSRApp({
    setup() {
      provide("title", "Page");
      return () => h(NavigationStack, { id: "stack", style: "height:100vh", cornerRadius: 16 }, () => [
        h("input", { "aria-label": "Search" }),
        h(NavigationLink, { id: "open", cornerRadius: 18 }, {
          default: () => "Open", destination: () => h(Detail, { level: 1 }),
        }),
        h(NavigationLink, { onClick: e => e.preventDefault(), destination: "Canceled" }, () => "Cancel"),
        h(NavigationLink, { id: "zoom", navigationTransition: "zoom", destination: Detail }, () => "Zoom"),
      ]);
    },
  });
}

const examples = {
  "App.svelte": `<script>
    import { setContext } from "svelte";
    import { NavigationStack, NavigationLink } from "swiftui-web-engines/svelte";
    import Detail from "./Detail.svelte";
    setContext("title", "Page");
  </script>
  <NavigationStack id="stack" style="height:100vh" cornerRadius={16}>
    <input aria-label="Search" />
    <NavigationLink id="open" cornerRadius={18}>
      Open
      {#snippet destination()}<Detail level={1} />{/snippet}
    </NavigationLink>
    <NavigationLink onclick={e => e.preventDefault()}>
      Cancel
      {#snippet destination()}Canceled{/snippet}
    </NavigationLink>
    <NavigationLink id="zoom" navigationTransition="zoom">
      Zoom
      {#snippet destination()}<Detail />{/snippet}
    </NavigationLink>
  </NavigationStack>`,
  "Detail.svelte": `<script>
    import { getContext, onMount } from "svelte";
    import { NavigationLink, useDismiss } from "swiftui-web-engines/svelte";
    import Detail from "./Detail.svelte";
    let { level } = $props();
    const dismiss = useDismiss();
    const title = getContext("title");
    onMount(() => () => window.released++);
  </script>
  <section>
    <h1>{title} {level}</h1>
    <button onclick={dismiss}>Back</button>
    {#if level === 1}
      <NavigationLink>
        Deeper
        {#snippet destination()}<Detail level={2} />{/snippet}
      </NavigationLink>
    {/if}
    <input aria-label="Notes" />
  </section>`,
};

const resolveDir = fileURLToPath(new URL(".", import.meta.url));
async function bundle(contents, server = false) {
  const result = await build({
    stdin: { contents, resolveDir }, bundle: true, write: false, conditions: ["svelte"],
    platform: server ? "node" : "browser", format: server ? "esm" : "iife",
    define: {
      "process.env.NODE_ENV": '"development"', __VUE_OPTIONS_API__: "true",
      __VUE_PROD_DEVTOOLS__: "false", __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "true",
    },
    plugins: [{
      name: "svelte",
      setup(builder) {
        builder.onResolve({ filter: /^\.\/(App|Detail)\.svelte$/ }, ({ path }) => ({
          path: resolveDir + path.slice(2),
        }));
        builder.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
          const source = examples[path.slice(resolveDir.length)] ?? await readFile(path, "utf8");
          const result = compile(source, { filename: path, generate: server ? "server" : "client" });
          assert.deepEqual(result.warnings, []);
          return { contents: result.js.code };
        });
      },
    }],
  });
  return result.outputFiles[0].text;
}

let browser;
const apps = {};
before(async () => {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = process.env.BROWSER === "webkit" ? await webkit.launch()
    : process.env.BROWSER === "firefox" ? await firefox.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
  apps.vue = {
    html: await renderToString(vueExample(Vue, ui)),
    script: await bundle(`
      import * as Vue from "vue";
      import * as ui from "swiftui-web-engines/vue";
      const app = (${vueExample})(Vue, ui);
      app.mount("main");
      window.dispose = () => app.unmount();
    `),
  };
  const server = await bundle(`
    import { render } from "svelte/server";
    import App from "./App.svelte";
    export const html = render(App).body;
  `, true);
  const { html } = await import("data:text/javascript;base64," + Buffer.from(server).toString("base64"));
  apps.svelte = {
    html,
    script: await bundle(`
      import { hydrate, unmount } from "svelte";
      import App from "./App.svelte";
      const app = hydrate(App, { target: document.querySelector("main") });
      window.dispose = () => unmount(app);
    `),
  };
});
after(async () => browser?.close());

async function fixture(t, framework, reducedMotion) {
  const { html, script } = apps[framework];
  const page = await browser.newPage({ reducedMotion, viewport: { width: 390, height: 844 } });
  const errors = [];
  page.setDefaultTimeout(5000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error" || message.type() === "warning") errors.push(message.text());
  });
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  await page.setContent(`<!doctype html><style>body{margin:0} section{margin-inline-start:32px;height:200vh}</style>
    <main>${html}</main><script>window.released = 0; window.original = document.querySelector("#open");</script>`);
  await page.addScriptTag({ content: script });
  await page.locator("[data-navigation-edge]").waitFor({ state: "attached" });
  assert.ok(await page.evaluate(() => window.original === document.querySelector("#open")));
  return page;
}

for (const framework of ["vue", "svelte"]) {
  test(`${framework} renders only the root page and accessible buttons on the server`, () => {
    const { html } = apps[framework];
    assert.match(html, /border-radius:16px/);
    assert.match(html, /border-radius:18px/);
    assert.match(html, /type="button"/);
    assert.match(html, /Open/);
    assert.doesNotMatch(html, /Page 1|Canceled|data-navigation|navigationtransition|cornerradius|destination/i);
  });

  test(`${framework} hydrates and keeps page state and focus through dismiss and swipe-back`, async t => {
    const page = await fixture(t, framework, "reduce");
    const button = name => page.getByRole("button", { name, exact: true });
    const current = page.locator("[data-navigation-page]:not([inert])");
    await page.getByLabel("Search").fill("remember me");
    await button("Cancel").click();
    assert.equal(await page.locator("[data-navigation-page]").count(), 0);
    await button("Open").press("Enter");
    await page.getByText("Page 1").waitFor();
    assert.ok(await current.evaluate(node => node === document.activeElement));
    await current.getByLabel("Notes").fill("draft");
    await button("Deeper").click();
    await page.getByText("Page 2").waitFor();
    assert.equal(await page.locator("[data-navigation-page]").count(), 2);
    await current.getByRole("button", { name: "Back" }).click();
    await page.waitForFunction(() => window.released === 1);
    assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), "Deeper");
    assert.equal(await current.getByLabel("Notes").inputValue(), "draft");
    await current.evaluate(node => { node.scrollTop = 100; });
    const swipe = async x => {
      await page.mouse.move(4, 300);
      await page.mouse.down();
      await page.mouse.move(x, 300, { steps: 4 });
    };
    await swipe(120);
    assert.ok(await current.evaluate(node => node.getBoundingClientRect().left > 60));
    // Let the velocity estimator forget the initial flick before releasing.
    await page.waitForTimeout(140);
    await page.mouse.up();
    assert.equal(await current.evaluate(node => node.scrollTop), 100);
    await swipe(300);
    await page.mouse.up();
    await page.waitForFunction(() => window.released === 2);
    assert.equal(await page.evaluate(() => document.activeElement.id), "open");
    assert.equal(await page.getByLabel("Search").inputValue(), "remember me");
    await button("Open").click();
    await page.getByText("Page 1").waitFor();
    await page.evaluate(() => window.dispose());
    assert.equal(await page.locator("main > *").count(), 0);
    assert.equal(await page.evaluate(() => window.released), 3);
  });

  test(`${framework} keeps an interrupted zoom mounted until its return finishes`, async t => {
    const page = await fixture(t, framework, "no-preference");
    const state = await page.evaluate(async () => {
      const source = document.querySelector("#zoom");
      source.click();
      const animations = document.getAnimations();
      for (const animation of animations) animation.pause();
      await Promise.all(animations.map(animation => animation.ready));
      for (const animation of animations) animation.currentTime = 110;
      const detail = document.querySelector("[data-navigation-page]");
      const before = detail.getBoundingClientRect().width;
      const clip = getComputedStyle(detail).clipPath.startsWith("path(");
      detail.querySelector("button").click();
      const after = detail.getBoundingClientRect().width;
      const mounted = detail.isConnected && detail.inert && detail.textContent.includes("Back");
      for (const animation of document.getAnimations()) animation.finish();
      return { before, after, clip, mounted, width: source.offsetWidth };
    });
    assert.ok(state.before > state.width && state.before < 390, JSON.stringify(state));
    assert.ok(Math.abs(state.before - state.after) < 0.25, JSON.stringify(state));
    assert.ok(state.clip && state.mounted);
    await page.waitForFunction(() => window.released === 1);
    assert.equal(await page.evaluate(() => document.activeElement.id), "zoom");
  });
}
