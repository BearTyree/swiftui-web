import { rectanglePath } from "./rectangle-path.js";

export type RoundedCornerStyle = 'continuous' | 'circular';

export interface RectangleCornerRadii {
  readonly topLeading: number;
  readonly topTrailing: number;
  readonly bottomTrailing: number;
  readonly bottomLeading: number;
}

interface RectangleOptions {
  readonly width: number;
  readonly height: number;
  readonly style?: RoundedCornerStyle;
  /** G² by default. 'swiftUI' preserves the small discontinuities in sampled native cubics. */
  readonly curve?: 'g2' | 'swiftUI';
  /** Inset in the original coordinate space, subtracted from each nominal radius. */
  readonly inset?: number;
  readonly layoutDirection?: 'leftToRight' | 'rightToLeft';
}

export interface RoundedRectangleOptions extends RectangleOptions {
  readonly cornerRadius: number;
}

export interface UnevenRoundedRectangleOptions extends RectangleOptions {
  /** Omitted corners are square. */
  readonly cornerRadii: Partial<RectangleCornerRadii>;
}

export interface RoundedRectanglePath {
  /** Closed SVG path data for a viewBox of 0 0 width height. */
  readonly svgPath: string;
  /** CSS clip-path value in pixels. Recompute when the element changes size. */
  readonly clipPath: string;
  /** After insetting and fitting, in logical order. */
  readonly cornerRadii: RectangleCornerRadii;
}

/** Generate a clockwise rounded rectangle with a separate radius at each corner. */
export function unevenRoundedRectangle(options: UnevenRoundedRectangleOptions): RoundedRectanglePath {
  return rectanglePath(options);
}

export function roundedRectangle({ cornerRadius: r, ...options }: RoundedRectangleOptions): RoundedRectanglePath {
  return unevenRoundedRectangle({
    ...options,
    cornerRadii: { topLeading: r, topTrailing: r, bottomLeading: r, bottomTrailing: r },
  });
}

export { roundedRectangle as RoundedRectangle, unevenRoundedRectangle as UnevenRoundedRectangle };
