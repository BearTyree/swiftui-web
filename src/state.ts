export type ChangeHandler<T> = (value:T, previous:T) => void;

/** A two-way reference. Views receive the binding, the owner keeps the state. */
export interface Binding<T> {
  wrappedValue:T;
  onChange(handler:ChangeHandler<T>): () => void;
}

/** Local state for DOM view builders. No global rendering or dependencies. */
export class State<T> implements Binding<T> {
  #value:T;
  readonly #listeners = new Set<ChangeHandler<T>>();
  constructor(value:T) { this.#value = value; }
  get wrappedValue() { return this.#value; }
  set wrappedValue(value:T) {
    const previous = this.#value;
    if (Object.is(previous,value)) return;
    this.#value = value;
    for (const listener of [...this.#listeners]) listener(value,previous);
  }
  get projectedValue(): Binding<T> { return this; }
  onChange(handler:ChangeHandler<T>) {
    this.#listeners.add(handler);
    return () => { this.#listeners.delete(handler); };
  }
}
