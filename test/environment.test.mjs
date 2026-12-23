import assert from "node:assert/strict";
import test from "node:test";
import {
  applyEnvironment, defaultEnvironment, environmentVariables,
  observeEnvironment, resolveEnvironment, semanticTokens,
} from "../dist/environment.js";

test("environment resolution works without a DOM and isolates nested overrides", () => {
  assert.deepEqual(resolveEnvironment(), defaultEnvironment);
  assert.equal(defaultEnvironment.theme, "liquidGlass");
  const parent = resolveEnvironment({ colorScheme: "dark", tint: "teal", accessibilityReduceMotion: true });
  const child = resolveEnvironment({ theme: "classic", tint: null, accessibilityReduceMotion: false }, parent);
  assert.equal(child.colorScheme, "dark");
  assert.equal(child.accessibilityReduceMotion, false);
  assert.equal(parent.accessibilityReduceMotion, true);
  assert.equal(semanticTokens(parent).tint, "teal");
  assert.equal(semanticTokens(child).tint, semanticTokens({ colorScheme: "dark" }).tint);
  for (const value of [defaultEnvironment, parent, child, semanticTokens(child), environmentVariables(child)]) {
    assert.ok(Object.isFrozen(value));
  }
});

test("both themes have the same token contract and honor accessibility settings", () => {
  for (const colorScheme of ["light", "dark"]) {
    const glass = semanticTokens({ colorScheme });
    const classic = semanticTokens({ colorScheme, theme: "classic" });
    assert.deepEqual(Object.keys(glass), Object.keys(classic));
    assert.notEqual(glass.cornerRadius, classic.cornerRadius);
    assert.notEqual(glass.material, glass.surface);
    assert.equal(classic.material, classic.surface);
    assert.equal(classic.backdropFilter, "none");
    for (const theme of ["liquidGlass", "classic"]) {
      const values = { theme, colorScheme };
      const reduced = semanticTokens({ ...values, accessibilityReduceTransparency: true });
      assert.equal(reduced.material, reduced.surface);
      assert.equal(reduced.backdropFilter, "none");
      const contrast = semanticTokens({ ...values, colorSchemeContrast: "increased" });
      assert.notEqual(contrast.separator, glass.separator);
      assert.equal(contrast.material, contrast.surface);
      assert.equal(semanticTokens({ ...values, accessibilityReduceMotion: true }).animationDuration, "0ms");
    }
  }
});

test("control and Dynamic Type scales increase independently", () => {
  const typeSizes = [
    "xSmall", "small", "medium", "large", "xLarge", "xxLarge", "xxxLarge",
    "accessibility1", "accessibility2", "accessibility3", "accessibility4", "accessibility5",
  ];
  let scale = 0;
  for (const dynamicTypeSize of typeSizes) {
    const tokens = semanticTokens({ dynamicTypeSize });
    assert.ok(Number(tokens.fontScale) > scale);
    assert.equal(tokens.controlHeight, semanticTokens().controlHeight);
    scale = Number(tokens.fontScale);
  }
  let height = 0;
  for (const controlSize of ["mini", "small", "regular", "large", "extraLarge"]) {
    const tokens = semanticTokens({ controlSize });
    assert.ok(parseFloat(tokens.controlHeight) > height);
    assert.equal(tokens.fontScale, "1");
    height = parseFloat(tokens.controlHeight);
  }
});

function scope(defaultView = null) {
  const styles = new Map([["margin", "1rem"]]);
  const attributes = new Map();
  return {
    ownerDocument: { defaultView },
    style: { setProperty: (name, value) => styles.set(name, value) },
    setAttribute: (name, value) => attributes.set(name, value),
    styles, attributes,
  };
}

test("applying or replacing a scope writes individual properties and preserves other styles", () => {
  const element = scope();
  const values = { theme: "classic", colorScheme: "dark", layoutDirection: "rightToLeft", tint: "var(--accent)" };
  applyEnvironment(element, values);
  assert.equal(element.dir, "rtl");
  assert.equal(element.attributes.get("data-ui-theme"), "classic");
  assert.equal(element.styles.get("--ui-tint"), "var(--accent)");
  assert.equal(element.styles.get("color-scheme"), "dark");
  observeEnvironment(element)(); // Detached documents may have no media source.
  assert.equal(element.dir, "ltr");
  assert.equal(element.styles.get("margin"), "1rem");
  for (const [name, value] of Object.entries(environmentVariables())) {
    assert.match(name, /^--ui-[a-z-]+$/);
    assert.equal(element.styles.get(name), value);
  }
});

test("media changes refresh the scope, respect fixed overrides and stop on disposal", () => {
  const queries = new Map();
  const element = scope({
    matchMedia(name) {
      const query = Object.assign(new EventTarget(), { matches: name === "(prefers-color-scheme: dark)" });
      queries.set(name, query);
      return query;
    },
  });
  function change(name, matches) {
    const query = queries.get(name);
    query.matches = matches;
    query.dispatchEvent(new Event("change"));
  }
  const dispose = observeEnvironment(element, { colorSchemeContrast: "standard" });
  assert.equal(queries.has("(prefers-contrast: more)"), false);
  assert.equal(element.styles.get("color-scheme"), "dark");
  change("(prefers-color-scheme: dark)", false);
  assert.equal(element.styles.get("color-scheme"), "light");
  change("(prefers-reduced-motion: reduce)", true);
  assert.equal(element.styles.get("--ui-animation-duration"), "0ms");
  change("(prefers-reduced-transparency: reduce)", true);
  assert.equal(element.styles.get("--ui-backdrop-filter"), "none");
  dispose();
  dispose();
  change("(prefers-reduced-motion: reduce)", false);
  assert.equal(element.styles.get("--ui-animation-duration"), "0ms");
});

test("an explicit false preference takes priority while contrast follows the system", () => {
  const element = scope();
  const contrast = Object.assign(new EventTarget(), { matches: true });
  const source = {
    matchMedia(query) {
      assert.equal(query, "(prefers-contrast: more)");
      return contrast;
    },
  };
  const overrides = {
    colorScheme: "light", accessibilityReduceTransparency: false, accessibilityReduceMotion: false,
  };
  const dispose = observeEnvironment(element, overrides, source);
  assert.equal(element.styles.get("--ui-backdrop-filter"), "none");
  contrast.matches = false;
  contrast.dispatchEvent(new Event("change"));
  assert.equal(element.styles.get("--ui-backdrop-filter"), semanticTokens().backdropFilter);
  dispose();
});
