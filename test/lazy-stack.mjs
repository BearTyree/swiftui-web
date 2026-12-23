import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium, firefox, webkit } from "playwright";

let browser;
before(async () => {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = process.env.BROWSER === "firefox" ? await firefox.launch()
    : process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
});
after(async () => browser?.close());

async function fixture(t) {
  const page = await browser.newPage();
  t.after(() => page.close());
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.route("http://fixture.test/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/") return route.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" });
    if (!/^\/dist\/[\w-]+\.js$/.test(path)) return route.abort();
    return route.fulfill({ contentType: "text/javascript", path: fileURLToPath(new URL(".." + path, import.meta.url)) });
  });
  await page.goto("http://fixture.test/");
  await page.evaluate(async () => {
    window.ui = await import("/dist/index.js");
    window.settle = () => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    window.host = ui.ScrollView({ style: "height:200px;width:300px" });
    document.body.append(host);
    window.row = id => host.querySelector('[data-row="' + id + '"]');
    window.topOf = id => row(id).getBoundingClientRect().top - host.getBoundingClientRect().top;
  });
  return page;
}

test("100,000 items create a bounded set of live views, even on a deep jump or native scroll", async t => {
  const page = await fixture(t);
  const state = await page.evaluate(async () => {
    const items = Array.from({ length: 100_000 }, (_, i) => i);
    let created = 0, disposed = 0, keys = 0;
    host.style.setProperty("overflow-y", "hidden", "important");
    const stack = ui.attachLazyVStack(host, {
      items, key: id => { keys++; return id; }, estimatedRowHeight: 38, spacing: 2, overscan: 2,
      renderRow(id) {
        created++;
        const element = ui.Button({ "data-row": id, style: "display:block;height:38px" }, String(id));
        return { element, dispose() { disposed++; } };
      },
    });
    const initial = created;
    const height = host.scrollHeight;
    const jumped = stack.scrollTo(81_000, "start") && topOf(81_000) === 0;
    const pos = row(81_000).parentElement;
    const metadata = [pos.getAttribute("role"), pos.getAttribute("aria-posinset"), pos.getAttribute("aria-setsize")];
    const retained = row(81_001);
    host.scrollTop += 80;
    await settle();
    const same = row(81_001) === retained;
    host.scrollTop = 50_000 * 40;
    await settle();
    const native = topOf(50_000);
    const count = host.querySelectorAll("button").length;
    const alive = created - disposed;
    stack.dispose();
    stack.dispose();
    await settle();
    return { initial, created, keys, height, jumped, metadata, same, native, count, alive, disposed,
      disposedAll: !host.childElementCount && !host.hasAttribute("tabindex") && host.style.overflowY === "hidden" &&
        host.style.getPropertyPriority("overflow-y") === "important" && !stack.focus(4) };
  });
  assert.ok(state.initial === 7 && state.created <= 30 && state.count === 9, JSON.stringify(state));
  assert.equal(state.keys, 100_000);
  assert.equal(state.height, 3_999_998);
  assert.equal(state.jumped && state.same && state.disposedAll, true);
  assert.deepEqual(state.metadata, ["listitem", "81001", "100000"]);
  assert.equal(state.native, 0);
  assert.equal(state.alive, state.count);
  assert.equal(state.created, state.disposed);
});

test("variable rows anchor the visible key through resizing, insertion, moves and replacement", async t => {
  const page = await fixture(t);
  const state = await page.evaluate(async () => {
    const items = Array.from({ length: 5000 }, (_, id) => ({ id, height: 20 + (id % 4) * 10 }));
    const stack = ui.attachLazyVStack(host, {
      items, key: item => item.id, spacing: 4,
      renderRow: ({ id, height }) => ui.Group({ "data-row": id, style: "height:" + height + "px" }),
    });
    stack.scrollTo(2500, "center");
    const center = topOf(2500);
    stack.scrollTo(2500, "start");
    host.scrollTop += 7;
    await settle();
    const target = row(2500);
    const before = topOf(2500);
    const old = host.scrollTop;
    row(2499).style.height = "125px";
    await settle();
    const delta = host.scrollTop - old;
    const after = topOf(2500);
    const next = [items[4999], ...items.slice(0, -1)];
    stack.setItems(next);
    const moved = topOf(2500);
    const retained = row(2500) === target;
    next[2501] = { id: 2500, height: 65 };
    stack.setItems(next);
    const updated = target !== row(2500) && row(2500).offsetHeight === 65;
    let duplicate = false;
    try { stack.setItems([items[0], items[0]]); } catch (e) { duplicate = e instanceof RangeError; }
    const stillMounted = topOf(2500);
    stack.scrollTo(4001, "end");
    const end = topOf(4001) + row(4001).offsetHeight;
    stack.setItems([]);
    const empty = !row(4001) && !stack.scrollTo(4001) && host.scrollTop === 0;
    stack.dispose();
    return { center, before, after, delta, moved, retained, updated, duplicate, stillMounted, end, empty };
  });
  assert.deepEqual(state, { center: 90, before: -7, after: -7, delta: 75, moved: -7,
    retained: true, updated: true, duplicate: true, stillMounted: -7, end: 200, empty: true });
});

