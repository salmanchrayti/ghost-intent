"use strict";

/**
 * PerformanceMonitor — Lightweight local latency & counter instrumentation.
 * Separates engine overhead from OS/app wait time and tracks API / screenshot counts.
 */
const { performance } = require("node:perf_hooks");

class PerformanceMonitor {
  constructor() {
    this.reset();
  }

  reset() {
    this.timings = new Map();
    this.counters = {
      executions: 0,
      localExecutions: 0,
      cloudFallbacks: 0,
      cloudApiCalls: 0,
      cloudScreenshotsUploaded: 0,
      stepsExecuted: 0,
      stepsFailed: 0,
      verificationsPassed: 0,
      verificationsFailed: 0,
      recoveries: 0,
      cancellations: 0,
      emergencyStops: 0,
    };
  }

  startTimer() {
    return performance.now();
  }

  endTimer(metricName, startTime) {
    const elapsed = performance.now() - startTime;
    this.recordTiming(metricName, elapsed);
    return elapsed;
  }

  recordTiming(metricName, durationMs) {
    if (!this.timings.has(metricName)) {
      this.timings.set(metricName, []);
    }
    const list = this.timings.get(metricName);
    list.push(durationMs);
    if (list.length > 1000) list.shift();
  }

  increment(counterName, delta = 1) {
    if (Object.hasOwn(this.counters, counterName)) {
      this.counters[counterName] += delta;
    } else {
      this.counters[counterName] = delta;
    }
  }

  _stats(values) {
    if (!values || values.length === 0) {
      return { count: 0, minMs: 0, maxMs: 0, avgMs: 0, p50Ms: 0, p95Ms: 0 };
    }
    const sorted = [...values].sort((a, b) => a - b);
    const sum = sorted.reduce((acc, v) => acc + v, 0);
    const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
    return {
      count: sorted.length,
      minMs: Number(sorted[0].toFixed(3)),
      maxMs: Number(sorted[sorted.length - 1].toFixed(3)),
      avgMs: Number((sum / sorted.length).toFixed(3)),
      p50Ms: Number(pct(50).toFixed(3)),
      p95Ms: Number(pct(95).toFixed(3)),
    };
  }

  snapshot() {
    const timings = {};
    for (const [name, list] of this.timings.entries()) {
      timings[name] = this._stats(list);
    }
    const mem = process.memoryUsage();
    return {
      counters: { ...this.counters },
      timings,
      memory: {
        rssMb: Number((mem.rss / 1048576).toFixed(2)),
        heapUsedMb: Number((mem.heapUsed / 1048576).toFixed(2)),
      },
      cloudFallbackFrequency:
        this.counters.executions > 0
          ? Number((this.counters.cloudFallbacks / this.counters.executions).toFixed(4))
          : 0,
    };
  }
}

module.exports = { PerformanceMonitor };
