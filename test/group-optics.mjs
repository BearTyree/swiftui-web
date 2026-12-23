import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright";
import { setUnionContour, unionContour, unionOffsets } from "../dist/group-optics.js";

test("unavailable readback and invalid raster sizes fall back to ordinary glass", () => {
  let attempts = 0;
  const host = { ownerDocument: {
    defaultView: { Path2D: class {} },
    createElement() {
      attempts++;
      return { getContext: () => ({
        resetTransform() {}, clearRect() {}, scale() {}, fill() {}, getImageData() { throw new Error("Blocked readback"); },
      }) };
    },
  } };
  assert.equal(unionOffsets(host, 40, 40), undefined);
  setUnionContour(host, "M0 0H40V40H0Z", 40, 40);
  for (const size of [0, -1, Infinity, NaN, 1.5, 10_000]) assert.equal(unionOffsets(host, size, size), undefined);
  assert.equal(attempts, 0);
  assert.equal(unionOffsets(host, 40, 40), undefined);
  assert.equal(attempts, 1);
  setUnionContour(host, "", 40, 40);
  assert.equal(unionContour(host), undefined);
});

test("joined glass refracts at its outer boundary and follows a changing neck at both scales", async t => {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const browser = process.env.BROWSER === "firefox" ? await firefox.launch()
    : process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route("http://fixture.test/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/") return route.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" });
    if (!/^\/dist\/[\w-]+\.js$/.test(path)) return route.abort();
    return route.fulfill({ contentType: "text/javascript", path: fileURLToPath(new URL(".." + path, import.meta.url)) });
  });
  await page.goto("http://fixture.test/");
  const result = await page.evaluate(async () => {
    const { setUnionContour, unionContour, unionOffsets } = await import("/dist/group-optics.js");
    const { glassUnion } = await import("/dist/glass-union.js");
    const { glassField } = await import("/dist/optics.js");
    const host = document.body;
    // The overlap contains both vertical edges. Neither may create a seam.
    const flat = "M0 0H64V48H0ZM40 0H104V48H40Z";
    setUnionContour(host, flat, 104, 48);
    const bounds = unionContour(host);
    const scales = [1, 2];
    const maps = scales.map(s => unionOffsets(host, 104*s, 48*s));
    let error = 0;
    for (const [index, s] of scales.entries()) {
      const reference = glassField(104, 48, 0, s).offsets;
      for (let y = 0; y < 48*s; y++) {
        for (let x = 39*s; x <= 65*s; x++) {
          const i = 2 * (104*s*y + x);
          error = Math.max(error, Math.abs(maps[index][i] - reference[i]),
            Math.abs(maps[index][i + 1] - reference[i + 1]));
        }
      }
    }
    setUnionContour(host, flat, 104, 48);
    const stable = bounds === unionContour(host) && scales.every((s, i) => maps[i] === unionOffsets(host, 104*s, 48*s));
    const circle = x => ({ x, y: 0, width: 48, height: 48, radius: 24 });
    setUnionContour(host, glassUnion([circle(0), circle(56)], 16), 104, 48);
    const changed = bounds !== unionContour(host);
    const rays = scales.map(s => {
      const offsets = unionOffsets(host, 104*s, 48*s);
      const ray = (x, y) => {
        const i = 2 * (104*s*y*s + x*s);
        return [offsets[i] / s, offsets[i + 1] / s];
      };
      return { above: ray(52, 4), top: ray(52, 18), bottom: ray(52, 29), diagonal: ray(10, 9) };
    });
    return { error, stable, changed, rays };
  });
  assert.ok(result.error < 1e-4, `flat shoulder error ${result.error}`);
  assert.ok(result.stable && result.changed);
  for (const { above, top, bottom, diagonal } of result.rays) {
    assert.deepEqual(above, [0, 0]);
    assert.ok(top[1] > 10 && Math.abs(top[0]) < 2, `upper neck ${top}`);
    assert.ok(bottom[1] < -10 && Math.abs(bottom[0]) < 2, `lower neck ${bottom}`);
    assert.ok(diagonal[0] > 5 && diagonal[1] > 5, `round edge ${diagonal}`);
  }
});
