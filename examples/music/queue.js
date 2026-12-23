const modes = ["off", "all", "one"];

/** The shuffled order is temporary. The original order remembers manual edits and new tracks. */
export class PlayQueue {
  #base;
  #shuffled;
  #index;
  #repeat = "off";
  #random;

  constructor(ids, first = ids[0], random = Math.random) {
    if (!ids.length || !ids.every(Number.isFinite) || new Set(ids).size !== ids.length) {
      throw new RangeError("A queue requires unique numeric track IDs.");
    }
    this.#base = ids.slice();
    this.#random = random;
    this.select(first);
  }

  get #order() { return this.#shuffled ?? this.#base; }
  get current() { return this.#order[this.#index]; }
  neighbor(direction) {
    const list = this.#order;
    return list[(this.#index + direction + list.length) % list.length];
  }
  get upcoming() { return this.#order.slice(this.#index + 1); }
  get shuffled() { return !!this.#shuffled; }
  get repeat() { return this.#repeat; }

  add(id) {
    if (!Number.isFinite(id) || this.#base.includes(id)) throw new RangeError("Expected a new track ID.");
    this.#base.push(id);
    this.#shuffled?.push(id);
  }

  select(id) {
    const index = this.#order.indexOf(id);
    if (index < 0) throw new RangeError("Unknown track ID.");
    this.#index = index;
    return this.current;
  }

  // Repeat affects natural completion only. Explicit skips always move on.
  next(automatic = false) {
    if (automatic && this.#repeat === "one") return this.current;
    if (automatic && this.#repeat === "off" && this.#index === this.#order.length - 1) return null;
    this.#index = (this.#index + 1) % this.#order.length;
    return this.current;
  }

  previous() {
    const count = this.#order.length;
    this.#index = (this.#index + count - 1) % count;
    return this.current;
  }

  toggleShuffle() {
    const current = this.current;
    if (this.#shuffled) {
      this.#shuffled = undefined;
      this.select(current);
    } else {
      const order = [current, ...this.#base.filter(id => id !== current)];
      // Fisher–Yates on the tail keeps the playing track at the head.
      for (let i = order.length - 1; i > 1; --i) {
        const j = 1 + Math.floor(this.#random() * i);
        [order[i], order[j]] = [order[j], order[i]];
      }
      this.#shuffled = order;
      this.#index = 0;
    }
    return this.shuffled;
  }

  cycleRepeat() {
    this.#repeat = modes[(modes.indexOf(this.#repeat) + 1) % modes.length];
    return this.#repeat;
  }

  move(id, delta) {
    if (!Number.isInteger(delta)) throw new RangeError("Expected an integer offset.");
    const order = this.#order;
    const from = order.indexOf(id);
    if (from <= this.#index) return false;
    const to = Math.max(this.#index + 1, Math.min(order.length - 1, from + delta));
    if (to === from) return false;
    order.splice(from, 1);
    order.splice(to, 0, id);
    return true;
  }
}
