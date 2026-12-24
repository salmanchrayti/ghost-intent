"use strict";

/**
 * MockDesktopAdapter — Full in-memory desktop simulation adapter for offline testing
 * and benchmarking (supports Win32/UIA apps like Paint & Notepad, Browser, Local Vision).
 */
const { AutomationAdapter } = require("./adapter-interface");
const { STEP_TYPES } = require("../core/schemas");

class MockDesktopAdapter extends AutomationAdapter {
  constructor(options = {}) {
    super("mock_desktop", STEP_TYPES);
    this.status = "mock";
    this.runningApps = new Set(options.runningApps || []);
    this.activeWindow = options.activeWindow || null;
    this.uiState = new Map(Object.entries(options.uiState || {}));
    this.appState = new Map(Object.entries(options.appState || {}));
    this.currentUrl = options.currentUrl || null;
    this.files = new Map(Object.entries(options.files || {}));
    this.failOnceSteps = new Set(options.failOnceSteps || []);
    this.alwaysFailSteps = new Set(options.alwaysFailSteps || []);
    this.failVerifySteps = new Set(options.failVerifySteps || []);
    this.executedLog = [];
    this.stepDelayMs = options.stepDelayMs ?? 0;
  }

  async execute(step, { context, signal } = {}) {
    if (signal?.aborted) throw signal.reason || new Error("CANCELLED");

    if (this.stepDelayMs > 0) {
      await new Promise((resolve, reject) => {
        const t = setTimeout(resolve, this.stepDelayMs);
        signal?.addEventListener("abort", () => {
          clearTimeout(t);
          reject(signal.reason || new Error("CANCELLED"));
        }, { once: true });
      });
    }

    if (this.alwaysFailSteps.has(step.id)) {
      const err = new Error(`Simulated persistent failure on ${step.id}`);
      err.code = "SIMULATED_FAILURE";
      err.transient = false;
      throw err;
    }

    if (this.failOnceSteps.has(step.id)) {
      this.failOnceSteps.delete(step.id);
      const err = new Error(`Simulated transient failure on ${step.id}`);
      err.code = "TRANSIENT_FAILURE";
      err.transient = true;
      err.stateChanged = false;
      throw err;
    }

    this.executedLog.push({
      stepId: step.id,
      type: step.type,
      action: step.action.name,
      target: step.target,
      at: Date.now(),
    });

    const app = step.target?.application || context?.activeApplication || null;

    switch (step.type) {
      case "app_resolve":
        return { resolved: true, application: app };

      case "app_ensure_running":
        if (app) this.runningApps.add(app);
        return { running: true, application: app };

      case "window_resolve":
        if (app) {
          this.runningApps.add(app);
          this.activeWindow = app;
        }
        return { activeWindow: this.activeWindow };

      case "ui_action": {
        const key = step.target?.nodeId || step.target?.name || "node";
        const val = step.action.value !== undefined ? step.action.value : true;
        if (!this.failVerifySteps.has(step.id)) {
          this.uiState.set(key, val);
          if (step.action.name === "select" && app) {
            this.appState.set(`${app}.selectedTool`, step.action.value || key);
          }
        }
        return { ok: true, node: key, action: step.action.name, value: val };
      }

      case "input_action": {
        if (app && step.action.name === "drag" && !this.failVerifySteps.has(step.id)) {
          this.appState.set(`${app}.canvasModified`, true);
        }
        if (app && step.action.name === "type") {
          const prev = this.appState.get(`${app}.text`) || "";
          this.appState.set(`${app}.text`, prev + (step.action.text || ""));
        }
        return { ok: true, input: step.action.name };
      }

      case "browser_action": {
        if (step.action.name === "navigate") {
          this.currentUrl = step.action.url;
          this.appState.set("browser.url", step.action.url);
        }
        return { ok: true, url: this.currentUrl };
      }

      case "vision_action":
        return { ok: true, method: "local_ocr", text: step.action.query || "" };

      case "verify_state":
      case "wait":
      case "noop":
        return { ok: true };

      default:
        throw new Error(`Unsupported step type in MockDesktopAdapter: ${step.type}`);
    }
  }

  async verify(condition) {
    const method = condition.method || "app_state";
    switch (condition.type) {
      case "process_running":
        return {
          method: method === "app_state" ? "process" : method,
          actual: this.runningApps.has(condition.target),
        };
      case "window_active":
        return {
          method: method === "app_state" ? "win32" : method,
          actual: this.activeWindow === condition.target,
        };
      case "node_state":
      case "ui_selected": {
        const stored = this.uiState.get(condition.target);
        return {
          method: method === "app_state" ? "uia" : method,
          actual: condition.type === "ui_selected" && condition.selector ? stored !== undefined : stored,
        };
      }
      case "app_state":
        return {
          method: "app_state",
          actual: this.appState.get(condition.target),
        };
      case "url_matches":
        return {
          method: "dom",
          actual: this.currentUrl,
        };
      case "file_exists":
        return {
          method: "file_system",
          actual: this.files.has(condition.target),
        };
      case "visual_region_non_background":
        return {
          method: "local_vision",
          passed: this.appState.get("paint.canvasModified") === true,
          actual: this.appState.get("paint.canvasModified") === true ? 2 : 0,
        };
      default:
        return {
          method,
          actual: this.appState.get(condition.target) ?? this.uiState.get(condition.target),
        };
    }
  }

  async rollback(step) {
    if (step.target?.application && step.type === "app_ensure_running") {
      this.runningApps.delete(step.target.application);
    }
    return { rolledBack: true, stepId: step.id };
  }
}

module.exports = { MockDesktopAdapter };
