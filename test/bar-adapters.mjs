import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium, firefox, webkit } from "playwright";
import { compile } from "svelte/compiler";

// Generate fresh objects even for unchanged materials, like an inline JSX prop.
const settings = `
  function settings(n) {
    return {
      group: { id: "group", spacing: n ? 18 : 4, cornerRadius: 6 },
      tools: { id: "tools", "aria-label": "Playback", cornerRadius: 8 + n, cornerStyle: n === 1 ? "circular" : "continuous",
        ...(n === 2 ? { glass: false } : {}) },
      tabs: { id: "tabs", "aria-label": "Library", ...(n === 4 ? { glass: false, cornerRadius: 7 }
        : n >= 2 ? { glass: { material: "clear", radius: 13 } } : {}) },
      text: { id: "label", font: n === 2 ? "caption" : "title", animationId: "status",
        cornerRadius: 3, cornerStyle: n === 2 ? "circular" : "continuous" },
    };
  }
`;

const apps = {
  react: server => `
    import { StrictMode, useState } from "react";
    import { Toolbar, TabBar, GlassEffectContainer, Text } from "swiftui-web-engines/react";
    ${settings}
    function App() {
      const [n, set] = useState(0);
      const p = settings(n);
      return <GlassEffectContainer {...p.group}>
        <Toolbar {...p.tools}>
          <button onClick={() => set(n + 1)}>Next</button>
          <Text {...p.text} className="count">{n}</Text>
        </Toolbar>
        <TabBar {...p.tabs}><Text>Home</Text></TabBar>
      </GlassEffectContainer>;
    }
    const tree = <StrictMode><App /></StrictMode>;
    ${server ? `import { renderToString } from "react-dom/server";
      export default renderToString(tree);` :
      `import { hydrateRoot } from "react-dom/client";
      const root = hydrateRoot(target, tree);
      window.teardown = () => root.unmount();`}
  `,
  vue: server => `
    import { createSSRApp, h, ref } from "vue";
    import { Toolbar, TabBar, GlassEffectContainer, Text } from "swiftui-web-engines/vue";
    ${settings}
    const app = createSSRApp({
      setup() {
        const n = ref(0);
        return () => {
          const p = settings(n.value);
          return h(GlassEffectContainer, p.group, () => [
            h(Toolbar, p.tools, () => [
              h("button", { onClick: () => n.value++ }, "Next"),
              h(Text, { ...p.text, class: "count" }, () => String(n.value)),
            ]),
            h(TabBar, p.tabs, () => h(Text, null, () => "Home")),
          ]);
        };
      },
    });
    ${server ? `import { renderToString } from "vue/server-renderer";
      export default renderToString(app);` :
      `app.mount(target);
      window.teardown = () => app.unmount();`}
  `,
  svelte: server => `
    import App from "./Bars.svelte";
    ${server ? `import { render } from "svelte/server";
      export default render(App).body;` :
      `import { hydrate, unmount } from "svelte";
      const app = hydrate(App, { target });
      window.teardown = () => unmount(app);`}
  `,
};

const svelte = `<script>
  import { Toolbar, TabBar, GlassEffectContainer, Text } from "swiftui-web-engines/svelte";
  ${settings}
  let n = $state(0);
  let p = $derived(settings(n));
</script>
<GlassEffectContainer {...p.group}>
  <Toolbar {...p.tools}>
    <button onclick={() => n++}>Next</button>
    <Text {...p.text} class="count">{n}</Text>
  </Toolbar>
  <TabBar {...p.tabs}><Text>Home</Text></TabBar>
</GlassEffectContainer>`;

