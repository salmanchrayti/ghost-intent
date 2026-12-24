"use strict";

/**
 * WindowsUIAAdapter — Windows UI Automation adapter.
 * Uses a built-in PowerShell provider on Windows or accepts a host-provided access bridge.
 */
const { AutomationAdapter } = require("../adapter-interface");
const { PowerShellUIAProvider } = require("./powershell-uia-provider");

class WindowsUIAAdapter extends AutomationAdapter {
  constructor(options = {}) {
    super("windows_uia", ["ui_action", "verify_state"]);
    const platform = options.platform || process.platform;
    this.access = options.access || (platform === "win32" ? new PowerShellUIAProvider({ ...options.powerShell, platform }) : null);
    this.status = this.access ? "configured" : "interface_only";
    // Provider construction/configuration is not proof that a live UIA call works.
    this.verified = false;
  }

  bindAccess(access) {
    this.access = access;
    this.status = access ? "configured" : "interface_only";
    this.verified = false;
  }

  _requireAccess() {
    if (!this.access || typeof this.access.run !== "function") {
      const err = new Error(
        "WindowsUIAAdapter is not bound to a host UIA provider (e.g. SalSky platformAccess).",
      );
      err.code = "ADAPTER_NOT_BOUND";
      throw err;
    }
  }

  async execute(step, { signal } = {}) {
    this._requireAccess();
    const target = step.target || {};
    const action = step.action.name;
    if (["activate", "invoke", "press", "select", "set_value", "find"].includes(action)) {
      const payload = { ...target, value: step.action.value ?? step.action.text };
      const raw = await this.access.run(action === "activate" ? "press" : action, payload, { signal });
      return { ok: action === "find" ? Boolean(raw?.found) : raw === true || raw?.ok === true, raw, method: "uia" };
    }
    const err = new Error(`Unsupported UIA action: ${step.action.name}`);
    err.code = "UNSUPPORTED_ACTION";
    throw err;
  }

  async verify(condition) {
    if (!this.access || typeof this.access.run !== "function") {
      return { passed: false, method: "uia", reason: "adapter_not_bound" };
    }
    if (condition.type === "ui_text_contains") {
      const selector = condition.selector || { id: condition.target };
      const result = await this.access.run("read_value", selector);
      const actual = String(result?.value ?? "");
      const expected = String(condition.value ?? "");
      return { passed: actual.includes(expected), actual, method: "uia" };
    }
    if (condition.type === "node_state" || condition.type === "ui_selected") {
      const selector = condition.selector || { id: condition.target };
      const matched = await this.access.run("matches", {
        window: condition.window,
        application: condition.application,
        control: { ...selector, state: condition.value ?? true },
      });
      return { passed: matched === true, actual: matched, method: "uia" };
    }
    return { passed: false, method: "uia", reason: "unsupported_uia_condition" };
  }
}

module.exports = { WindowsUIAAdapter };
