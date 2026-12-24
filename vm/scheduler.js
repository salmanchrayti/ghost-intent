"use strict";

/**
 * Scheduler — Groups validated DAG steps into topological execution waves.
 * Steps in the same wave have all dependencies satisfied; only steps marked
 * `parallelSafe: true` are allowed to execute concurrently.
 */
class Scheduler {
  buildWaves(dag) {
    const steps = dag.steps || [];
    const byId = new Map(steps.map((s) => [s.id, s]));
    const remaining = new Set(steps.map((s) => s.id));
    const completed = new Set();
    const waves = [];

    while (remaining.size > 0) {
      const ready = [];
      for (const id of remaining) {
        const step = byId.get(id);
        if (step.dependsOn.every((dep) => completed.has(dep))) {
          ready.push(step);
        }
      }
      if (ready.length === 0) {
        throw new Error("CYCLE_DETECTED: Unable to schedule remaining DAG steps");
      }

      // Separate parallel-safe steps from sequential steps.
      const parallelBatch = ready.filter((s) => s.parallelSafe === true);
      const sequentialBatch = ready.filter((s) => s.parallelSafe !== true);

      if (parallelBatch.length > 0) {
        waves.push({ parallel: parallelBatch.length > 1, steps: parallelBatch });
        for (const s of parallelBatch) {
          remaining.delete(s.id);
          completed.add(s.id);
        }
      }
      for (const s of sequentialBatch) {
        waves.push({ parallel: false, steps: [s] });
        remaining.delete(s.id);
        completed.add(s.id);
      }
    }

    return waves;
  }
}

module.exports = { Scheduler };
