import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium, webkit } from "playwright";

let browser, app;
before(async () => {
  const bundle = await build({
    write: false, bundle: true, jsx: "automatic",
    stdin: {
      resolveDir: fileURLToPath(new URL("../", import.meta.url)), loader: "jsx",
      contents: `
        import { StrictMode, useState, useRef } from "react";
        import { createRoot } from "react-dom/client";
        import { flushSync } from "react-dom";
        import { NavigationStack, NavigationLink, useDismiss, useMotion, Button } from "./dist/react.js";

        function Detail({ level }) {
          const dismiss = useDismiss();
          return <>
            <h1>Page {level}</h1>
            <Button style={{ marginInlineStart: 24 }} onClick={dismiss}>Back</Button>
            {level === 1 && <NavigationLink destination={<Detail level={2}/>}>Deeper</NavigationLink>}
          </>;
        }
        function App() {
          const [offset, setOffset] = useState(0);
          const [shown, setShown] = useState(true);
          const ref = useRef(null);
          useMotion(ref, { property: "translateX", value: offset });
          window.moveToOffset = x => flushSync(() => setOffset(x));
          window.toggle = () => flushSync(() => setShown(value => !value));
          return <NavigationStack style={{height: "100vh"}}>
            <input aria-label="Search" />
            <NavigationLink destination={<Detail level={1}/>}>Open</NavigationLink>
            <NavigationLink destination="Cancelled" onClick={e => e.preventDefault()}>Cancel</NavigationLink>
            <NavigationLink id="zoom" navigationTransition="zoom" destination={<Detail level={3}/>}>
              Cover
            </NavigationLink>
            {shown && <div id="moving" style={{translate:"7px"}} ref={ref}>Move</div>}
          </NavigationStack>;
        }
        const root = createRoot(document.getElementById("app"));
        root.render(<StrictMode><App/></StrictMode>);
        window.dispose = () => root.unmount();
      `,
    },
  });
  app = bundle.outputFiles[0].text;
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
});
after(async () => { await browser?.close(); });

async function fixture(t, reducedMotion) {
  const page = await browser.newPage({ reducedMotion, viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  await page.setContent('<!doctype html><body style="margin:0"><main id="app"></main></body>');
  await page.addScriptTag({ content: app });
  await page.locator("#moving").waitFor();
  return page;
}

test("React NavigationStack handles nested pushes, dismiss, edge pop and strict mode cleanup", async t => {
  const page = await fixture(t, "reduce");
  const button = name => page.getByRole("button", { name, exact: true });
  await page.getByRole("textbox").fill("remember me");
  await button("Cancel").click();
  assert.equal(await page.locator("[data-navigation-page]").count(), 0);
  await button("Open").click();
  await button("Deeper").click();
  await page.getByText("Page 2").waitFor();
  assert.equal(await page.locator("[data-navigation-page]").count(), 2);
  await page.locator("[data-navigation-page]:not([inert])").getByRole("button", { name: "Back" }).click();
  await page.getByText("Page 2").waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "Deeper");
  await page.mouse.move(4, 300);
  await page.mouse.down();
  await page.mouse.move(300, 300, { steps: 4 });
  await page.mouse.up();
  await page.locator("[data-navigation-page]").waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "Open");
  assert.equal(await page.getByRole("textbox").inputValue(), "remember me");
  await button("Open").click();
  await page.getByText("Page 1").waitFor();
  await page.evaluate(() => window.dispose());
  assert.equal(await page.locator("#app > *").count(), 0);
});

test("React keeps a zoom destination mounted through an interrupted pop", async t => {
  const page = await fixture(t, "no-preference");
  const sample = await page.evaluate(async () => {
    const source = document.querySelector("#zoom");
    source.click();
    const opening = document.getAnimations();
    for (const effect of opening) effect.pause();
    await Promise.all(opening.map(effect => effect.ready));
    for (const effect of opening) effect.currentTime = 110;
    const detail = document.querySelector("[data-navigation-page]");
    const before = detail.getBoundingClientRect().width;
    const hasClip = getComputedStyle(detail).clipPath.startsWith("path(");
    detail.querySelector("button").click();
    const after = detail.getBoundingClientRect().width;
    const mounted = detail.textContent.includes("Page 3") && detail.isConnected && detail.inert;
    for (const effect of document.getAnimations()) effect.finish();
    return { before, after, hasClip, mounted, source: source.offsetWidth };
  });
  assert.ok(sample.before > sample.source && sample.before < 390, JSON.stringify(sample));
  assert.ok(Math.abs(sample.before - sample.after) < 0.25, JSON.stringify(sample));
  assert.ok(sample.hasClip && sample.mounted);
  await page.locator("[data-navigation-page]").waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => document.activeElement.id), "zoom");
});

test("React useMotion retargets the running spring, handles ref changes and releases inline ownership", async t => {
  const page = await fixture(t, "no-preference");
  const state = await page.evaluate(async () => {
    const node = document.getElementById("moving");
    window.moveToOffset(120);
    const animation = node.getAnimations()[0];
    animation.pause();
    await animation.ready;
    animation.currentTime = 120;
    const before = node.getBoundingClientRect().x;
    window.moveToOffset(0);
    const after = node.getBoundingClientRect().x;
    window.toggle();
    const reset = node.style.translate;
    window.moveToOffset(24);
    window.toggle();
    const mounted = document.getElementById("moving");
    const current = mounted.getBoundingClientRect().x;
    window.dispose();
    return { before, after, reset, current, end: mounted.style.translate };
  });
  assert.ok(state.before > 0 && state.before < 120);
  assert.ok(Math.abs(state.after - state.before) < 0.25, JSON.stringify(state));
  assert.equal(state.current, 24);
  assert.equal(state.reset, "7px");
  assert.equal(state.end, "7px");
});
