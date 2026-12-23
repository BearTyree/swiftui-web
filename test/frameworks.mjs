import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium, firefox, webkit } from "playwright";
import { compile } from "svelte/compiler";

// Bundle the package through the same public entry points and framework
// runtimes as a consuming app. No framework globals or mocked DOM bindings.
const apps = {
  react: `
    import { StrictMode, useRef, useState } from "react";
    import { createRoot } from "react-dom/client";
    import { Button, HStack, VStack, useGlassEffect, useMotion } from "swiftui-web-engines/react";
    function Counter() {
      const [count, setCount] = useState(0);
      const ref = useRef(null);
      useGlassEffect(ref, count ? { radius: 13, interactive: count > 1 } : undefined);
      useMotion(ref, { property: "translateX", value: count * 20 });
      return <VStack spacing={12} alignment="leading">
        <span>Count</span>
        <HStack spacing={8 + count} cornerRadius={9 + count} cornerStyle={count === 1 ? "circular" : "continuous"}>
          <Button className={count === 1 ? "custom" : ""} pressedScale={0.86} onClick={() => setCount(n => n + 1)}>Add</Button>
          <output ref={ref}><span>{count}</span></output>
        </HStack>
        <Button id="square" cornerRadius={0}>Square</Button>
      </VStack>;
    }
    const root = createRoot(target);
    root.render(<StrictMode><Counter /></StrictMode>);
    window.teardown = () => root.unmount();
  `,
  vue: `
    import { createApp, h, ref, withDirectives } from "vue";
    import { Button, HStack, VStack, vGlassEffect, vMotion } from "swiftui-web-engines/vue";
    const app = createApp({
      setup() {
        const count = ref(0);
        return () => h(VStack, { spacing: 12, alignment: "leading" }, () => [
          h("span", "Count"),
          h(HStack, { spacing: 8 + count.value, cornerRadius: 9 + count.value, cornerStyle: count.value === 1 ? "circular" : "continuous" }, () => [
            h(Button, { class: count.value === 1 ? "custom" : "", pressedScale: 0.86, onClick: () => count.value++ }, () => "Add"),
            withDirectives(h("output", [h("span", count.value)]), [
              [vGlassEffect, count.value ? { radius: 13, interactive: count.value > 1 } : undefined],
              [vMotion, { property: "translateX", value: count.value * 20 }],
            ]),
          ]),
          h(Button, { id: "square", cornerRadius: 0 }, () => "Square"),
        ]);
      }
    });
    app.mount(target);
    window.teardown = () => app.unmount();
  `,
  svelte: `
    import { mount, unmount } from "svelte";
    import Counter from "./Counter.svelte";
    const app = mount(Counter, { target });
    window.teardown = () => unmount(app);
  `,
};

const counter = `<script>
  import { Button, HStack, VStack, glassEffect, motion } from "swiftui-web-engines/svelte";
  let count = $state(0);
</script>
<VStack spacing={12} alignment="leading">
  <span>Count</span>
  <HStack spacing={8 + count} cornerRadius={9 + count} cornerStyle={count === 1 ? "circular" : "continuous"}>
    <Button class={count === 1 ? "custom" : ""} pressedScale={0.86} onclick={() => count++}>Add</Button>
    <output use:glassEffect={count ? { radius: 13, interactive: count > 1 } : undefined}
            use:motion={{ property: "translateX", value: count * 20 }}><span>{count}</span></output>
  </HStack>
  <Button id="square" cornerRadius={0}>Square</Button>
</VStack>`;

const resolveDir = fileURLToPath(new URL(".", import.meta.url));
const sveltePlugin = {
  name: "svelte",
  setup(builder) {
    const path = fileURLToPath(new URL("Counter.svelte", import.meta.url));
    builder.onResolve({ filter: /^\.\/Counter\.svelte$/ }, () => ({ path }));
    builder.onLoad({ filter: /\.svelte$/ }, async ({ path: filename }) => {
      const source = filename === path ? counter : await readFile(filename, "utf8");
      return { contents: compile(source, { filename, generate: "client" }).js.code };
    });
  },
};