test("focus pins one row, crosses window boundaries and leaves text editing alone", async t => {
  const page = await fixture(t);
  await page.evaluate(async () => {
    window.items = Array.from({ length: 1000 }, (_, id) => ({ id }));
    window.stack = ui.attachLazyVStack(host, {
      items, key: item => item.id, estimatedRowHeight: 40, spacing: 0, overscan: 0,
      renderRow: ({ id }) => {
        const props = { "data-row": id, style: "display:block;box-sizing:border-box;height:40px" };
        return id === 2 ? ui.TextField(props) : ui.Button(props, String(id));
      },
    });
    stack.focus(400);
    host.scrollTop = 32_000;
    await settle();
  });
  const focused = () => page.evaluate(() => document.activeElement.dataset.row);
  assert.equal(await focused(), "400");
  assert.ok(await page.getByRole("listitem").count() === 6);
  await page.keyboard.press("ArrowDown");
  assert.equal(await focused(), "401");
  await page.keyboard.press("End");
  assert.equal(await focused(), "999");
  await page.keyboard.press("ArrowUp");
  assert.equal(await focused(), "998");
  await page.keyboard.press("Home");
  assert.equal(await focused(), "0");
  await page.evaluate(() => {
    stack.setItems([{ id: 1001 }, ...items]);
    stack.setItems([{ id: 0 }, ...items.slice(1)]);
  });
  assert.equal(await focused(), "0");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  assert.equal(await focused(), "2");
  await page.keyboard.press("End");
  assert.equal(await focused(), "2");
  assert.equal(await page.evaluate(() => {
    stack.setItems([]);
    stack.dispose();
    return document.activeElement === host || document.activeElement === document.body;
  }), true);
});

test("late mounted bindings release offscreen and on disposal inside a nested shadow scroller", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const root = document.body.attachShadow({ mode: "open" });
    const outer = ui.ScrollView({ style: "height:120px" }, ui.Group({ style: "height:500px" }), host);
    const screen = ui.mountView(root, outer);
    outer.scrollTop = 510;
    const state = new ui.State("initial");
    const stack = ui.attachLazyVStack(host, {
      items: Array.from({ length: 1000 }, (_, i) => i), key: id => id,
      renderRow: id => ui.TextField({ "data-row": id, style: "height:44px" }, state),
    });
    await settle();
    const first = row(0);
    stack.focus(988);
    await settle();
    state.wrappedValue = "updated";
    const last = row(988);
    const activated = first.value === "initial" && last.value === "updated" && root.activeElement === last;
    const outerTop = outer.scrollTop;
    stack.dispose();
    await settle();
    state.wrappedValue = "released";
    screen.dispose();
    return { activated, outerTop, released: last.value === "updated", remaining: root.childElementCount };
  });
  assert.deepEqual(result, { activated: true, outerTop: 510, released: true, remaining: 0 });
});

test("a hidden stack waits for layout, and initial factory failures restore the empty viewport", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    let created = 0, cleaned = 0;
    const options = {
      items: [1, 2, 3], key: id => id,
      renderRow(id) {
        created++;
        if (id === 2) throw new Error("broken row");
        return { element: ui.Text(id), dispose() { cleaned++; } };
      },
    };
    let failed = false;
    try { ui.attachLazyVStack(host, options); } catch (error) { failed = error.message === "broken row"; }
    const clean = !host.childElementCount && !host.hasAttribute("tabindex") && cleaned === created - 1;
    host.hidden = true;
    created = 0;
    const stack = ui.attachLazyVStack(host, { ...options, items: [1, 3] });
    const delayed = created === 0;
    host.hidden = false;
    await settle();
    stack.dispose();
    return { failed, clean, delayed, created };
  });
  assert.deepEqual(result, { failed: true, clean: true, delayed: true, created: 2 });
});

