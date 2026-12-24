"use strict";

/**
 * SkillMatcher — Context-aware matching between an interpreted intent and registered skills.
 * Checks application compatibility, skill version compatibility, preconditions,
 * confidence scoring, and ambiguity detection (never picks arbitrarily between close matches).
 */
const { isCompatible } = require("../skills/skill-versioning");

class SkillMatcher {
  constructor(skillRegistry, options = {}) {
    this.registry = skillRegistry;
    this.minConfidence = options.minConfidence ?? 0.6;
    this.ambiguityMargin = options.ambiguityMargin ?? 0.08;
  }

  match(intent, context = {}) {
    if (!intent || !intent.intent || intent.intent === "unknown") {
      return {
        matched: false,
        reason: "unknown_intent",
        skill: null,
        candidates: [],
        ambiguous: false,
        confidence: 0,
      };
    }

    const appId = intent.application || context.activeApplication || null;
    const candidates = this.registry.findCandidates({
      appId,
      intentPattern: intent.intent,
    });

    if (candidates.length === 0) {
      return {
        matched: false,
        reason: "no_skill_found",
        skill: null,
        candidates: [],
        ambiguous: false,
        confidence: 0,
      };
    }

    // Do not infer the target application's platform from the Node host process.
    // The engine may run in a test harness, container, remote host, or cross-platform
    // planner while targeting a different OS. Platform compatibility is enforced
    // only when the caller or an application probe supplies an explicit platform.
    const appInfo = context.appInfo || (appId
      ? {
          appId,
          version: context.appVersion,
          ...(context.platform ? { platform: context.platform } : {}),
        }
      : null);

    const scored = [];
    const rejected = [];

    for (const skill of candidates) {
      const compat = isCompatible(skill, appInfo);
      if (!compat.compatible) {
        rejected.push({ skillId: skill.skillId, reason: compat.reason });
        continue;
      }

      const precondResult = this._checkPreconditions(skill.preconditions, context.state || {});
      if (!precondResult.passed) {
        rejected.push({
          skillId: skill.skillId,
          reason: `precondition_failed: ${precondResult.failedReason}`,
        });
        continue;
      }

      const score = this._score(skill, intent, context);
      scored.push({ skill, score, precondResult });
    }

    if (scored.length === 0) {
      return {
        matched: false,
        reason: "no_compatible_skill",
        skill: null,
        candidates: [],
        rejected,
        ambiguous: false,
        confidence: 0,
      };
    }

    scored.sort((a, b) => b.score - a.score);
    const best = scored[0];

    if (best.score < this.minConfidence) {
      return {
        matched: false,
        reason: "low_confidence",
        skill: null,
        candidates: scored,
        rejected,
        ambiguous: false,
        confidence: best.score,
      };
    }

    if (scored.length > 1 && best.score - scored[1].score < this.ambiguityMargin) {
      return {
        matched: false,
        reason: "ambiguous_match",
        skill: null,
        candidates: scored,
        rejected,
        ambiguous: true,
        confidence: best.score,
      };
    }

    return {
      matched: true,
      reason: "exact_match",
      skill: best.skill,
      candidates: scored,
      rejected,
      ambiguous: false,
      confidence: best.score,
    };
  }

  _checkPreconditions(preconditions = [], state = {}) {
    if (!Array.isArray(preconditions) || preconditions.length === 0) {
      return { passed: true };
    }
    for (const cond of preconditions) {
      if (cond.type === "app_installed" && state.installedApps) {
        if (!state.installedApps.includes(cond.app)) {
          return { passed: false, failedReason: `app_not_installed:${cond.app}` };
        }
      }
      if (cond.type === "window_active" && state.activeWindow !== undefined) {
        if (cond.value && state.activeWindow !== cond.value) {
          return { passed: false, failedReason: `window_not_active:${cond.value}` };
        }
      }
      if (cond.type === "state_equals" && cond.key) {
        if (state[cond.key] !== cond.value) {
          return { passed: false, failedReason: `state_mismatch:${cond.key}` };
        }
      }
    }
    return { passed: true };
  }

  _score(skill, intent, context) {
    let score = 0;

    // Exact intent pattern match.
    if (skill.intentPattern.toLowerCase() === intent.intent.toLowerCase()) {
      score += 0.55;
    }

    // Application match.
    if (skill.appId && intent.application && skill.appId.toLowerCase() === intent.application.toLowerCase()) {
      score += 0.25;
    } else if (!skill.appId) {
      score += 0.1;
    }

    // Reliability bonus from historical executions.
    const total = skill.successCount + skill.failureCount;
    if (total > 0) {
      const rate = skill.successCount / total;
      score += 0.15 * rate;
    } else {
      score += 0.08;
    }

    // Intent confidence factor.
    score += 0.05 * (intent.confidence ?? 1.0);

    // Context parameter match bonus.
    if (context.requireParamsMatch && skill.compatibilityMetadata?.requiredParams) {
      const missing = skill.compatibilityMetadata.requiredParams.filter(
        (p) => intent.params?.[p] === undefined,
      );
      if (missing.length > 0) score -= 0.25 * missing.length;
    }

    return Math.max(0, Math.min(1, Number(score.toFixed(4))));
  }
}

module.exports = { SkillMatcher };
