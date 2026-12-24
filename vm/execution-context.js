"use strict";

/**
 * ExecutionContext — Holds runtime state, step outputs, errors, and recovery history
 * for a single DAG execution. Isolated per run.
 */
const { randomUUID } = require("node:crypto");

class ExecutionContext {
  constructor(options = {}) {
    this.executionId = options.executionId || `exec_${randomUUID().slice(0, 12)}`;
    this.intent = options.intent || null;
    this.skillId = options.skillId || null;
    this.skillVersion = options.skillVersion || null;
    this.state = { ...(options.state || {}) };
    this.vars = { ...(options.vars || {}) };
    this.activeApplication = options.activeApplication || options.intent?.application || null;
    this.stepResults = new Map();
    this.errors = [];
    this.recoveryEvents = [];
    this.startedAt = Date.now();
    this.finishedAt = null;
    this.status = "running";
  }

  recordStep(stepId, result) {
    this.stepResults.set(stepId, result);
  }

  getStep(stepId) {
    return this.stepResults.get(stepId) || null;
  }

  addError(stepId, error) {
    this.errors.push({
      stepId,
      code: error?.code || "STEP_ERROR",
      message: error?.message || String(error),
      at: Date.now(),
    });
  }

  addRecovery(event) {
    this.recoveryEvents.push({ ...event, at: Date.now() });
  }

  finish(status) {
    this.status = status;
    this.finishedAt = Date.now();
  }

  summary() {
    const stepsSummary = [];
    for (const [stepId, res] of this.stepResults.entries()) {
      stepsSummary.push({
        stepId,
        status: res.status,
        attempts: res.attempts,
        durationMs: res.durationMs,
        verified: res.verification?.verified ?? null,
        confidence: res.verification?.confidence ?? null,
        error: res.error || null,
      });
    }
    return {
      executionId: this.executionId,
      status: this.status,
      skillId: this.skillId,
      skillVersion: this.skillVersion,
      durationMs: (this.finishedAt ?? Date.now()) - this.startedAt,
      stepsSummary,
      errors: this.errors,
      recoveryEvents: this.recoveryEvents,
    };
  }
}

module.exports = { ExecutionContext };
