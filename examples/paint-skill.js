"use strict";

/**
 * Example desktop skill: Open Windows Paint, select the Rectangle tool,
 * select Blue color, draw a rectangle on the canvas, and verify locally.
 * Zero browser / CDP dependency.
 */
const paintDrawRectangleSkill = {
  skillId: "skill_paint_draw_rectangle",
  name: "Paint — Draw Colored Shape",
  description: "Opens Windows Paint, selects shape and color via UIA, draws on canvas, and verifies locally.",
  appId: "paint",
  intentPattern: "create_shape",
  riskLevel: "low",
  version: "1.0.0",
  compatibilityMetadata: {
    platform: "win32",
    minAppVersion: "11.0.0",
    requiredParams: ["shape", "color"],
  },
  dagDefinition: {
    id: "dag_paint_draw_shape",
    version: "1.0.0",
    application: "paint",
    steps: [
      {
        id: "step_001_resolve_paint",
        type: "app_resolve",
        target: { application: "paint" },
        action: { name: "resolve" },
        riskLevel: "low",
        idempotent: true,
      },
      {
        id: "step_002_launch_paint",
        type: "app_ensure_running",
        target: { application: "paint" },
        action: { name: "launch" },
        dependsOn: ["step_001_resolve_paint"],
        postconditions: [
          { type: "process_running", method: "process", target: "paint", operator: "equals", value: true },
        ],
        timeoutMs: 8000,
        riskLevel: "low",
        idempotent: true,
      },
      {
        id: "step_003_focus_paint",
        type: "window_resolve",
        target: { application: "paint" },
        action: { name: "focus" },
        dependsOn: ["step_002_launch_paint"],
        postconditions: [
          { type: "window_active", method: "win32", target: "paint", operator: "equals", value: true },
        ],
        timeoutMs: 5000,
        riskLevel: "low",
        idempotent: true,
      },
      {
        id: "step_004_select_shape",
        type: "ui_action",
        target: { application: "paint", nodeId: "shape_{{shape}}", role: "button", name: "{{shape}}" },
        action: { name: "select", value: "{{shape}}" },
        dependsOn: ["step_003_focus_paint"],
        postconditions: [
          { type: "ui_selected", method: "uia", target: "shape_{{shape}}", selector: { application: "paint", role: "button", name: "{{shape}}" }, operator: "equals", value: true },
        ],
        timeoutMs: 3000,
        riskLevel: "low",
        idempotent: true,
      },
      {
        id: "step_005_select_color",
        type: "ui_action",
        target: { application: "paint", nodeId: "color_{{color}}", role: "button", name: "{{color}}" },
        action: { name: "select", value: "{{color}}" },
        dependsOn: ["step_003_focus_paint"],
        postconditions: [
          { type: "ui_selected", method: "uia", target: "color_{{color}}", selector: { application: "paint", role: "button", name: "{{color}}" }, operator: "equals", value: true },
        ],
        timeoutMs: 3000,
        riskLevel: "low",
        idempotent: true,
      },
      {
        id: "step_006_draw_canvas",
        type: "input_action",
        target: { application: "paint", name: "Canvas" },
        action: { name: "drag", coordinateSpace: "target_relative", from: { x: 0.15, y: 0.15 }, to: { x: 0.75, y: 0.7 } },
        dependsOn: ["step_004_select_shape", "step_005_select_color"],
        postconditions: [
          { type: "visual_region_non_background", method: "local_vision", target: "paint.canvasModified", selector: { application: "paint", name: "Canvas" }, minNonBackgroundSamples: 2, operator: "gte", value: 2 },
        ],
        timeoutMs: 5000,
        riskLevel: "medium",
        idempotent: false,
      },
    ],
  },
};

module.exports = { paintDrawRectangleSkill };
