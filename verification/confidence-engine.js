"use strict";

/**
 * ConfidenceEngine — Scores verification confidence by method reliability.
 * Semantic OS/DOM signals rank above visual OCR or pixel diffs.
 */
const METHOD_WEIGHTS = Object.freeze({
  accessibility: 0.96,
  uia: 0.96,
  dom: 0.95,
  win32: 0.9,
  process: 0.92,
  file_system: 0.95,
  app_state: 0.94,
  local_ocr: 0.72,
  local_vision: 0.7,
  patch_diff: 0.65,
});

class ConfidenceEngine {
  score(results = []) {
    if (!Array.isArray(results) || results.length === 0) {
      return { score: 0, passed: false, strongestMethod: null };
    }
    let totalWeight = 0;
    let passedWeight = 0;
    let strongestMethod = null;
    let strongestWeight = -1;

    for (const r of results) {
      const w = METHOD_WEIGHTS[r.method] ?? 0.6;
      totalWeight += w;
      if (r.passed) passedWeight += w;
      if (w > strongestWeight) {
        strongestWeight = w;
        strongestMethod = r.method;
      }
    }

    const allPassed = results.every((r) => r.passed);
    const score = totalWeight > 0 ? Number((passedWeight / totalWeight).toFixed(4)) : 0;
    return { score, passed: allPassed, strongestMethod };
  }
}

module.exports = { ConfidenceEngine, METHOD_WEIGHTS };
