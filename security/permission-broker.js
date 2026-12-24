"use strict";

/**
 * PermissionBroker — Independent gatekeeper between the DAGExecutor and any Adapter.
 * Checks EmergencyStop, SandboxAdapter, RiskPolicy, and host approval callback.
 */
const { RiskPolicy } = require("./risk-policy");
const { SandboxAdapter } = require("./sandbox");

class PermissionBroker {
  constructor(options = {}) {
    this.emergencyStop = options.emergencyStop || null;
    this.riskPolicy = options.riskPolicy || new RiskPolicy(options.riskOptions);
    this.sandbox = options.sandbox || new SandboxAdapter(options.sandboxOptions);
    this.approveCallback = options.approve || null;
  }

  async authorize(step, context = {}) {
    if (this.emergencyStop) {
      if (this.emergencyStop.active) {
        return {
          allowed: false,
          code: "EMERGENCY_STOP",
          reason: `emergency_stop_active:${this.emergencyStop.reason}`,
          riskLevel: step.riskLevel || "low",
        };
      }
    }

    const sandboxCheck = this.sandbox.checkStep(step, context);
    if (!sandboxCheck.allowed) {
      return {
        allowed: false,
        code: sandboxCheck.code,
        reason: sandboxCheck.reason,
        riskLevel: step.riskLevel || "low",
      };
    }

    const evaluation = this.riskPolicy.evaluate(step, context);
    if (evaluation.requiresApproval) {
      if (typeof this.approveCallback !== "function") {
        return {
          allowed: false,
          code: "APPROVAL_REQUIRED",
          reason: evaluation.reason,
          riskLevel: evaluation.riskLevel,
        };
      }
      const approved = await this.approveCallback({
        step,
        riskLevel: evaluation.riskLevel,
        reason: evaluation.reason,
        context,
      });
      if (!approved) {
        return {
          allowed: false,
          code: "APPROVAL_DENIED",
          reason: "user_denied_action",
          riskLevel: evaluation.riskLevel,
        };
      }
    }

    return {
      allowed: true,
      code: null,
      reason: evaluation.reason,
      riskLevel: evaluation.riskLevel,
    };
  }
}

module.exports = { PermissionBroker };
