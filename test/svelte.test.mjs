import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { build } from "esbuild";
import { createRawSnippet } from "svelte";
import { compile } from "svelte/compiler";
import { render } from "svelte/server";
import { motion } from "../adapters/svelte/motion.js";

// Compile the same barrel a SvelteKit consumer sees. No browser globals or DOM in this process.
async function serverComponents() {
  const { outputFiles } = await build({
    entryPoints: ["adapters/svelte/index.js"],
    bundle: true, platform: "node", format: "esm", write: false,
    plugins: [{
      name: "svelte-ssr",
      setup(builder) {
        builder.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
          const source = await readFile(path, "utf8");
          const { js, warnings } = compile(source, { filename: path, generate: "server" });
          assert.deepEqual(warnings, []);
          return { contents: js.code };
        });
      },
    }],
  });
  return import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
}

test("Svelte 5 stacks and buttons render native HTML without mounting browser bindings", async () => {
  const ui = await serverComponents();
  const children = createRawSnippet(() => ({ render: () => "<span>Play</span>" }));
  assert.match(ui.stackCSS, /grid-area/);
  for (const [kind, expected] of [
    ["VStack", "flex-direction:column"], ["HStack", "flex-direction:row"],
    ["ZStack", "justify-items:start"], ["Grid", "repeat(3, minmax(0, 1fr))"],
    ["LazyVStack", "--ui-row-height:50px"], ["Spacer", "flex-basis:10px"],
  ]) {
    const { body } = render(ui[kind], { props: {
      alignment: "leading", spacing: 4, columns: 3, estimatedRowHeight: 50, minLength: 10,
      style: "color:purple", class: "track", id: "row", dir: "rtl", children,
    } });
    assert.ok(body.includes(expected), body);
    assert.ok(body.includes('data-stack="' + kind + '"'));
    assert.match(body, /class="track"/);
    assert.match(body, /dir="rtl"/);
    assert.match(body, /color:purple/);
    assert.match(body, /<span>Play<\/span>/);
    assert.doesNotMatch(body, / (alignment|spacing|columns|estimatedRowHeight|minLength|kind)=/i);
  }
  const { body } = render(ui.Button, { props: { children, pressedScale: 0.95, disabled: true } });
  assert.match(body, /<button[^>]* disabled/);
  assert.match(body, /type="button"/);
  assert.match(body, /border-radius:var\(--ui-button-radius,12px\)/);
  assert.match(body, /<span>Play<\/span>/);
  assert.doesNotMatch(body, /pressedScale/i);
  const custom = render(ui.Button, { props: { type: "submit", cornerRadius: 18, style: "margin:0" } });
  assert.match(custom.body, /type="submit"/);
  assert.match(custom.body, /border-radius:18px;margin:0/);
  assert.doesNotMatch(custom.body, /cornerRadius/i);
});

test("Svelte motion retargets in-place state, switches channels and restores styles", () => {
  const values = new Map([["translate", "2px 4px"]]);
  const element = {
    ownerDocument: {},
    style: {
      getPropertyValue: name => values.get(name) ?? "",
      getPropertyPriority: () => "",
      setProperty: (name, value) => values.set(name, value),
    },
  };
  const state = { property: "translateX", value: 10, accessibilityReduceMotion: true };
  const action = motion(element, state);
  assert.equal(values.get("translate"), "10px 0px");
  state.value = -8;
  action.update(state);
  assert.equal(values.get("translate"), "-8px 0px");
  state.property = "translateY";
  action.update(state);
  assert.equal(values.get("translate"), "0px -8px");
  action.update({ property: "scale", value: 1.1 });
  assert.equal(values.get("translate"), "2px 4px");
  assert.equal(values.get("scale"), "1.1");
  action.destroy();
  assert.equal(values.get("scale"), "");
});
