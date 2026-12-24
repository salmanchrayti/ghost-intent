"use strict";

/**
 * PatternDetector — Groups recorded Shadow Mode events, filters noise,
 * detects repeated sequences, and emits skill PROPOSALS requiring explicit user approval.
 * Never auto-registers skills without approval.
 */
const { randomUUID } = require("node:crypto");

class PatternDetector {
  constructor(options = {}) {
    this.minOccurrences = options.minOccurrences ?? 2;
  }

  detectProposals(events = []) {
    if (!Array.isArray(events) || events.length === 0) return [];

    // Group events by sessionId + application.
    const sessions = new Map();
    for (const ev of events) {
      if (!ev?.action?.name || ev.action.name === "noop") continue;
      const key = `${ev.sessionId || "default"}::${ev.application || "unknown"}`;
      if (!sessions.has(key)) sessions.set(key, []);
      sessions.get(key).push(ev);
    }

    // Build canonical action signatures per session.
    const patternCounts = new Map();
    for (const [key, list] of sessions.entries()) {
      const app = key.split("::")[1];
      const signature = `${app}|${list.map((e) => `${e.action.type}:${e.action.name}:${e.action.target?.nodeId || e.action.target?.name || "*"}`).join("->")}`;
      if (!patternCounts.has(signature)) {
        patternCounts.set(signature, { app, events: list, count: 0 });
      }
      patternCounts.get(signature).count += 1;
    }

    const proposals = [];
    for (const [signature, entry] of patternCounts.entries()) {
      if (entry.count < this.minOccurrences) continue;

      const steps = entry.events.map((ev, i) => ({
        id: `step_${String(i + 1).padStart(3, "0")}`,
        type: ev.action.type || "ui_action",
        target: { application: entry.app, ...(ev.action.target || {}) },
        action: { name: ev.action.name },
        dependsOn: i > 0 ? [`step_${String(i).padStart(3, "0")}`] : [],
        riskLevel: "low",
      }));

      proposals.push({
        proposalId: `prop_${randomUUID().slice(0, 10)}`,
        requiresUserApproval: true,
        approved: false,
        occurrences: entry.count,
        application: entry.app === "unknown" ? null : entry.app,
        signature,
        suggestedSkill: {
          name: `Observed ${entry.app} workflow (${steps.length} steps)`,
          appId: entry.app === "unknown" ? null : entry.app,
          intentPattern: `observed_${entry.app}_workflow`,
          preconditions: entry.events[0]?.beforeState
            ? [{ type: "state_equals", key: "fingerprint", value: entry.events[0].beforeState }]
            : [],
          dagDefinition: {
            version: "1.0.0",
            application: entry.app === "unknown" ? null : entry.app,
            steps,
          },
          postconditions: entry.events[entry.events.length - 1]?.afterState
            ? [{ type: "state_equals", key: "fingerprint", value: entry.events[entry.events.length - 1].afterState }]
            : [],
          riskLevel: "low",
        },
      });
    }

    return proposals;
  }
}

module.exports = { PatternDetector };
