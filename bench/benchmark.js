"use strict";

/**
 * Ghost Intent Compiler — Real Local Benchmark Suite.
 * Measures actual latencies using Node's high-resolution performance timer.
 */
const { performance } = require("node:perf_hooks");
const { GhostIntentEngine, MockDesktopAdapter } = require("../index");
const { paintDrawRectangleSkill } = require("../examples/paint-skill");

async function runBenchmark() {
  const adapter = new MockDesktopAdapter();
  const engine = new GhostIntentEngine({ adapters: [adapter] }).initialize();
  engine.skills.register(paintDrawRectangleSkill);

  const iterations = 100;
  const intent = {
    intent: "create_shape",
    application: "paint",
    params: { shape: "rectangle", color: "blue" },
  };

  // Warm-up.
  await engine.runIntent(intent, { appVersion: "11.2409.0" });
  engine.metrics.reset();

  // Benchmark DB read/write latency.
  const dbStart = performance.now();
  for (let i = 0; i < iterations; i++) {
    engine.repos.applications.upsert({
      appId: `bench_app_${i}`,
      name: `Bench App ${i}`,
      supportedAdapters: ["windows_uia", "win32"],
    });
    engine.repos.applications.getById(`bench_app_${i}`);
  }
  const dbTotalMs = performance.now() - dbStart;

  // Benchmark full local intent -> match -> compile -> execute -> verify loop.
  const loopStart = performance.now();
  for (let i = 0; i < iterations; i++) {
    const res = await engine.runIntent(intent, { appVersion: "11.2409.0" });
    if (res.status !== "succeeded") {
      throw new Error(`Benchmark run ${i} failed: ${res.status}`);
    }
  }
  const loopTotalMs = performance.now() - loopStart;

  const snap = engine.getMetrics();
  console.log("=== Ghost Intent Compiler — Benchmark Results ===");
  console.log(`Runtime: Node ${process.version} (${process.platform} ${process.arch})`);
  console.log(`Iterations: ${iterations}`);
  console.log(`DB write+read avg: ${(dbTotalMs / iterations).toFixed(3)} ms/op`);
  console.log(`Full local loop avg: ${(loopTotalMs / iterations).toFixed(3)} ms/task`);
  console.log("Detailed timings:", JSON.stringify(snap.timings, null, 2));
  console.log("Counters:", JSON.stringify(snap.counters, null, 2));
  console.log("Memory:", JSON.stringify(snap.memory, null, 2));
  console.log("Cloud fallback frequency:", snap.cloudFallbackFrequency);
  engine.close();
}

runBenchmark().catch((err) => {
  console.error(err);
  process.exit(1);
});
