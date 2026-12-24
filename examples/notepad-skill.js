"use strict";

/**
 * Example desktop skill #2: Open Windows Notepad, type text, and verify locally.
 * Demonstrates GIC works across general Windows desktop apps without Browser/CDP.
 */
const notepadTypeTextSkill = {
  skillId: "skill_notepad_type_text",
  name: "Notepad — Open and Type Text",
  description: "Opens Windows Notepad, focuses the window, types provided text, and verifies app state locally.",
  appId: "notepad",
  intentPattern: "type_text",
  riskLevel: "medium",
  version: "1.0.0",
  compatibilityMetadata: {
    platform: "win32",
    requiredParams: ["text"],
  },
  dagDefinition: {
    id: "dag_notepad_type_text",
    version: "1.0.0",
    application: "notepad",
    steps: [
      {
        id: "step_001_resolve_notepad",
        type: "app_resolve",
        target: { application: "notepad" },
        action: { name: "resolve" },
        riskLevel: "low",
        idempotent: true,
      },
      {
        id: "step_002_launch_notepad",
        type: "app_ensure_running",
        target: { application: "notepad" },
        action: { name: "launch" },
        dependsOn: ["step_001_resolve_notepad"],
        postconditions: [
          { type: "process_running", method: "process", target: "notepad", operator: "equals", value: true },
        ],
        timeoutMs: 8000,
        riskLevel: "low",
        idempotent: true,
      },
      {
        id: "step_003_focus_notepad",
        type: "window_resolve",
        target: { application: "notepad" },
        action: { name: "focus" },
        dependsOn: ["step_002_launch_notepad"],
        postconditions: [
          { type: "window_active", method: "win32", target: "notepad", operator: "equals", value: true },
        ],
        timeoutMs: 5000,
        riskLevel: "low",
        idempotent: true,
      },
      {
        id: "step_004_type_text",
        type: "input_action",
        target: { application: "notepad", nodeId: "editor" },
        action: { name: "type", text: "{{text}}" },
        dependsOn: ["step_003_focus_notepad"],
        postconditions: [
          { type: "ui_text_contains", method: "uia", target: "notepad.text", selector: { application: "notepad", role: "edit" }, operator: "contains", value: "{{text}}" },
        ],
        timeoutMs: 5000,
        riskLevel: "medium",
        idempotent: false,
      },
    ],
  },
};

module.exports = { notepadTypeTextSkill };
