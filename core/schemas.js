"use strict";

/**
 * Canonical schemas, enums, and validators for Ghost Intent Compiler (GIC).
 * Zero external dependencies. CommonJS compatible with Node >=22.13.0.
 */

const RISK_LEVELS = Object.freeze(["low", "medium", "high"]);

const STEP_TYPES = Object.freeze([
  "app_resolve",
  "app_ensure_running",
  "window_resolve",
  "ui_action",
  "input_action",
  "browser_action",
  "vision_action",
  "verify_state",
  "wait",
  "noop",
]);

const ALLOWED_ACTIONS = Object.freeze({
  app_resolve: ["resolve"],
  app_ensure_running: ["launch", "focus"],
  window_resolve: ["resolve", "focus", "maximize", "minimize", "restore"],
  ui_action: [
    "activate",
    "invoke",
    "select",
    "toggle",
    "set_value",
    "expand",
    "collapse",
    "read_property",
    "focus",
    "click_node",
  ],
  input_action: [
    "click",
    "double_click",
    "right_click",
    "drag",
    "move",
    "scroll",
    "press",
    "type",
  ],
  browser_action: [
    "navigate",
    "click_element",
    "fill_input",
    "read_element",
    "wait_for_selector",
    "verify_url",
  ],
  vision_action: ["locate_text", "locate_region", "ocr_read"],
  verify_state: [
    "check_accessibility",
    "check_dom",
    "check_window",
    "check_process",
    "check_file",
    "check_app_state",
    "check_local_vision",
    "check_patch",
  ],
  wait: ["delay", "until_idle"],
  noop: ["noop"],
});

const VERIFICATION_METHODS = Object.freeze([
  "accessibility",
  "dom",
  "uia",
  "win32",
  "file_system",
  "process",
  "app_state",
  "local_ocr",
  "local_vision",
  "patch_diff",
]);

const FORBIDDEN_CODE_KEYS = Object.freeze([
  "eval",
  "script",
  "code",
  "shell",
  "command",
  "exec",
  "spawn",
  "javascript",
  "js",
  "powershell",
  "cmd",
  "bash",
  "__proto__",
  "constructor",
  "prototype",
]);

const SENSITIVE_FIELD_PATTERNS = [
  /pass(word|phrase|wd)?/i,
  /secret/i,
  /api[_-]?key/i,
  /access[_-]?token/i,
  /refresh[_-]?token/i,
  /bearer/i,
  /credential/i,
  /private[_-]?key/i,
  /ssn|credit[_-]?card|cvv/i,
];

const ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/;

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isSensitiveKey(key) {
  return SENSITIVE_FIELD_PATTERNS.some((re) => re.test(String(key)));
}

function sanitizeForLog(value, depth = 0) {
  if (depth > 8) return "[TRUNCATED]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    if (/(?:sk-[a-zA-Z0-9]{16,}|AIza[a-zA-Z0-9_-]{20,}|ghp_[a-zA-Z0-9]{20,}|Bearer\s+[a-zA-Z0-9._-]+)/.test(value)) {
      return "[REDACTED_SECRET]";
    }
    return value;
  }
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => sanitizeForLog(item, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (isSensitiveKey(k)) {
      out[k] = "[REDACTED]";
    } else {
      out[k] = sanitizeForLog(v, depth + 1);
    }
  }
  return out;
}

function assertNoForbiddenKeys(obj, path = "$") {
  if (obj === null || typeof obj !== "object") return;
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      assertNoForbiddenKeys(obj[i], `${path}[${i}]`);
    }
    return;
  }
  for (const key of Object.keys(obj)) {
    const lower = key.toLowerCase();
    if (FORBIDDEN_CODE_KEYS.includes(lower)) {
      throw new SchemaValidationError(`Forbidden key "${key}" at ${path}`, "FORBIDDEN_KEY");
    }
    assertNoForbiddenKeys(obj[key], `${path}.${key}`);
  }
}

class SchemaValidationError extends Error {
  constructor(message, code = "SCHEMA_VALIDATION_ERROR", details = null) {
    super(message);
    this.name = "SchemaValidationError";
    this.code = code;
    this.details = details;
  }
}

function validateCondition(cond, label = "condition") {
  if (!isPlainObject(cond)) {
    throw new SchemaValidationError(`${label} must be an object`);
  }
  if (typeof cond.type !== "string" || !cond.type) {
    throw new SchemaValidationError(`${label}.type is required`);
  }
  if (cond.method && !VERIFICATION_METHODS.includes(cond.method)) {
    throw new SchemaValidationError(
      `Unsupported verification method "${cond.method}" in ${label}`,
      "UNSUPPORTED_VERIFICATION_METHOD",
    );
  }
  if (cond.operator !== undefined) {
    const allowedOps = ["equals", "not_equals", "exists", "not_exists", "contains", "matches", "gte", "lte", "changed"];
    if (!allowedOps.includes(cond.operator)) {
      throw new SchemaValidationError(`Unsupported condition operator "${cond.operator}" in ${label}`);
    }
  }
  assertNoForbiddenKeys(cond, label);
  return cond;
}

