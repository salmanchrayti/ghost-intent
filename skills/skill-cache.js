"use strict";

/**
 * SkillCache — Fast in-memory LRU cache in front of SkillRepository.
 * Targets sub-millisecond lookups for hot local skills.
 */
class SkillCache {
  constructor(options = {}) {
    this.maxSize = options.maxSize ?? 256;
    this.ttlMs = options.ttlMs ?? 5 * 60 * 1000;
    this.entries = new Map();
    this.hits = 0;
    this.misses = 0;
  }

  _key(appId, intentPattern) {
    return `${(appId || "*").toLowerCase()}::${(intentPattern || "*").toLowerCase()}`;
  }

  get(appId, intentPattern) {
    const k = this._key(appId, intentPattern);
    const entry = this.entries.get(k);
    if (!entry) {
      this.misses++;
      return null;
    }
    if (Date.now() - entry.at > this.ttlMs) {
      this.entries.delete(k);
      this.misses++;
      return null;
    }
    // Refresh LRU order.
    this.entries.delete(k);
    this.entries.set(k, entry);
    this.hits++;
    return entry.value;
  }

  set(appId, intentPattern, skills) {
    const k = this._key(appId, intentPattern);
    if (this.entries.has(k)) {
      this.entries.delete(k);
    } else if (this.entries.size >= this.maxSize) {
      const oldest = this.entries.keys().next().value;
      this.entries.delete(oldest);
    }
    this.entries.set(k, { value: skills, at: Date.now() });
  }

  invalidate(appId = null, intentPattern = null) {
    if (!appId && !intentPattern) {
      this.entries.clear();
      return;
    }
    const targetApp = appId ? appId.toLowerCase() : null;
    const targetIntent = intentPattern ? intentPattern.toLowerCase() : null;
    for (const key of this.entries.keys()) {
      const [kApp, kIntent] = key.split("::");
      if (
        (targetApp && kApp === targetApp) ||
        (targetIntent && kIntent === targetIntent)
      ) {
        this.entries.delete(key);
      }
    }
  }

  stats() {
    const total = this.hits + this.misses;
    return {
      size: this.entries.size,
      hits: this.hits,
      misses: this.misses,
      hitRate: total > 0 ? this.hits / total : 0,
    };
  }
}

module.exports = { SkillCache };
