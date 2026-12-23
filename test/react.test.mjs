import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h, useRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  VStack, HStack, ZStack, Grid, LazyVStack, Spacer, Button,
  NavigationStack, NavigationLink, useMotion, stackCSS,
} from "../dist/react.js";

test("React stacks render server-side with their layout props consumed and native attributes preserved", () => {
  const html = renderToStaticMarkup(h(VStack, { alignment: "leading", className: "page", spacing: 10 },
    h(HStack, { spacing: 4, style: { gap: 6 } }, "Title", h(Spacer, { minLength: 12 })),
    h(ZStack, { alignment: "bottom" }, h("span", null, "Photo")),
    h(Grid, { columns: 3 }, "Gallery"),
    h(LazyVStack, { estimatedRowHeight: 62 }, "List")));
  for (const kind of ["VStack", "HStack", "ZStack", "Grid", "LazyVStack", "Spacer"]) {
    assert.match(html, new RegExp('data-stack="' + kind + '"'));
  }
  assert.match(html, /class="page"/);
  assert.match(html, /gap:10px/);
  assert.match(html, /gap:6px/);
  assert.match(html, /flex-basis:12px/);
  assert.match(html, /align-items:start/);
  assert.match(html, /grid-template-columns:repeat\(3,/);
  assert.match(html, /--ui-row-height:62px/);
  assert.doesNotMatch(html, / (alignment|spacing|columns|minlength|estimatedrowheight)=/i);
  assert.ok(stackCSS.includes("ZStack") && stackCSS.includes("LazyVStack"));
});

test("React server output contains accessible controls, only the root page, and no browser mutation", () => {
  function Body() {
    const ref = useRef(null);
    useMotion(ref, { property: "opacity", value: 0.7 });
    return h(NavigationStack, { style: { height: 400 } },
      h(Button, { ref, type: "submit", pressedScale: 0.9, disabled: true }, "Save"),
      h(NavigationLink, {
        destination: h("p", null, "Hidden detail"),
        navigationTransition: "zoom", cornerRadius: 18, "aria-label": "Details",
      }, "Photo"));
  }
  const html = renderToStaticMarkup(h(Body));
  assert.match(html, /type="submit"/);
  assert.match(html, /type="button"/);
  assert.match(html, /disabled=""/);
  assert.match(html, /aria-label="Details"/);
  assert.match(html, /border-radius:var\(--ui-button-radius,12px\)/);
  assert.match(html, /border-radius:18px/);
  assert.doesNotMatch(html, /Hidden detail|opacity:|pressedscale|navigationtransition|cornerradius/i);
  assert.throws(() => renderToStaticMarkup(h(NavigationLink, { destination: "page" })), /NavigationStack/);
});