function validateStep(step, index = 0) {
  const path = `steps[${index}]`;
  if (!isPlainObject(step)) {
    throw new SchemaValidationError(`${path} must be an object`);
  }
  assertNoForbiddenKeys(step, path);

  if (typeof step.id !== "string" || !ID_RE.test(step.id)) {
    throw new SchemaValidationError(`${path}.id must be a valid identifier`);
  }
  if (!STEP_TYPES.includes(step.type)) {
    throw new SchemaValidationError(
      `Unsupported step type "${step.type}" at ${path}`,
      "UNSUPPORTED_STEP_TYPE",
    );
  }
  if (!isPlainObject(step.action) || typeof step.action.name !== "string") {
    throw new SchemaValidationError(`${path}.action.name is required`);
  }
  const allowed = ALLOWED_ACTIONS[step.type];
  if (!allowed || !allowed.includes(step.action.name)) {
    throw new SchemaValidationError(
      `Unsupported action "${step.action.name}" for step type "${step.type}" at ${path}`,
      "UNSUPPORTED_ACTION",
    );
  }
  if (step.target !== undefined && !isPlainObject(step.target)) {
    throw new SchemaValidationError(`${path}.target must be an object`);
  }
  if (step.dependsOn !== undefined) {
    if (!Array.isArray(step.dependsOn) || !step.dependsOn.every((d) => typeof d === "string" && ID_RE.test(d))) {
      throw new SchemaValidationError(`${path}.dependsOn must be an array of valid step IDs`);
    }
  }
  if (step.preconditions !== undefined) {
    if (!Array.isArray(step.preconditions)) {
      throw new SchemaValidationError(`${path}.preconditions must be an array`);
    }
    step.preconditions.forEach((c, i) => validateCondition(c, `${path}.preconditions[${i}]`));
  }
  if (step.postconditions !== undefined) {
    if (!Array.isArray(step.postconditions)) {
      throw new SchemaValidationError(`${path}.postconditions must be an array`);
    }
    step.postconditions.forEach((c, i) => validateCondition(c, `${path}.postconditions[${i}]`));
  }
  const timeoutMs = step.timeoutMs ?? 5000;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 120000) {
    throw new SchemaValidationError(`${path}.timeoutMs must be between 1 and 120000`);
  }
  const riskLevel = step.riskLevel ?? "low";
  if (!RISK_LEVELS.includes(riskLevel)) {
    throw new SchemaValidationError(`${path}.riskLevel must be one of ${RISK_LEVELS.join(", ")}`);
  }
  const idempotent = step.idempotent !== undefined ? Boolean(step.idempotent) : defaultIdempotency(step);
  const retryPolicy = isPlainObject(step.retryPolicy)
    ? {
        maxAttempts: Math.max(1, Math.min(5, Math.floor(step.retryPolicy.maxAttempts ?? 1))),
        backoffMs: Math.max(0, Math.min(10000, Math.floor(step.retryPolicy.backoffMs ?? 50))),
      }
    : { maxAttempts: 1, backoffMs: 0 };

  return {
    id: step.id,
    type: step.type,
    target: step.target ? { ...step.target } : {},
    action: { ...step.action },
    dependsOn: step.dependsOn ? [...new Set(step.dependsOn)] : [],
    preconditions: step.preconditions ? step.preconditions.map((c) => ({ ...c })) : [],
    postconditions: step.postconditions ? step.postconditions.map((c) => ({ ...c })) : [],
    timeoutMs,
    retryPolicy,
    recovery: isPlainObject(step.recovery) ? { ...step.recovery } : null,
    riskLevel,
    idempotent,
    parallelSafe: step.parallelSafe === true,
    metadata: isPlainObject(step.metadata) ? { ...step.metadata } : {},
  };
}

function defaultIdempotency(step) {
  if (["app_resolve", "window_resolve", "verify_state", "wait", "noop", "vision_action"].includes(step.type)) {
    return true;
  }
  if (step.type === "ui_action" && ["read_property", "focus", "select"].includes(step.action?.name)) {
    return true;
  }
  if (step.type === "browser_action" && ["read_element", "wait_for_selector", "verify_url"].includes(step.action?.name)) {
    return true;
  }
  return false;
}

