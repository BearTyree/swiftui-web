import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium, firefox, webkit } from "playwright";
import { compile } from "svelte/compiler";

// Render exactly the same consumer twice, first on the server, then in a
// browser. The trailing native element deliberately has no animation ID.
const apps = {
  react: {
    body: `
      import { StrictMode, useState } from "react";
      import { Animation, Transition, VStack, HStack, Button } from "swiftui-web-engines/react";
      function App() {
        const [shown, show] = useState(false);
        return <VStack animation={Animation.snappy()} spacing={8}>
          <Button animationId="toggle" transition={Transition.scale} onClick={() => show(v => !v)}>Toggle</Button>
          {shown && <HStack animationId={0} transition={Transition.move("bottom")}>Details</HStack>}
          <footer>End</footer>
        </VStack>;
      }
      const app = <StrictMode><App/></StrictMode>;
    `,
    server: `import { renderToString } from "react-dom/server"; export const html = renderToString(app);`,
    client: `import { hydrateRoot } from "react-dom/client";
      const root = hydrateRoot(document.querySelector("main"), app);
      window.dispose = () => root.unmount();`,
  },
  vue: {
    body: `
      import { createSSRApp, h, reactive, ref } from "vue";
      import { Animation, Transition, VStack, HStack, Button } from "swiftui-web-engines/vue";
      const app = createSSRApp({
        setup() {
          const shown = ref(false);
          const animation = reactive(Animation.snappy());
          return () => h(VStack, { animation, spacing: 8 }, () => [
            h(Button, { animationId: "toggle", transition: Transition.scale,
              onClick: () => shown.value = !shown.value }, () => "Toggle"),
            shown.value && h(HStack, { animationId: 0, transition: Transition.move("bottom") }, () => "Details"),
            h("footer", "End"),
          ]);
        },
      });
    `,
    server: `import { renderToString } from "vue/server-renderer"; export const html = await renderToString(app);`,
    client: `app.mount("main"); window.dispose = () => app.unmount();`,
  },
  svelte: {
    body: `import App from "./App.svelte";`,
    server: `import { render } from "svelte/server"; export const html = render(App).body;`,
    client: `import { hydrate, unmount } from "svelte";
      const app = hydrate(App, { target: document.querySelector("main") });
      window.dispose = () => unmount(app);`,
  },
};
const svelteApp = `<script>
  import { Animation, Transition, VStack, HStack, Button } from "swiftui-web-engines/svelte";
  let shown = $state(false);
</script>
<VStack animation={Animation.snappy()} spacing={8}>
  <Button animationId="toggle" transition={Transition.scale} onclick={() => shown = !shown}>Toggle</Button>
  {#if shown}
    <HStack animationId={0} transition={Transition.move("bottom")}>Details</HStack>
  {/if}
  <footer>End</footer>
</VStack>`;

const resolveDir = fileURLToPath(new URL(".", import.meta.url));
async function bundle(app, server) {
  const contents = app.body + (server ? app.server : app.client);
  const result = await build({
    stdin: { contents, resolveDir, loader: "jsx" }, jsx: "automatic", bundle: true, write: false,
    platform: server ? "node" : "browser", format: server ? "esm" : "iife", conditions: ["svelte"],
    banner: server ? { js: `import { createRequire } from "node:module"; const require = createRequire(${JSON.stringify(import.meta.url)});` } : {},
    define: {
      "process.env.NODE_ENV": '"development"', __VUE_OPTIONS_API__: "true",
      __VUE_PROD_DEVTOOLS__: "false", __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "true",
    },
    plugins: [{
      name: "svelte",
      setup(builder) {
        const entry = resolveDir + "App.svelte";
        builder.onResolve({ filter: /^\.\/App\.svelte$/ }, () => ({ path: entry }));
        builder.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
          const source = path === entry ? svelteApp : await readFile(path, "utf8");
          const result = compile(source, { filename: path, generate: server ? "server" : "client" });
          assert.deepEqual(result.warnings, []);
          return { contents: result.js.code };
        });
      },
    }],
  });
  if (!server) return result.outputFiles[0].text;
  const mod = await import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].contents).toString("base64"));
  return mod.html;
}

let browser;
before(async () => {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = process.env.BROWSER === "webkit" ? await webkit.launch()
    : process.env.BROWSER === "firefox" ? await firefox.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
});
after(async () => browser?.close());

for (const [name, app] of Object.entries(apps)) {
  test(`${name} hydrates animated stacks, springs siblings and retires departing views`, async t => {
    const [html, script] = await Promise.all([bundle(app, true), bundle(app, false)]);
    assert.match(html, /data-animation-id="toggle"/);
    assert.match(html, /data-transition="scale"/);
    assert.doesNotMatch(html, / (animation|animationId|transition)=|Details/i);
    const page = await browser.newPage({ reducedMotion: "no-preference" });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      if (["error", "warning"].includes(message.type())) errors.push(message.text());
    });
    t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
    page.setDefaultTimeout(5000);
    await page.setContent(`<!doctype html><style>
      [data-stack=HStack] { width: 120px; height: 40px; }
      button { width: 96px; height: 36px; }
    </style><main>${html}</main><script>window.original = document.querySelector("button")</script>`);
    await page.addScriptTag({ content: script });
    await page.waitForFunction(() => window.original.hasAttribute("data-ui-rounded"));
    assert.ok(await page.evaluate(() => document.querySelector("button") === window.original));
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
    const toggle = () => page.evaluate(() => window.original.click());
    await toggle();
    await page.waitForFunction(() => document.querySelector("footer").getAnimations().length > 0);
    assert.deepEqual(await page.evaluate(() => {
      const detail = document.querySelector('[data-animation-id="0"]');
      const footer = document.querySelector("footer");
      for (const effect of document.getAnimations()) { effect.pause(); effect.currentTime = 0; }
      const dy = el => new DOMMatrix(getComputedStyle(el).transform).m42;
      return [detail.dataset.transition, dy(detail), dy(footer)];
    }), ["move-bottom", 40, -48]);
    await page.evaluate(() => document.getAnimations().forEach(effect => effect.finish()));
    await page.waitForFunction(() => !document.getAnimations().length);
    await toggle();
    const exiting = page.locator("[data-ui-transition-outgoing]");
    await exiting.waitFor({ state: "attached" });
    assert.equal(await page.locator("main [data-stack=HStack]").count(), 0);
    assert.ok(await exiting.evaluate(el => el.inert && el.getAttribute("aria-hidden") === "true" &&
      el.textContent.trim() === "Details" && el.getAnimations().length > 0));

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.waitForFunction(() => !document.getAnimations().length);
    assert.equal(await exiting.count(), 0);
    await toggle();
    await page.locator("main [data-stack=HStack]").waitFor();
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await toggle();
    await exiting.waitFor({ state: "attached" });
    assert.deepEqual(await page.evaluate(async () => {
      const footer = document.querySelector("footer");
      await window.dispose();
      return [document.querySelector("main").childElementCount, footer.getAnimations().length,
        document.querySelectorAll("[data-ui-transition-outgoing]").length];
    }), [0, 0, 0]);
  });
}
