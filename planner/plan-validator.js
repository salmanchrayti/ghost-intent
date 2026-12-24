"use strict";

/**
 * PlanValidator — Validates any declarative DAG returned by an external Cloud or Local SLM
 * planner before allowing it to enter the VM or SkillRegistry.
 * Rejects arbitrary code, shell commands, unknown step types, cycles, and forbidden keys.
 */
const { validateDAG, assertNoForbiddenKeys, SchemaValidationError } = require("../core/schemas");

class PlanValidator {
  validateExternalPlan(plan) {
    if (!plan || typeof plan !== "object") {
      throw new SchemaValidationError("External plan must be a JSON object", "INVALID_PLAN");
    }
    // Deep scan before DAG validation to reject any code/shell payloads immediately.
    assertNoForbiddenKeys(plan, "external_plan");

    const dagPayload = plan.dag || plan;
    const validatedDag = validateDAG(dagPayload);

    return {
      valid: true,
      dag: validatedDag,
      name: typeof plan.name === "string" ? plan.name : null,
      description: typeof plan.description === "string" ? plan.description : null,
      intentPattern: typeof plan.intentPattern === "string" ? plan.intentPattern.toLowerCase() : null,
    };
  }
}

module.exports = { PlanValidator };
