"use strict";

/**
 * GhostIntentCompiler — Compiles a high-level intent + matched skill (or built-in
 * deterministic template) into a validated, executable DAG.
 * Never executes code or OS actions directly.
 */
const { randomUUID } = require("node:crypto");
const { validateDAG, highestRisk } = require("./schemas");

function substituteTemplates(value, params = {}) {
  if (typeof value === "string") {
    return value.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (match, key) => {
      if (Object.hasOwn(params, key) && params[key] !== undefined) {
        return String(params[key]);
      }
      return match;
    });
  }
  if (Array.isArray(value)) {
    return value.map((item) => substituteTemplates(item, params));
  }
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = substituteTemplates(v, params);
    }
    return out;
  }
  return value;
}

class GhostIntentCompiler {
  constructor(options = {}) {
    this.templates = new Map();
    if (options.registerDefaults !== false) {
      this._registerDefaultTemplates();
    }
  }

  registerTemplate(intentName, builder) {
    this.templates.set(intentName.toLowerCase(), builder);
  }

  compile(intent, skill = null, context = {}) {
    const params = {
      ...(intent?.entities || {}),
      ...(intent?.params || {}),
      ...(context?.params || {}),
      application: intent?.application || skill?.appId || context?.activeApplication || undefined,
    };

    let rawDag;
    let source;

    if (skill && skill.dagDefinition) {
      rawDag = {
        ...skill.dagDefinition,
        id: skill.dagDefinition.id || `dag_${skill.skillId}_${randomUUID().slice(0, 8)}`,
        version: skill.version || "1.0.0",
        application: skill.appId || params.application || null,
        steps: substituteTemplates(skill.dagDefinition.steps, params),
        preconditions: substituteTemplates(skill.preconditions || [], params),
        postconditions: substituteTemplates(skill.postconditions || [], params),
        riskLevel: highestRisk([skill.riskLevel || "low", skill.dagDefinition.riskLevel || "low"]),
        metadata: {
          ...(skill.dagDefinition.metadata || {}),
          skillId: skill.skillId,
          skillName: skill.name,
          compiledAt: Date.now(),
        },
      };
      source = "skill";
    } else if (intent && this.templates.has(intent.intent)) {
      rawDag = this.templates.get(intent.intent)(intent, params, context);
      source = "template";
    } else {
      return {
        compiled: false,
        reason: "no_skill_or_template",
        dag: null,
        source: null,
      };
    }

    const validatedDag = validateDAG(rawDag);

    return {
      compiled: true,
      source,
      skillId: skill?.skillId || null,
      skillVersion: skill?.version || validatedDag.version,
      dag: validatedDag,
    };
  }

  _registerDefaultTemplates() {
    this.registerTemplate("open_application", (intent, params) => {
      const app = params.application;
      if (!app) {
        throw new Error("open_application requires target application");
      }
      return {
        id: `dag_open_${app}_${randomUUID().slice(0, 6)}`,
        version: "1.0.0",
        application: app,
        steps: [
          {
            id: "step_resolve_app",
            type: "app_resolve",
            target: { application: app },
            action: { name: "resolve" },
            riskLevel: "low",
            idempotent: true,
          },
          {
            id: "step_ensure_running",
            type: "app_ensure_running",
            target: { application: app },
            action: { name: "launch" },
            dependsOn: ["step_resolve_app"],
            postconditions: [
              { type: "process_running", method: "process", target: app, operator: "equals", value: true },
            ],
            timeoutMs: 10000,
            riskLevel: "low",
            idempotent: true,
          },
          {
            id: "step_resolve_window",
            type: "window_resolve",
            target: { application: app },
            action: { name: "focus" },
            dependsOn: ["step_ensure_running"],
            postconditions: [
              { type: "window_active", method: "win32", target: app, operator: "equals", value: true },
            ],
            timeoutMs: 5000,
            riskLevel: "low",
            idempotent: true,
          },
        ],
      };
    });

    this.registerTemplate("navigate_url", (intent, params) => {
      const app = params.application || "browser";
      const url = params.url;
      if (!url) {
        throw new Error("navigate_url requires url parameter");
      }
      return {
        id: `dag_nav_${randomUUID().slice(0, 6)}`,
        version: "1.0.0",
        application: app,
        steps: [
          {
            id: "step_resolve_app",
            type: "app_resolve",
            target: { application: app },
            action: { name: "resolve" },
            riskLevel: "low",
            idempotent: true,
          },
          {
            id: "step_ensure_running",
            type: "app_ensure_running",
            target: { application: app },
            action: { name: "launch" },
            dependsOn: ["step_resolve_app"],
            riskLevel: "low",
            idempotent: true,
          },
          {
            id: "step_resolve_window",
            type: "window_resolve",
            target: { application: app },
            action: { name: "focus" },
            dependsOn: ["step_ensure_running"],
            riskLevel: "low",
            idempotent: true,
          },
          {
            id: "step_navigate",
            type: "browser_action",
            target: { application: app },
            action: { name: "navigate", url },
            dependsOn: ["step_resolve_window"],
            postconditions: [
              { type: "url_matches", method: "dom", target: "url", operator: "contains", value: url },
            ],
            timeoutMs: 10000,
            riskLevel: "low",
            idempotent: true,
          },
        ],
      };
    });
  }
}

module.exports = { GhostIntentCompiler, substituteTemplates };
