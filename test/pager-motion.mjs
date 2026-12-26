import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright";

async function fixture(t, body) {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const browser = process.env.BROWSER === "firefox" ? await firefox.launch()
    : process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
  t.after(() => browser.close());
  const page = await browser.newPage({ reducedMotion: "no-preference" });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("http://fixture.test/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/") return route.fulfill({ contentType: "text/html", body: `<!doctype html>${body}` });
    if (!/^\/dist\/[\w-]+\.js$/.test(path)) return route.abort();
    return route.fulfill({ contentType: "text/javascript", path: fileURLToPath(new URL(".." + path, import.meta.url)) });
  });
  await page.goto("http://fixture.test/");
  return { page, errors };
}

test("a flick can reverse mid-spring and keyboard paging honors reduced motion", async t => {
  const { page, errors } = await fixture(t, `
      <style>
        body { margin: 0 }
        main { width: 400px; overflow: hidden; touch-action: pan-y pinch-zoom; user-select: none }
        section { display: flex; position: relative; left: -100%; pointer-events: none }
        span { flex: none; width: 100%; height: 100px }
      </style>
      <main><section><span>-1</span><span>0</span><span>1</span></section></main>
      <button>Next</button>`);
  await page.evaluate(async () => {
    const { attachPagerMotion, attachPaging } = await import("/dist/index.js");
    const view = document.querySelector("main"), track = document.querySelector("section");
    window.pager = attachPagerMotion(track, {
      onStep(direction) {
        if (direction === 1) track.append(track.firstElementChild);
        else track.prepend(track.lastElementChild);
      },
    });
    window.input = attachPaging(view, pager);
    document.querySelector("button").onclick = () => pager.step(1);
    // Use real pointer capture and a deterministic 45 px / 40 ms release.
    // The travel alone falls short of the 100 px threshold.
    view.addEventListener("pointerdown", event => {
      const up = new PointerEvent("pointerup", {
        pointerId: event.pointerId, pointerType: event.pointerType, isPrimary: true,
        clientX: event.clientX - 45, clientY: event.clientY,
      });
      Object.defineProperty(up, "timeStamp", { value: event.timeStamp + 40 });
      view.dispatchEvent(up);
    }, { once: true });
    // Pause on release so the driver can inspect the spring before it finishes.
    view.addEventListener("pointerup", () => track.getAnimations()[0]?.pause());
  });

  const center = page.locator("span:nth-child(2)");
  const left = () => center.evaluate(el => el.getBoundingClientRect().left);
  const seek = time => page.locator("section").evaluate(async (track, time) => {
    const [animation] = track.getAnimations();
    await animation.ready;
    animation.currentTime = time;
  }, time);
  await page.mouse.click(200, 50);
  assert.equal(await center.textContent(), "1");
  await seek(140);
  const paused = await left();
  assert.ok(paused > 10 && paused < 250, "page is partway through a turn");

  await page.mouse.down();
  await page.mouse.move(330, 50);
  assert.ok(Math.abs(await left() - paused - 130) < 0.2, "pickup preserves the displayed offset");
  assert.equal(await page.evaluate(() => pager.isAnimating), false);
  const previous = await page.locator("span:first-child").evaluate(el => el.getBoundingClientRect().left);
  await page.mouse.up();
  assert.equal(await center.textContent(), "0");
  await seek(0);
  assert.ok(Math.abs(await left() - previous) < 0.2, "recycling keeps the selected tile in place");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => !pager.isAnimating);
  assert.equal(await left(), 0);
  await page.getByRole("button").press("Enter");
  assert.equal(await center.textContent(), "1");
  assert.equal(await left(), 0);
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
  assert.equal(await page.evaluate(() => {
    input.dispose();
    pager.dispose();
    return document.querySelector("section").style.translate;
  }), "");
  assert.deepEqual(errors, []);
});

test("vertical paging settles on uneven rows without capturing horizontal scrolling", async t => {
  const { page, errors } = await fixture(t, `
    <main style="height:200px; width:400px; overflow:auto">
      <button style="display:block; height:680px; width:600px">Card</button>
    </main>`);
  await page.evaluate(async () => {
    const { attachScrollPager } = await import("/dist/index.js");
    window.view = document.querySelector("main");
    window.changes = [];
    window.pager = attachScrollPager(view, {
      offsets: [0, 200, 480],
      onChange: page => changes.push(page),
    });
    window.reduce = matchMedia("(prefers-reduced-motion: reduce)");
    changes.length = 0;
  });
  await page.mouse.move(100, 80);
  await page.mouse.wheel(90, 0);
  await page.waitForFunction(() => view.scrollLeft > 0);
  assert.equal(await page.evaluate(() => view.scrollTop), 0);

  // Native wheel events on descendants keep their exact travel. A short
  // movement settles back at the top instead of forcing a page change.
  await page.evaluate(() => {
    window.samples = [];
    view.addEventListener("scroll", () => samples.push(view.scrollTop));
    view.addEventListener("wheel", event => { window.prevented = event.defaultPrevented; });
  });
  await page.mouse.wheel(0, 25);
  await page.waitForFunction(() => samples.length && view.scrollTop === 0 && !pager.isAnimating);
  assert.equal(await page.evaluate(() => prevented), false);
  assert.ok(await page.evaluate(() => Math.max(...samples) > 0 && Math.max(...samples) < 100));

  // The button fills the viewport. The momentum tail belongs to the same turn.
  for (const dy of [120, 75, 35, 8]) await page.mouse.wheel(0, dy);
  await page.waitForFunction(() => view.scrollTop === 200 && !pager.isAnimating);
  assert.deepEqual(await page.evaluate(() => changes), [1]);

  await page.evaluate(() => pager.goTo(2));
  await page.waitForFunction(() => {
    if (!(view.scrollTop > 200 && view.scrollTop < 480 && pager.isAnimating)) return false;
    pager.goTo(0);
    return true;
  });
  await page.waitForFunction(() => view.scrollTop === 0 && !pager.isAnimating);
  await page.evaluate(() => { view.scrollTop = 415; });
  await page.waitForFunction(() => view.scrollTop === 480 && !pager.isAnimating && pager.page === 2);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => reduce.matches);
  assert.deepEqual(await page.evaluate(() => {
    pager.goTo(1);
    const result = [view.scrollTop, pager.isAnimating];
    pager.dispose();
    const wheel = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 120 });
    return [...result, view.querySelector("button").dispatchEvent(wheel)];
  }), [200, false, true]);
  assert.deepEqual(errors, []);
});

