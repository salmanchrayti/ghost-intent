"use strict";

/**
 * DAGExecutor (Intent VM) — Executes validated semantic DAGs through adapters,
 * enforcing PermissionBroker, StateVerifier, RecoveryEngine, timeouts, cancellation,
 * and EmergencyStop. Never dispatches OS input directly.
 */
const { setTimeout: delay } = require("node:timers/promises");
const { performance } = require("node:perf_hooks");
const { validateDAG } = require("../core/schemas");
const { Scheduler } = require("./scheduler");
const { ExecutionContext } = require("./execution-context");
const { CancellationToken } = require("./cancellation");

class DAGExecutor {
  constructor(options = {}) {
    this.adapterRegistry = options.adapterRegistry;
    this.verifier = options.verifier;
    this.permissionBroker = options.permissionBroker;
    this.recoveryEngine = options.recoveryEngine;
    this.emergencyStop = options.emergencyStop || null;
    this.scheduler = options.scheduler || new Scheduler();
    this.metrics = options.metrics || null;
    this.activeExecutions = new Map();
  }

  async execute(rawDag, options = {}) {
    const dag = validateDAG(rawDag);
    const ctx = new ExecutionContext({
      executionId: options.executionId,
      intent: options.intent,
      skillId: options.skillId || dag.metadata?.skillId || null,
      skillVersion: options.skillVersion || dag.version,
      state: options.state || {},
      vars: options.vars || {},
      activeApplication: options.activeApplication || dag.application,
    });
    const token = options.cancellationToken || new CancellationToken();
    const unregisterStop = this.emergencyStop
      ? this.emergencyStop.registerController(token.controller)
      : () => {};

    this.activeExecutions.set(ctx.executionId, { context: ctx, token });
    const startExec = performance.now();

    try {
      if (this.emergencyStop) this.emergencyStop.assertNotStopped();
      token.throwIfCancelled();

      const waves = this.scheduler.buildWaves(dag);
      const blockedDeps = new Set();

      for (const wave of waves) {
        if (this.emergencyStop) this.emergencyStop.assertNotStopped();
        token.throwIfCancelled();

        const runnable = [];
        for (const step of wave.steps) {
          if (step.dependsOn.some((dep) => blockedDeps.has(dep))) {
            blockedDeps.add(step.id);
            ctx.recordStep(step.id, {
              status: "skipped",
              attempts: 0,
              durationMs: 0,
              error: "dependency_failed",
            });
          } else {
            runnable.push(step);
          }
        }

        if (runnable.length === 0) continue;

        if (wave.parallel && runnable.length > 1) {
          const results = await Promise.all(
            runnable.map((step) => this._runStep(step, ctx, token)),
          );
          for (const r of results) {
            if (r.status !== "succeeded") blockedDeps.add(r.stepId);
          }
        } else {
          for (const step of runnable) {
            if (this.emergencyStop) this.emergencyStop.assertNotStopped();
            token.throwIfCancelled();
            const r = await this._runStep(step, ctx, token);
            if (r.status !== "succeeded") {
              blockedDeps.add(step.id);
              break;
            }
          }
        }
      }

      const anyFailed = [...ctx.stepResults.values()].some(
        (r) => r.status === "failed" || r.status === "blocked" || r.status === "skipped",
      );
      ctx.finish(anyFailed ? "failed" : "succeeded");
    } catch (error) {
      if (error?.code === "EMERGENCY_STOP") {
        ctx.finish("stopped");
        this.metrics?.increment("emergencyStops");
      } else if (token.cancelled || error?.code === "CANCELLED" || error?.name === "AbortError") {
        ctx.finish("cancelled");
        this.metrics?.increment("cancellations");
      } else {
        ctx.finish("failed");
      }
      ctx.addError("dag", error);
    } finally {
      unregisterStop();
      this.activeExecutions.delete(ctx.executionId);
      const elapsed = performance.now() - startExec;
      this.metrics?.recordTiming("dag_execution_ms", elapsed);
    }

    return ctx.summary();
  }

