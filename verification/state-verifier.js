"use strict";

/**
 * StateVerifier — Verifies preconditions and postconditions strictly through
 * local adapters (never assumes action dispatch means success).
 * Preference order: Accessibility/UIA -> DOM -> Win32/Process/File -> Local OCR/Vision -> Patch Diff.
 */
const { ConfidenceEngine } = require("./confidence-engine");

class StateVerifier {
  constructor(options = {}) {
    this.confidenceEngine = options.confidenceEngine || new ConfidenceEngine();
  }

  async verifyConditions(conditions, adapter, context = {}) {
    if (!Array.isArray(conditions) || conditions.length === 0) {
      return { verified: true, results: [], confidence: 1.0, strongestMethod: null };
    }
    if (!adapter || typeof adapter.verify !== "function") {
      return {
        verified: false,
        results: conditions.map((c) => ({
          condition: c,
          method: c.method || "unknown",
          passed: false,
          reason: "adapter_missing_verify",
        })),
        confidence: 0,
        strongestMethod: null,
      };
    }

    const results = [];
    for (const condition of conditions) {
      try {
        const res = await adapter.verify(condition, context);
        const passed = this._evaluateOutcome(condition, res);
        results.push({
          condition,
          method: res?.method || condition.method || "app_state",
          passed,
          actual: res?.actual,
          expected: condition.value,
          reason: res?.reason || (passed ? "verified" : "condition_not_met"),
        });
      } catch (error) {
        results.push({
          condition,
          method: condition.method || "app_state",
          passed: false,
          reason: error.message || "verification_error",
        });
      }
    }

    const scored = this.confidenceEngine.score(results);
    return {
      verified: scored.passed,
      results,
      confidence: scored.score,
      strongestMethod: scored.strongestMethod,
    };
  }

  _evaluateOutcome(condition, res) {
    if (res && typeof res.passed === "boolean") {
      return res.passed;
    }
    const actual = res?.actual;
    const expected = condition.value;
    const op = condition.operator || "equals";

    switch (op) {
      case "equals":
        return actual === expected;
      case "not_equals":
        return actual !== expected;
      case "exists":
        return actual !== undefined && actual !== null;
      case "not_exists":
        return actual === undefined || actual === null;
      case "contains":
        return String(actual ?? "").includes(String(expected ?? ""));
      case "matches":
        try {
          return new RegExp(String(expected)).test(String(actual ?? ""));
        } catch {
          return false;
        }
      case "gte":
        return Number(actual) >= Number(expected);
      case "lte":
        return Number(actual) <= Number(expected);
      case "changed":
        return res?.changed === true || actual !== res?.before;
      default:
        return false;
    }
  }
}

module.exports = { StateVerifier };
