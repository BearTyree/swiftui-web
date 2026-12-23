import { attachAutomaticCorners, type AutomaticCornerOptions } from "./automatic-corners.js";
import { attachButtonStyle } from "./button.js";

export const defaultCornerRadius = 12;
const fallback = `var(--ui-button-radius,${defaultCornerRadius}px)`;

/** A glass material can supply its capsule radius unless the caller chose a radius. */
export function buttonRadius(cornerRadius?: number) {
  return cornerRadius == null ? fallback : cornerRadius + "px";
}

/** After hydration the shared low-specificity rule lets ordinary CSS win.
 * Only remove our SSR value. Renders can reapply it when props change. */
export function releaseButtonFallback(element: HTMLButtonElement) {
  if (element.style.borderRadius === fallback) element.style.removeProperty("border-radius");
}

export type CornerProps = AutomaticCornerOptions;
export interface ButtonFaceOptions extends CornerProps {
  readonly pressedScale?: number | undefined;
}

/** Components render their radius into CSS for SSR. Read the computed
 * radius after mounting so style overrides and size changes stay in sync. */
export function attachButtonFace(
  element: HTMLButtonElement,
  { cornerRadius = defaultCornerRadius, cornerStyle, pressedScale }: ButtonFaceOptions = {},
): () => void {
  if (!Number.isFinite(cornerRadius) || cornerRadius < 0) {
    throw new RangeError("cornerRadius must be finite and nonnegative");
  }
  const release = attachButtonStyle(element, pressedScale === undefined ? {} : { pressedScale });
  const corners = attachAutomaticCorners(element, { cornerStyle });
  return () => {
    corners.dispose();
    release();
  };
}
