import assert from "node:assert/strict";
import test from "node:test";
import { createRenderer, createSSRApp, h, nextTick, reactive, withDirectives } from "vue";
import { renderToString } from "vue/server-renderer";
import { Spring } from "../dist/spring.js";
import { VStack, HStack, LazyVStack, ZStack, Grid, Spacer, Button, stackCSS, vMotion } from "../dist/vue.js";

test("Vue renders stacks, slots and native button attributes on the server", async () => {
  const html = await renderToString(createSSRApp({
    render: () => h(VStack, {
      alignment: "leading", spacing: 14, id: "player", style: { color: "red" },
    }, () => [
      h(HStack, { spacing: 6 }, () => [
        h(Spacer, { minLength: 18 }),
        h(Button, {
          pressedScale: .93, cornerRadius: 16, disabled: true, type: "submit", "aria-label": "Pause",
        }, () => "Pause"),
      ]),
      h(ZStack, { alignment: "bottomTrailing" }),
      h(LazyVStack, { estimatedRowHeight: 52 }),
      h(Grid, { columns: 3 }),
      h(Button, {}, () => "Play"),
    ]),
  }));
  assert.match(html, /data-stack="VStack"[^>]+gap:14px;align-items:start;[^>]+color:red;[^>]+id="player"/);
  assert.match(html, /data-stack="HStack"[^>]+flex-direction:row;gap:6px/);
  assert.match(html, /data-stack="Spacer"[^>]+flex-basis:18px/);
  assert.match(html, /data-stack="ZStack"[^>]+align-items:end;justify-items:end/);
  assert.match(html, /data-stack="LazyVStack"[^>]+--ui-row-height:52px/);
  assert.match(html, /data-stack="Grid"[^>]+grid-template-columns:repeat\(3,/);
  assert.match(html, /<button type="submit"[^>]+border-radius:16px;[^>]+disabled aria-label="Pause">Pause/);
  assert.match(html, /<button type="button"[^>]+border-radius:var\(--ui-button-radius,12px\);[^>]+>Play/);
  assert.doesNotMatch(html, / (spacing|alignment|cornerRadius|pressedScale|columns)=/i);
  assert.match(stackCSS, /ZStack/);
});

test("v-motion handles deep reactive spring targets, interruption, channel changes and unmount", async () => {
  const css = new Map([["translate", "20% 4px"]]);
  const effects = [];
  const el = {
    ownerDocument: { defaultView: null },
    style: {
      getPropertyValue: name => css.get(name) ?? "",
      getPropertyPriority: () => "",
      setProperty: (name, value) => css.set(name, value),
    },
    animate(frames) {
      const effect = { frames, currentTime: 50, cancel() { this.cancelled = true; } };
      effects.push(effect);
      return effect;
    },
  };
  // Use Vue's renderer to exercise its directive lifecycle and scheduler without a browser.
  const renderer = createRenderer({
    createElement: () => el, insert() {}, remove() {}, parentNode() {}, nextSibling() {},
  });
  const target = reactive({ value: 0, property: "translateX", spring: Spring.snappy() });
  const app = renderer.createApp({
    render: () => withDirectives(h("div"), [[vMotion, target]]),
  });
  app.mount({});
  assert.equal(css.get("translate"), "0px 0px");
  assert.equal(effects.length, 0);
  target.value = 120;
  await nextTick();
  assert.equal(css.get("translate"), "120px 0px");
  target.value = 0;
  await nextTick();
  assert.ok(effects[0].cancelled);
  assert.ok(parseFloat(effects[1].frames[0].translate) > 0);
  target.property = "opacity";
  target.accessibilityReduceMotion = true;
  await nextTick();
  assert.ok(effects[1].cancelled);
  assert.equal(css.get("translate"), "20% 4px");
  target.value = .5;
  await nextTick();
  assert.equal(css.get("opacity"), "0.5");
  assert.equal(effects.length, 2);
  app.unmount();
  assert.equal(css.get("opacity"), "");
});
