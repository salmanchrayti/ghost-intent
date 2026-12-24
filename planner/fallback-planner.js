"use strict";

/**
 * FallbackPlanner — Invoked ONLY when no local skill matches, the UI changed
 * structurally, or a task is genuinely new. Uses injectable provider adapters
 * (no API keys inside this module, never sends full screenshots automatically).
 */
const { PlanValidator } = require("./plan-validator");
const { PlannerCache } = require("./planner-cache");
const { sanitizeForLog } = require("../core/schemas");

class FallbackPlanner {
  constructor(options = {}) {
    this.localSlmProvider = options.localSlmProvider || null;
    this.cloudProvider = options.cloudProvider || null;
    this.validator = options.validator || new PlanValidator();
    this.cache = options.cache || new PlannerCache();
    this.allowCloudFallback = options.allowCloudFallback === true;
    this.metrics = options.metrics || null;
  }

  async plan(intent, context = {}, reason = "no_skill_found") {
    // 1. Check validated plan cache first.
    const cached = this.cache.get(intent);
    if (cached) {
      return {
        planned: true,
        source: "planner_cache",
        reason,
        plan: cached.plan,
        cloudCalled: false,
      };
    }

    // Minimal sanitized context — NEVER include full screenshots or secrets.
    const minimalContext = sanitizeForLog({
      application: intent?.application || context.activeApplication || null,
      appVersion: context.appVersion || null,
      reason,
      stateSummary: context.stateSummary || null,
      sendScreenshots: false,
    });

    // 2. Prefer Local SLM provider before any cloud provider.
    if (this.localSlmProvider && typeof this.localSlmProvider.plan === "function") {
      const rawPlan = await this.localSlmProvider.plan(intent, minimalContext);
      if (rawPlan) {
        const validated = this.validator.validateExternalPlan(rawPlan);
        this.cache.set(intent, validated);
        return {
          planned: true,
          source: "local_slm",
          reason,
          plan: validated,
          cloudCalled: false,
        };
      }
    }

    // 3. Cloud fallback only when explicitly enabled and injected by host.
    if (this.allowCloudFallback && this.cloudProvider && typeof this.cloudProvider.plan === "function") {
      this.metrics?.increment("cloudFallbacks");
      this.metrics?.increment("cloudApiCalls");
      const rawPlan = await this.cloudProvider.plan(intent, minimalContext);
      if (rawPlan) {
        const validated = this.validator.validateExternalPlan(rawPlan);
        this.cache.set(intent, validated);
        return {
          planned: true,
          source: "cloud_planner",
          reason,
          plan: validated,
          cloudCalled: true,
        };
      }
    }

    return {
      planned: false,
      source: null,
      reason: this.allowCloudFallback ? "no_planner_available" : "cloud_fallback_disabled",
      plan: null,
      cloudCalled: false,
    };
  }
}

module.exports = { FallbackPlanner };
