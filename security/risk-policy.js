"use strict";

/**
 * RiskPolicy — Evaluates the risk level of a DAG step based on step type,
 * action, target, and declared risk level. Never trusts a lower declared risk
 * than what the operation intrinsically warrants.
 */
const { highestRisk } = require("../core/schemas");

const HIGH_RISK_PATTERNS = [
  /\b(delete|remove|erase|format|wipe|uninstall|purge)\b/i,
  /\b(send|post|publish|submit|pay|purchase|transfer|checkout|order|book)\b/i,
  /\b(grant|elevate|admin|security|firewall|registry|password)\b/i,
];

const MEDIUM_RISK_ACTIONS = new Set([
  "type",
  "set_value",
  "fill_input",
  "drag",
  "press",
]);

class RiskPolicy {
  constructor(options = {}) {
    this.requireApprovalForHigh = options.requireApprovalForHigh !== false;
    this.requireApprovalForMedium = Boolean(options.requireApprovalForMedium);
  }

  evaluate(step, context = {}) {
    const inferred = this._inferIntrinsicRisk(step, context);
    const effectiveRisk = highestRisk([step.riskLevel || "low", inferred]);

    let requiresApproval = false;
    let reason = "allowed_low_risk";

    if (effectiveRisk === "high" && this.requireApprovalForHigh) {
      requiresApproval = true;
      reason = "high_risk_requires_explicit_approval";
    } else if (effectiveRisk === "medium" && this.requireApprovalForMedium) {
      requiresApproval = true;
      reason = "medium_risk_requires_approval";
    } else if (effectiveRisk === "medium") {
      reason = "allowed_medium_risk";
    }

    return {
      riskLevel: effectiveRisk,
      declaredRisk: step.riskLevel || "low",
      inferredRisk: inferred,
      requiresApproval,
      reason,
    };
  }

  _inferIntrinsicRisk(step) {
    const targetText = [
      step.target?.name,
      step.target?.nodeId,
      step.target?.label,
      step.action?.name,
      step.action?.text,
      step.metadata?.label,
    ]
      .filter(Boolean)
      .join(" ");

    if (HIGH_RISK_PATTERNS.some((re) => re.test(targetText))) {
      return "high";
    }
    if (MEDIUM_RISK_ACTIONS.has(step.action?.name)) {
      return "medium";
    }
    return "low";
  }
}

module.exports = { RiskPolicy };
