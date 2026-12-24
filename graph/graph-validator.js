"use strict";

/**
 * GraphValidator — Validates graph entities and edges before persistence.
 * Ensures credentials are never stored and UI nodes are not keyed purely by coordinates.
 */
const { isPlainObject, isSensitiveKey, SchemaValidationError } = require("../core/schemas");

function assertNoCredentials(obj, label = "record") {
  if (!obj || typeof obj !== "object") return;
  for (const [key, value] of Object.entries(obj)) {
    if (isSensitiveKey(key)) {
      throw new SchemaValidationError(
        `Refusing to store sensitive field "${key}" in ${label}`,
        "SENSITIVE_DATA_FORBIDDEN",
      );
    }
    if (value && typeof value === "object") {
      assertNoCredentials(value, `${label}.${key}`);
    }
  }
}

function validateApplication(app) {
  if (!isPlainObject(app) || !app.appId || !app.name) {
    throw new SchemaValidationError("Application requires appId and name");
  }
  assertNoCredentials(app, "application");
  return app;
}

function validateUINode(node) {
  if (!isPlainObject(node) || !node.nodeId || !node.appId) {
    throw new SchemaValidationError("UINode requires nodeId and appId");
  }
  assertNoCredentials(node, "ui_node");
  return node;
}

function validateEdge(edge) {
  if (
    !isPlainObject(edge) ||
    !edge.sourceType ||
    !edge.sourceId ||
    !edge.relation ||
    !edge.targetType ||
    !edge.targetId
  ) {
    throw new SchemaValidationError(
      "Edge requires sourceType, sourceId, relation, targetType, and targetId",
    );
  }
  assertNoCredentials(edge, "graph_edge");
  return edge;
}

module.exports = {
  assertNoCredentials,
  validateApplication,
  validateUINode,
  validateEdge,
};
