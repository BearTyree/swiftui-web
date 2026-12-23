// A cover and its inspector may be attached in either order. A per-owner
// channel keeps their shared geometry in the same animation frame.
const progress = new WeakMap<HTMLDialogElement,number>();
const listeners = new WeakMap<HTMLDialogElement,Set<(value:number)=>void>>();

export function updateCoverProgress(owner:HTMLDialogElement, value:number | undefined) {
  if (value === undefined) progress.delete(owner);
  else progress.set(owner,value);
  for (const update of listeners.get(owner) ?? []) update(value ?? 1);
}

export function observeCover(owner:HTMLDialogElement, update:(value:number)=>void) {
  const bound = listeners.get(owner) ?? new Set();
  listeners.set(owner,bound);
  bound.add(update);
  update(progress.get(owner) ?? 1);
  return () => {
    bound.delete(update);
    if (!bound.size) listeners.delete(owner);
  };
}
