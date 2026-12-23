import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium, firefox, webkit } from "playwright";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { LazyVStack, stackCSS } from "../dist/react.js";

test("React LazyVStack hydrates in Strict Mode and keeps live rows in the same React tree", async t => {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const browser = process.env.BROWSER === "firefox" ? await firefox.launch()
    : process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  page.setDefaultTimeout(5000);
  const config = { style: { height: 160 }, spacing: 0, estimatedRowHeight: 40, overscan: 2,
    alignment: "leading", "aria-label": "Playlist" };
  const html = renderToString(createElement(LazyVStack, {
    ...config, items: [{ id: 0 }], itemKey: item => item.id, renderRow() { assert.fail("SSR created a row"); },
  }));
  assert.doesNotMatch(html, /items=|itemkey=|renderrow=|overscan=/i);
  const client = await build({
    stdin: {
      resolveDir: fileURLToPath(new URL(".", import.meta.url)), loader: "jsx",
      contents: `
        import { createContext, createRef, StrictMode, useContext, useEffect, useState } from "react";
        import { hydrateRoot } from "react-dom/client";
        import { LazyVStack } from "swiftui-web-engines/react";
        const context = createContext("outside");
        const ref = window.viewport = createRef();
        const items = Array.from({length: 50000}, (_, id) => ({ id }));
        window.live = 0;
        window.requested = new Set();
        function Row({item, suffix}) {
          const [count, set] = useState(0);
          useEffect(() => { live++; return () => { live--; }; }, []);
          return <button style={{ height:40 }} onClick={() => set(n => n+1)} data-id={item.id}>
            {useContext(context)} {item.id} {suffix} {count}
          </button>;
        }
        function App() {
          const [rows, change] = useState(items);
          const [suffix, rename] = useState("first");
          window.update = () => { change([{id:-1}, ...items]); rename("new"); };
          return <context.Provider value="album">
            <LazyVStack {...${JSON.stringify(config)}} ref={ref} items={rows} itemKey={t => t.id}
              renderRow={t => {
                requested.add(t.id);
                return <Row item={t} suffix={suffix}/>;
              }}/>
          </context.Provider>;
        }
        const root = hydrateRoot(document.querySelector("main"), <StrictMode><App/></StrictMode>);
        window.dispose = () => root.unmount();
      `,
    }, jsx: "automatic", bundle: true, write: false, define: { "process.env.NODE_ENV": '"development"' },
  });
  await page.setContent(`<!doctype html><style>${stackCSS}</style><main>${html}</main>`);
  await page.addScriptTag({ content: client.outputFiles[0].text });
  await page.waitForFunction(() => window.live === 6);
  assert.equal(await page.evaluate(() => requested.size), 6);
  assert.equal(await page.locator('[role="list"]').count(), 1);
  assert.equal(await page.locator('[role="listitem"]').first().getAttribute("aria-setsize"), "50000");
  await page.evaluate(() => { viewport.current.scrollTop = 40 * 25000; });
  const button = page.locator('[data-id="25000"]');
  await button.click();
  await button.focus();
  await page.evaluate(() => window.update());
  await page.getByText("album 25000 new 1").waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.dataset.id), "25000");
  assert.equal(await page.evaluate(() => viewport.current.scrollTop), 40 * 25001);
  await page.keyboard.press("End");
  await page.waitForFunction(() => document.activeElement.dataset.id === "49999");
  assert.ok(await page.evaluate(() => live <= 9 && requested.size <= 24));
  await page.evaluate(() => window.dispose());
  assert.deepEqual(await page.evaluate(() => [live, viewport.current, document.querySelector("main").childElementCount]), [0, null, 0]);
  assert.deepEqual(errors, []);
});