async function bundle(framework, server) {
  const resolveDir = fileURLToPath(new URL(".", import.meta.url));
  const entry = (server ? "" : 'const target = document.querySelector("main");') + apps[framework](server);
  const { outputFiles } = await build({
    stdin: { contents: entry, loader: "jsx", resolveDir },
    jsx: "automatic", bundle: true, write: false, conditions: ["svelte"],
    platform: server ? "node" : "browser", format: server ? "esm" : "iife",
    define: {
      "process.env.NODE_ENV": '"development"', __VUE_OPTIONS_API__: "true",
      __VUE_PROD_DEVTOOLS__: "false", __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "true",
    },
    plugins: [{
      name: "adapter-consumer",
      setup(builder) {
        // A data: module needs absolute URLs to load its Node framework peers.
        if (server) builder.onResolve({ filter: /^(react|react-dom|vue)(\/|$)/ },
          ({ path }) => ({ path: import.meta.resolve(path), external: true }));
        const path = fileURLToPath(new URL("Bars.svelte", import.meta.url));
        builder.onResolve({ filter: /^\.\/Bars\.svelte$/ }, () => ({ path }));
        builder.onLoad({ filter: /\.svelte$/ }, async ({ path: filename }) => {
          const source = filename === path ? svelte : await readFile(filename, "utf8");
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

let browser;
before(async () => {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = process.env.BROWSER === "firefox" ? await firefox.launch()
    : process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
});
after(async () => browser?.close());

for (const framework of Object.keys(apps)) {
  test(`${framework} hydrates semantic text and live glass bars, updates and releases them`, async t => {
    const [html, content] = await Promise.all([bundle(framework, true), bundle(framework, false)]);
    assert.match(html, /<nav[^>]*data-view="TabBar"/);
    assert.match(html, /<span[^>]*data-ui-font="title"/);
    assert.match(html, /border-radius:\s*8px/);
    assert.doesNotMatch(html, / (glass|data-glass|font|cornerStyle|cornerRadius|animationId|spacing)=/i);
    const page = await browser.newPage();
    const errors = [];
    page.setDefaultTimeout(5000);
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      if (message.type() === "error" || (message.type() === "warning" && /hydrat/i.test(message.text()))) {
        errors.push(message.text());
      }
    });
    t.after(async () => {
      await page.close();
      assert.deepEqual(errors, []);
    });
    await page.setContent(`<!doctype html><style>
      #group { gap:10px }
      #tools, #tabs { width:170px; height:52px }
    </style><main>${html}</main>`);
    await page.addScriptTag({ content });
    const next = page.getByRole("button", { name: "Next" });
    await page.waitForSelector('#group[data-ui-glass-container] #label[data-ui-rounded]');
    assert.equal(await page.locator('[data-ui-bar][data-glass="regular"]').count(), 2);
    assert.equal(await page.locator('#group[data-view="GlassEffectContainer"][data-ui-merged]').count(), 0);
    assert.equal(await page.locator('div[data-view="Toolbar"][aria-label="Playback"]').count(), 1);
    assert.equal(await page.locator('nav[aria-label="Library"]').count(), 1);
    assert.equal(await page.locator('#tabs [data-view="Text"]').evaluate(el => getComputedStyle(el).fontSize), "17px");
    assert.equal(await page.locator('.count[data-animation-id="status"]').count(), 1);
    assert.deepEqual(await page.evaluate(() => {
      const text = getComputedStyle(document.querySelector("#label"));
      const group = document.querySelector("#group");
      const size = text.fontSize;
      group.style.setProperty("--ui-font-scale", "1.5");
      return [getComputedStyle(group).columnGap, size, text.fontSize];
    }), ["10px", "28px", "42px"]);

    await next.press("Enter");
    await page.waitForSelector('#group[data-ui-merged] #tools[data-ui-bar][data-ui-corner-style="circular"]');
    assert.equal(await page.locator("#label").textContent(), "1");
    assert.equal(await page.locator("#tools").evaluate(el => getComputedStyle(el).borderTopLeftRadius), "9px");
    assert.equal(await page.locator("#group").evaluate(el => getComputedStyle(el).columnGap), "10px");
    await next.press("Enter");
    await page.waitForSelector('#group:not([data-ui-merged]) #tools:not([data-glass])[data-ui-rounded]');
    assert.equal(await page.locator('#label[data-ui-font="caption"]:not([data-ui-rounded])').count(), 1);
    assert.equal(await page.locator('#tabs[data-glass="clear"]').evaluate(el => el.style.borderRadius), "13px");
    await page.evaluate(() => {
      window.replaced = false;
      const observer = new MutationObserver(() => { window.replaced = true; });
      observer.observe(document.querySelector("#tabs"), { attributeFilter: ["data-glass"] });
    });
    await next.press("Enter");
    await page.waitForSelector('#tools[data-glass="regular"] #label[data-ui-rounded]');
    assert.equal(await next.evaluate(el => document.activeElement === el), true);
    assert.equal(await page.evaluate(() => window.replaced), false);
    await next.press("Enter");
    await page.waitForSelector('#tabs:not([data-glass])[data-ui-rounded]');
    assert.equal(await page.locator("#tabs").evaluate(el => el.style.borderRadius), "7px");

    assert.deepEqual(await page.evaluate(async () => {
      const nodes = [...document.querySelectorAll("#tools,#tabs,#group,#label")];
      await window.teardown();
      return [document.querySelector("main").childElementCount, document.querySelectorAll("style").length,
        nodes.some(el => el.matches("[data-glass],[data-ui-bar],[data-ui-merged],[data-ui-glass-container],[data-ui-rounded]"))];
    }), [0, 1, false]);
  });
}
