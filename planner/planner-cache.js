"use strict";

/**
 * PlannerCache — Caches validated fallback plans in memory to avoid repeat planner calls.
 */
class PlannerCache {
  constructor(options = {}) {
    this.maxSize = options.maxSize ?? 128;
    this.cache = new Map();
  }

  _key(intent) {
    const app = intent?.application || "*";
    const name = intent?.intent || "unknown";
    const params = JSON.stringify(intent?.params || {});
    return `${app}::${name}::${params}`;
  }

  get(intent) {
    return this.cache.get(this._key(intent)) || null;
  }

  set(intent, plan) {
    const k = this._key(intent);
    if (this.cache.size >= this.maxSize) {
      this.cache.delete(this.cache.keys().next().value);
    }
    this.cache.set(k, { plan, cachedAt: Date.now() });
  }

  clear() {
    this.cache.clear();
  }
}

module.exports = { PlannerCache };
