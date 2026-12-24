"use strict";

/**
 * RecoveryEngine — Decides whether a failed step can safely be retried, rolled back,
 * or halted. Never blindly retries non-idempotent actions.
 */
class RecoveryEngine {
  constructor(options = {}) {
    this.maxGlobalRecoveries = options.maxGlobalRecoveries ?? 5;
  }

  decide(step, failureInfo = {}, attempt = 1) {
    const {
      code = "UNKNOWN_ERROR",
      stateChanged = null,
      transient = false,
      emergencyStopped = false,
      cancelled = false,
      securityBlocked = false,
    } = failureInfo;

    if (emergencyStopped || cancelled || securityBlocked) {
      return {
        action: "halt",
        retryable: false,
        rollback: false,
        reason: `non_recoverable:${code}`,
      };
    }

    const maxAttempts = step.retryPolicy?.maxAttempts ?? 1;
    const canAttemptMore = attempt < maxAttempts;

    // Never blindly retry a non-idempotent action if state might have changed.
    if (!step.idempotent && stateChanged !== false) {
      return {
        action: step.recovery?.rollback ? "rollback_and_halt" : "halt",
        retryable: false,
        rollback: Boolean(step.recovery?.rollback),
        reason: "non_idempotent_action_cannot_retry",
      };
    }

    if (canAttemptMore && (transient || step.idempotent)) {
      return {
        action: "retry",
        retryable: true,
        delayMs: step.retryPolicy?.backoffMs ?? 50,
        rollback: false,
        reason: `safe_retry_attempt_${attempt + 1}`,
      };
    }

    if (step.recovery?.strategy === "rollback" && step.recovery?.rollbackAction) {
      return {
        action: "rollback_and_halt",
        retryable: false,
        rollback: true,
        rollbackAction: step.recovery.rollbackAction,
        reason: "recovery_policy_rollback",
      };
    }

    return {
      action: "halt",
      retryable: false,
      rollback: false,
      reason: canAttemptMore ? "not_transient" : "retry_budget_exhausted",
    };
  }
}

module.exports = { RecoveryEngine };