  async _runStep(step, ctx, token) {
    const start = performance.now();
    let attempts = 0;
    const maxAttempts = step.retryPolicy?.maxAttempts ?? 1;

    while (attempts < maxAttempts) {
      attempts++;
      if (this.emergencyStop) this.emergencyStop.assertNotStopped();
      token.throwIfCancelled();

      // 1. PermissionBroker check (independent of planner/DAG).
      if (this.permissionBroker) {
        const auth = await this.permissionBroker.authorize(step, {
          activeApplication: ctx.activeApplication,
          state: ctx.state,
          executionId: ctx.executionId,
        });
        if (!auth.allowed) {
          const durationMs = Number((performance.now() - start).toFixed(3));
          const err = new Error(`Permission denied (${auth.code}): ${auth.reason}`);
          err.code = auth.code || "PERMISSION_DENIED";
          ctx.addError(step.id, err);
          ctx.recordStep(step.id, {
            status: "blocked",
            attempts,
            durationMs,
            error: err.message,
          });
          this.metrics?.increment("stepsFailed");
          return { stepId: step.id, status: "blocked" };
        }
      }

      // 2. Resolve Adapter.
      const adapter = this.adapterRegistry?.resolve(step);
      if (!adapter) {
        const durationMs = Number((performance.now() - start).toFixed(3));
        const err = new Error(`No adapter available for step "${step.id}" (${step.type})`);
        err.code = "ADAPTER_NOT_FOUND";
        ctx.addError(step.id, err);
        ctx.recordStep(step.id, {
          status: "failed",
          attempts,
          durationMs,
          error: err.message,
        });
        this.metrics?.increment("stepsFailed");
        return { stepId: step.id, status: "failed" };
      }

      // 3. Verify Preconditions.
      if (this.verifier && step.preconditions?.length > 0) {
        const pre = await this.verifier.verifyConditions(step.preconditions, adapter, ctx);
        if (!pre.verified) {
          const durationMs = Number((performance.now() - start).toFixed(3));
          const err = new Error(`Precondition failed for step "${step.id}"`);
          err.code = "PRECONDITION_FAILED";
          ctx.addError(step.id, err);
          ctx.recordStep(step.id, {
            status: "failed",
            attempts,
            durationMs,
            verification: pre,
            error: err.message,
          });
          this.metrics?.increment("verificationsFailed");
          this.metrics?.increment("stepsFailed");
          return { stepId: step.id, status: "failed" };
        }
      }

      // 4. Execute step with bounded timeout + cooperative abort.
      let actionResult;
      try {
        actionResult = await this._withTimeout(
          () => adapter.execute(step, { context: ctx, signal: token.signal }),
          step.timeoutMs,
          token.signal,
        );
      } catch (error) {
        if (this.emergencyStop?.active || error?.code === "EMERGENCY_STOP") throw error;
        if (token.cancelled || error?.code === "CANCELLED" || error?.name === "AbortError") throw error;

        const decision = this.recoveryEngine
          ? this.recoveryEngine.decide(
              step,
              {
                code: error.code || "ADAPTER_ERROR",
                stateChanged: error.stateChanged ?? null,
                transient: error.transient === true || error.code === "TIMEOUT",
              },
              attempts,
            )
          : { action: "halt", retryable: false, reason: "no_recovery_engine" };

        ctx.addRecovery({ stepId: step.id, attempt: attempts, decision });
        this.metrics?.increment("recoveries");

        if (decision.retryable) {
          if (decision.delayMs > 0) {
            await delay(decision.delayMs, undefined, { signal: token.signal });
          }
          continue;
        }

        if (decision.rollback && typeof adapter.rollback === "function") {
          try {
            await adapter.rollback(step, { context: ctx, rollbackAction: decision.rollbackAction });
          } catch (rbErr) {
            ctx.addError(step.id, rbErr);
          }
        }

        const durationMs = Number((performance.now() - start).toFixed(3));
        ctx.addError(step.id, error);
        ctx.recordStep(step.id, {
          status: "failed",
          attempts,
          durationMs,
          error: error.message,
        });
        this.metrics?.increment("stepsFailed");
        return { stepId: step.id, status: "failed" };
      }

      // 5. Verify Postconditions (never treat dispatch as success).
      let verification = { verified: true, confidence: 1.0, results: [], strongestMethod: null };
      if (this.verifier && step.postconditions?.length > 0) {
        const vStart = performance.now();
        verification = await this.verifier.verifyConditions(step.postconditions, adapter, ctx);
        this.metrics?.recordTiming("state_verification_ms", performance.now() - vStart);

        if (!verification.verified) {
          this.metrics?.increment("verificationsFailed");
          const err = new Error(`Postcondition verification failed for step "${step.id}"`);
          err.code = "POSTCONDITION_FAILED";

          const decision = this.recoveryEngine
            ? this.recoveryEngine.decide(
                step,
                { code: err.code, stateChanged: null, transient: false },
                attempts,
              )
            : { action: "halt", retryable: false, reason: "postcondition_failed" };

          ctx.addRecovery({ stepId: step.id, attempt: attempts, decision });
          this.metrics?.increment("recoveries");

          if (decision.retryable) {
            if (decision.delayMs > 0) {
              await delay(decision.delayMs, undefined, { signal: token.signal });
            }
            continue;
          }

          const durationMs = Number((performance.now() - start).toFixed(3));
          ctx.addError(step.id, err);
          ctx.recordStep(step.id, {
            status: "failed",
            attempts,
            durationMs,
            result: actionResult,
            verification,
            error: err.message,
          });
          this.metrics?.increment("stepsFailed");
          return { stepId: step.id, status: "failed" };
        }
        this.metrics?.increment("verificationsPassed");
      }

      const durationMs = Number((performance.now() - start).toFixed(3));
      this.metrics?.increment("stepsExecuted");
      ctx.recordStep(step.id, {
        status: "succeeded",
        attempts,
        durationMs,
        result: actionResult,
        verification,
      });
      return { stepId: step.id, status: "succeeded" };
    }

    return { stepId: step.id, status: "failed" };
  }

