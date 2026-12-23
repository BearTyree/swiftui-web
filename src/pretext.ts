/** Opt-in entry point. Install @chenglou/pretext in the consuming application. */
import { layoutWithLines, measureLineStats, prepareWithSegments, type PrepareOptions } from "@chenglou/pretext";
import { Font, fontMetrics, type FontOptions } from "./typography.js";

export type TextOptions = Omit<FontOptions, "monospacedDigit"> & PrepareOptions & {
  readonly rootFontSize?: number;
};

function width(value: number) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError("Text width must be positive and finite");
  return value;
}

/**
 * Prepare once after fonts load and reuse at different widths. Requires Canvas.
 * Match the rendered text's font, spacing, white-space, word-break and content
 * width. Use overflow-wrap: break-word. Reprepare when the text or font changes.
 * Canvas doesn't expose the tabular-nums feature.
 */
export function prepareText(text: string, font: Font = Font.body, options: TextOptions = {}) {
  const { canvasFont, lineHeight } = fontMetrics(font, options);
  const prepared = prepareWithSegments(text, canvasFont, options);
  return {
    measure(maxWidth: number) {
      const { lineCount, maxLineWidth } = measureLineStats(prepared, width(maxWidth));
      return { lineCount, width: maxLineWidth, height: lineCount * lineHeight };
    },
    lines(maxWidth: number) {
      return layoutWithLines(prepared, width(maxWidth), lineHeight).lines;
    },
  };
}