async function bundle(framework) {
  const contents = `
    import { stackCSS } from "swiftui-web-engines/${framework}";
    document.querySelector("style").textContent = stackCSS;
    const target = document.querySelector("main");
    ${apps[framework]}
  `;
  const result = await build({
    stdin: { contents, resolveDir, loader: "jsx" },
    jsx: "automatic", bundle: true, write: false, platform: "browser",
    conditions: ["svelte"], plugins: [sveltePlugin],
    define: {
      "process.env.NODE_ENV": '"development"',
      __VUE_OPTIONS_API__: "true",
      __VUE_PROD_DEVTOOLS__: "false",
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false",
    },
  });
  return result.outputFiles[0].text;
}

let browser;
before(async () => {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = process.env.BROWSER === "firefox" ? await firefox.launch()
    : process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
  console.log(browser.browserType().name(), browser.version());
});
after(async () => browser?.close());

for (const framework of Object.keys(apps)) {
  test(`${framework} consumer mounts stacks, refracts artwork, handles input, moves and releases bindings`, async t => {
    const content = await bundle(framework);
    const page = await browser.newPage({ reducedMotion: "no-preference" });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      if (message.type() === "error") errors.push(message.text());
    });
    t.after(async () => {
      await page.close();
      assert.deepEqual(errors, []);
    });
    page.setDefaultTimeout(5000);
    await page.setContent(`<!doctype html><style></style>
      <style>[data-stack="VStack"] { border-radius: 7px; background: #fff1 }
      [data-stack="HStack"] { background: #0001 }
      .custom, #square { border-radius: 5px }
      output { width:144px; height:48px } img { position:absolute } main { position:relative }</style>
      <img alt=""><main></main>`);
    await page.addScriptTag({ content });

    const button = page.getByRole("button", { name: "Add" });
    await button.waitFor();
    async function checkCorners(count) {
      await page.waitForFunction(n => {
        const stack = getComputedStyle(document.querySelector('[data-stack="VStack"]'));
        const row = getComputedStyle(document.querySelector('[data-stack="HStack"]'));
        const add = getComputedStyle(document.querySelector("button"));
        const continuous = style => style.clipPath.startsWith("path(") && style.clipPath.match(/C/g)?.length >= 12;
        return continuous(stack) && row.borderTopLeftRadius === (9 + n) + "px" &&
          continuous(row) === (n !== 1) && continuous(add) && add.borderTopLeftRadius === (n === 1 ? "5px" : "12px") &&
          getComputedStyle(document.querySelector("#square")).clipPath === "none";
      }, count);
      assert.equal(await page.locator("[cornerstyle],[cornerradius]").count(), 0);
    }
    await checkCorners(0);
    // An application style can override a prop and change size without a render.
    const square = page.locator("#square");
    await square.evaluate(node => { node.style.borderRadius = "6px"; });
    await page.waitForFunction(() => getComputedStyle(document.querySelector("#square")).clipPath.startsWith("path("));
    const originalPath = await square.evaluate(node => getComputedStyle(node).clipPath);
    await square.evaluate(node => { node.style.width = "160px"; });
    await page.waitForFunction(original => {
      const path = getComputedStyle(document.querySelector("#square")).clipPath;
      return path.startsWith("path(") && path !== original;
    }, originalPath);
    await square.evaluate(node => { node.style.borderRadius = "0"; });
    await checkCorners(0);
    assert.deepEqual(await page.evaluate(() => {
      const label = document.querySelector("span").getBoundingClientRect();
      const row = document.querySelector('[data-stack="HStack"]').getBoundingClientRect();
      const action = document.querySelector("button");
      const output = document.querySelector("output").getBoundingClientRect();
      return [action.type, row.top - label.bottom, output.left - action.getBoundingClientRect().right];
    }), ["button", 12, 8]);

    // Place a real two-color PNG behind a mounted control. A flat blur can
    // soften the boundary, but only refraction reverses the color order at the rim.
    await page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 400;
      canvas.height = 48;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "blue";
      ctx.fillRect(0, 0, 400, 48);
      ctx.fillStyle = "red";
      ctx.fillRect(0, 0, 400, 17);
      const image = document.querySelector("img");
      image.style.top = document.querySelector("output").getBoundingClientRect().top + "px";
      image.src = canvas.toDataURL();
      await image.decode();
    });
    async function checkGlass(radius) {
      await page.waitForFunction(radius => {
        const control = document.querySelector("output");
        const canvas = control.querySelector("canvas[data-view=ArtworkBackdrop]");
        if (!canvas || canvas.hidden || !control.hasAttribute("data-glass") ||
            control.style.borderRadius !== radius) return false;
        const ctx = canvas.getContext("2d");
        function blueMinusRed(y) {
          const [red,,blue] = ctx.getImageData(72, y, 1, 1).data;
          return blue - red;
        }
        return blueMinusRed(1) > 50 && blueMinusRed(8) < -50 && blueMinusRed(24) > 50;
      }, radius);
      assert.equal(await page.locator("output canvas").count(), 1);
    }
    await checkGlass("");

    async function press() {
      await button.hover();
      await page.mouse.down();
      await page.waitForFunction(() => parseFloat(getComputedStyle(document.querySelector("button")).scale) < 0.9);
    }
    async function checkCount(count) {
      await page.waitForFunction(n => {
        const output = document.querySelector("output");
        return output.textContent === String(n) && output.getAnimations().length === 0 &&
          parseFloat(getComputedStyle(output).translate) === n * 20 &&
          getComputedStyle(output.parentElement).gap === (8 + n) + "px";
      }, count);
    }
    await press();
    await page.mouse.up();
    await checkCount(1);
    await checkGlass("13px");
    await checkCorners(1);
    const output = page.locator("output");
    await output.hover();
    assert.equal(await output.evaluate(async node => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return node.querySelector("[data-view=GlassSurface]").style.getPropertyValue("--ui-glass-light");
    }), "");
    await button.press("Enter");
    await checkCount(2);
    // Only the interaction option changed, so stale option comparisons
    // would leave this surface without its pointer illumination.
    await checkGlass("13px");
    await output.hover();
    await page.waitForFunction(() => document.querySelector("output [data-view=GlassSurface]")
      .style.getPropertyValue("--ui-glass-light"));
    // The painted curve stays intact during keyboard focus.
    await checkCorners(2);
    assert.equal(await button.evaluate(element => element.ownerDocument.activeElement === element), true);
    // A WebKit pointer press can blur a keyboard-focused button, which
    // cancels active pressure. Finish the keyboard interaction first.
    await button.evaluate(element => element.blur());
    await page.waitForFunction(() => getComputedStyle(document.querySelector("button")).clipPath.startsWith("path("));

    // Destruction during an active gesture must also release styles on
    // detached nodes. Merely asserting an empty root would miss leaked effects.
    await press();
    assert.deepEqual(await page.evaluate(async () => {
      const action = document.querySelector("button");
      const output = document.querySelector("output");
      const corners = [...document.querySelectorAll("button,[data-stack]")];
      await window.teardown();
      return [document.querySelector("main").childElementCount,
        corners.some(el => el.hasAttribute("data-ui-rounded") || el.style.cssText.includes("path(")),
        action.style.scale, output.style.translate, action.getAnimations().length,
        output.hasAttribute("data-glass"), output.style.borderRadius, output.querySelectorAll("canvas").length];
    }), [0, false, "", "", 0, false, "", 0]);
    await page.mouse.up();
  });
}