  async _withTimeout(fn, timeoutMs, abortSignal) {
    let timer;
    let onAbort;
    try {
      const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => {
          const err = new Error(`Step timed out after ${timeoutMs}ms`);
          err.code = "TIMEOUT";
          err.transient = true;
          reject(err);
        }, timeoutMs);
        timer.unref?.();
      });

      const abortPromise = new Promise((_, reject) => {
        if (abortSignal.aborted) {
          reject(abortSignal.reason || new Error("CANCELLED"));
          return;
        }
        onAbort = () => reject(abortSignal.reason || new Error("CANCELLED"));
        abortSignal.addEventListener("abort", onAbort, { once: true });
      });

      return await Promise.race([fn(), timeoutPromise, abortPromise]);
    } finally {
      clearTimeout(timer);
      if (onAbort) abortSignal.removeEventListener("abort", onAbort);
    }
  }

  cancel(executionId, reason = "cancelled_by_caller") {
    const entry = this.activeExecutions.get(executionId);
    if (!entry) return false;
    entry.token.cancel(reason);
    return true;
  }

  cancelAll(reason = "cancel_all") {
    let count = 0;
    for (const entry of this.activeExecutions.values()) {
      entry.token.cancel(reason);
      count++;
    }
    return count;
  }

  getExecutionStatus(executionId) {
    const entry = this.activeExecutions.get(executionId);
    if (!entry) return null;
    return entry.context.summary();
  }
}

module.exports = { DAGExecutor };