test("a nested LazyVStack sets up initial descendants and releases bindings when removed", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    let created = 0, disposed = 0;
    const state = new ui.State("bound");
    const list = ui.LazyVStack({
      items: Array.from({ length: 3000 }, (_, i) => i), key: id => id,
      renderRow() {
        created++;
        return { element: ui.TextField({ style: "display:block;height:44px" }, state), dispose() { disposed++; } };
      },
    }, { style: "height:220px" });
    const before = created;
    const screen = ui.mountView(document.body, ui.Group({}, list));
    await settle();
    const input = list.querySelector("input");
    const initial = input.value;
    list.remove();
    await settle();
    state.wrappedValue = "after removal";
    const final = input.value;
    screen.dispose();
    return { before, initial, final, bounded: created < 14, cleaned: disposed === created };
  });
  assert.deepEqual(result, { before: 0, initial: "bound", final: "bound", bounded: true, cleaned: true });
});

test("React portals keep context, align asynchronously and transfer focus to the committed control", async t => {
  const page = await fixture(t);
  const bundle = await build({
    stdin: {
      resolveDir: fileURLToPath(new URL(".", import.meta.url)), loader: "jsx",
      contents: `
        import { createContext, StrictMode, useContext, useLayoutEffect, useRef, useState } from "react";
        import { createRoot } from "react-dom/client";
        import { createPortal } from "react-dom";
        import { attachLazyVStack } from "swiftui-web-engines/lazy-stack";
        const Label = createContext("outside");
        const items = Array.from({length: 50_000}, (_, i) => i);
        window.mountedRows = 0;
        function Row({ id }) {
          const label = useContext(Label);
          return <button data-row={id} style={{display:"block",height:id%3 ? 52 : 120}}>{label}</button>;
        }
        function App() {
          const host = useRef(null);
          const [portals, setPortals] = useState([]);
          useLayoutEffect(() => {
            window.stack = attachLazyVStack(host.current, {
              items, key: id => id,
              renderRow(id) {
                const element = document.createElement("div");
                const portal = createPortal(<Row id={id}/>, element, id);
                setPortals(old => [...old, portal]);
                mountedRows++;
                return { element, dispose() {
                  mountedRows--;
                  setPortals(old => old.filter(p => p !== portal));
                }};
              },
            });
            return stack.dispose;
          }, []);
          return <Label.Provider value="inside">
            <div ref={host} style={{height:200}}/>{portals}
          </Label.Provider>;
        }
        window.app = createRoot(host);
        app.render(<StrictMode><App/></StrictMode>);
      `,
    },
    jsx: "automatic", bundle: true, write: false, platform: "browser",
    define: { "process.env.NODE_ENV": '"development"' },
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.waitForFunction(() => row(0)?.textContent === "inside");
  await page.evaluate(() => stack.scrollTo(42_000, "center"));
  await page.waitForFunction(() => row(42_000) && Math.abs(topOf(42_000) - 40) < 1);
  await page.evaluate(() => stack.focus(21_000));
  await page.waitForFunction(() => document.activeElement === row(21_000) &&
    topOf(21_000) >= 0 && topOf(21_000) <= 80);
  const counts = await page.evaluate(() => {
    const before = mountedRows;
    app.unmount();
    return [before, mountedRows];
  });
  assert.ok(counts[0] > 0 && counts[0] < 16);
  assert.equal(counts[1], 0);
});

test("a data-driven stack fills its centered parent and still honors author widths", async t => {
  const page = await fixture(t);
  const sizes = await page.evaluate(async () => {
    const { LazyVStack, VStack, Text, mountView } = ui;
    const rows = LazyVStack({
      items:Array.from({length:50000},(_,i)=>i), key:i=>i, estimatedRowHeight:44,
      renderRow:i=>Text({style:"display:block;height:44px"},i),
    },{ style:"height:160px", class:"window" });
    const parent = VStack({style:"width:260px"}, rows);
    const screen = mountView(document.body,parent);
    await settle();
    const width = rows.clientWidth;
    rows.scrollTop = rows.scrollHeight;
    await settle();
    const reached = rows.textContent.includes("49999");
    const override = document.createElement("style");
    override.textContent = ".window{width:178px}";
    document.head.append(override);
    await settle();
    const narrowed = rows.clientWidth;
    screen.dispose();
    return {width, reached, narrowed, released:!rows.hasAttribute("data-ui-lazy-viewport")};
  });
  assert.deepEqual(sizes,{width:260,reached:true,narrowed:178,released:true});
});
