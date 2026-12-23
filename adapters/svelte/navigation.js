import { getContext } from "svelte";

export const navigationKey = Symbol("NavigationStack");

/** @returns {import("../../dist/navigation-pages.js").NavigationPages<import("svelte").Snippet>} */
export function useNavigation() {
  const navigation = getContext(navigationKey);
  if (!navigation) throw new Error("NavigationLink and useDismiss require a NavigationStack");
  return navigation;
}

export function useDismiss() {
  return useNavigation().dismiss;
}