test("a wheel reversal over the ScrollView interrupts a running snap", async t => {
  const { page, errors } = await fixture(t, `
    <main style="height:200px; overflow:auto"><div style="height:1200px"></div></main>`);
  await page.evaluate(async () => {
    const { attachScrollPager } = await import("/dist/index.js");
    window.view = document.querySelector("main");
    window.pager = attachScrollPager(view, {
      offsets: [0, 160, 500, 1000],
      onUpdate: () => {
        if (window.reversed || view.scrollTop <= 120) return;
        // WebKit can lose a wheel delta in the same frame as a spring write.
        // Send it on that exact frame, with no browser default scroll.
        window.reversed = true;
        const y = view.scrollTop;
        view.firstElementChild.dispatchEvent(
          new WheelEvent("wheel", { deltaY: -120, bubbles: true, cancelable: true }),
        );
        window.travel = view.scrollTop - y;
      },
    });
    view.scrollTop = 120;
  });
  await page.waitForFunction(() => window.reversed && !pager.isAnimating);
  assert.ok(Math.abs(await page.evaluate(() => travel) + 120) < 0.01);
  assert.deepEqual(await page.evaluate(() => [view.scrollTop, pager.page]), [0, 0]);
  assert.deepEqual(errors, []);
});

test("an immediate reversal can leave the end of a native scroll", async t => {
  const { page, errors } = await fixture(t, `
    <main style="height:200px; overflow:auto"><div style="height:1200px"></div></main>`);
  const travel = await page.evaluate(async () => {
    const { attachScrollPager } = await import("/dist/index.js");
    const view = document.querySelector("main");
    const pager = attachScrollPager(view, { offsets:[0, 350, 1000] });
    view.scrollTop = 1000;
    view.dispatchEvent(new Event("scroll"));
    const wheel = deltaY => view.firstElementChild.dispatchEvent(
      new WheelEvent("wheel",{deltaY,bubbles:true,cancelable:true}),
    );
    // No default action for these synthetic events. Only the first one,
    // at the boundary, should need explicit forwarding.
    const result = [wheel(-75), view.scrollTop, wheel(-75), view.scrollTop];
    pager.dispose();
    return result;
  });
  assert.deepEqual(travel,[false,925,true,925]);
  assert.deepEqual(errors, []);
});

test("wheel over floating controls follows input and snaps from the final position", async t => {
  const { page, errors } = await fixture(t, `
    <article>
      <button>Overlay</button>
      <main style="height:200px; overflow:auto"><div style="height:1200px"></div></main>
    </article>`);
  await page.evaluate(async () => {
    const { attachScrollPager } = await import("/dist/index.js");
    window.view = document.querySelector("main");
    const overlay = document.querySelector("button");
    window.changes = [];
    window.motion = attachScrollPager(view, {
      offsets: [0, 120, 380, 660, 1000],
      wheelArea: document.querySelector("article"),
      onChange: page => changes.push(page),
      onUpdate: () => {
        if (!window.interrupt || view.scrollTop >= 790) return;
        window.interrupt = false;
        const y = view.scrollTop;
        window.pickup = scrollByWheel(-380)[0] - y;
      },
    });
    window.scrollByWheel = (...deltas) => deltas.map(deltaY => {
      overlay.dispatchEvent(new WheelEvent("wheel", { deltaY, bubbles: true, cancelable: true }));
      return view.scrollTop;
    });
  });
  const expectPage = async (index, y, visited) => {
    await page.waitForFunction(() => !motion.isAnimating);
    assert.deepEqual(await page.evaluate(() => [motion.page, view.scrollTop, changes.splice(0)]),
      [index, y, visited]);
  };
  assert.deepEqual(await page.evaluate(() => scrollByWheel(1, 1, 1)), [1, 2, 3]);
  await expectPage(0, 0, []);

  // Native distances cross several uneven stop boundaries, then reverse
  // before release. The last direction does not decide the destination.
  assert.deepEqual(await page.evaluate(() => scrollByWheel(160, 290, 222, 180, -40)),
    [160, 450, 672, 852, 812]);
  await expectPage(3, 660, [1, 2, 3, 4, 3]);

  // Interrupt a moving spring from its displayed offset.
  await page.evaluate(() => {
    window.interrupt = true;
    scrollByWheel(130);
  });
  await expectPage(2, 380, [2]);
  assert.ok(Math.abs(await page.evaluate(() => pickup) + 380) < 0.01, "wheel picks up the displayed offset");

  await page.evaluate(() => {
    scrollByWheel(-135);
    motion.goTo(4);
  });
  await expectPage(4, 1000, [1, 4]);
  assert.deepEqual(errors, []);
});