function validateDAG(dag) {
  if (!isPlainObject(dag)) {
    throw new SchemaValidationError("DAG must be an object");
  }
  assertNoForbiddenKeys(dag, "dag");
  if (!Array.isArray(dag.steps) || dag.steps.length === 0) {
    throw new SchemaValidationError("DAG must contain a non-empty steps array", "EMPTY_DAG");
  }
  if (dag.steps.length > 200) {
    throw new SchemaValidationError("DAG exceeds maximum allowed step count (200)", "DAG_TOO_LARGE");
  }

  const seen = new Set();
  const normalizedSteps = dag.steps.map((s, i) => {
    const step = validateStep(s, i);
    if (seen.has(step.id)) {
      throw new SchemaValidationError(`Duplicate step ID "${step.id}"`, "DUPLICATE_STEP_ID");
    }
    seen.add(step.id);
    return step;
  });

  // Verify dependency targets exist.
  for (const step of normalizedSteps) {
    for (const dep of step.dependsOn) {
      if (!seen.has(dep)) {
        throw new SchemaValidationError(
          `Step "${step.id}" depends on unknown step "${dep}"`,
          "UNKNOWN_DEPENDENCY",
        );
      }
      if (dep === step.id) {
        throw new SchemaValidationError(`Step "${step.id}" cannot depend on itself`, "CYCLE_DETECTED");
      }
    }
  }

  // Kahn's algorithm for cycle detection & topological ordering.
  const order = topologicalSort(normalizedSteps);

  const riskLevel = highestRisk(normalizedSteps.map((s) => s.riskLevel));

  return {
    id: typeof dag.id === "string" && ID_RE.test(dag.id) ? dag.id : null,
    version: typeof dag.version === "string" ? dag.version : "1.0.0",
    application: typeof dag.application === "string" ? dag.application : null,
    steps: normalizedSteps,
    executionOrder: order,
    riskLevel: dag.riskLevel && RISK_LEVELS.includes(dag.riskLevel)
      ? highestRisk([dag.riskLevel, riskLevel])
      : riskLevel,
    preconditions: Array.isArray(dag.preconditions)
      ? dag.preconditions.map((c, i) => validateCondition(c, `dag.preconditions[${i}]`))
      : [],
    postconditions: Array.isArray(dag.postconditions)
      ? dag.postconditions.map((c, i) => validateCondition(c, `dag.postconditions[${i}]`))
      : [],
    metadata: isPlainObject(dag.metadata) ? { ...dag.metadata } : {},
  };
}

function topologicalSort(steps) {
  const inDegree = new Map();
  const dependents = new Map();
  for (const s of steps) {
    inDegree.set(s.id, s.dependsOn.length);
    dependents.set(s.id, []);
  }
  for (const s of steps) {
    for (const dep of s.dependsOn) {
      dependents.get(dep).push(s.id);
    }
  }
  const queue = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }
  const order = [];
  while (queue.length > 0) {
    const id = queue.shift();
    order.push(id);
    for (const next of dependents.get(id)) {
      const deg = inDegree.get(next) - 1;
      inDegree.set(next, deg);
      if (deg === 0) queue.push(next);
    }
  }
  if (order.length !== steps.length) {
    throw new SchemaValidationError("Cycle detected in DAG dependencies", "CYCLE_DETECTED");
  }
  return order;
}

function highestRisk(levels) {
  let max = 0;
  for (const level of levels) {
    const idx = RISK_LEVELS.indexOf(level);
    if (idx > max) max = idx;
  }
  return RISK_LEVELS[max];
}

function validateStructuredIntent(intent) {
  if (!isPlainObject(intent)) {
    throw new SchemaValidationError("Intent must be an object");
  }
  assertNoForbiddenKeys(intent, "intent");
  if (typeof intent.intent !== "string" || !intent.intent.trim()) {
    throw new SchemaValidationError("intent.intent must be a non-empty string");
  }
  return {
    intent: intent.intent.trim().toLowerCase(),
    application: typeof intent.application === "string" ? intent.application.trim().toLowerCase() : null,
    entities: isPlainObject(intent.entities) ? { ...intent.entities } : {},
    params: isPlainObject(intent.params) ? { ...intent.params } : {},
    rawText: typeof intent.rawText === "string" ? intent.rawText : null,
    confidence: typeof intent.confidence === "number" ? Math.max(0, Math.min(1, intent.confidence)) : 1.0,
    language: typeof intent.language === "string" ? intent.language : "auto",
  };
}

module.exports = {
  RISK_LEVELS,
  STEP_TYPES,
  ALLOWED_ACTIONS,
  VERIFICATION_METHODS,
  FORBIDDEN_CODE_KEYS,
  SchemaValidationError,
  isPlainObject,
  isSensitiveKey,
  sanitizeForLog,
  assertNoForbiddenKeys,
  validateCondition,
  validateStep,
  validateDAG,
  topologicalSort,
  highestRisk,
  validateStructuredIntent,
};
