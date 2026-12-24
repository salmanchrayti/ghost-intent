"use strict";

/**
 * AdapterInterface & AdapterRegistry — Decouples the Intent VM from concrete
 * automation backends (Windows UIA, Win32, Local Vision, Browser DOM, Mock).
 */
class AutomationAdapter {
  constructor(name, supportedStepTypes = []) {
    this.name = name;
    this.supportedStepTypes = new Set(supportedStepTypes);
  }

  supports(step) {
    return this.supportedStepTypes.has(step.type);
  }

  async execute() {
    const err = new Error(`Adapter "${this.name}" execute() not implemented`);
    err.code = "ADAPTER_NOT_IMPLEMENTED";
    throw err;
  }

  async verify() {
    return { passed: false, method: this.name, reason: "verify_not_implemented" };
  }

  async rollback() {
    return { rolledBack: false, reason: "rollback_not_supported" };
  }
}

class AdapterRegistry {
  constructor() {
    this.adapters = [];
  }

  register(adapter, priority = 0) {
    this.adapters.push({ adapter, priority });
    this.adapters.sort((a, b) => b.priority - a.priority);
    return this;
  }

  resolve(step) {
    for (const entry of this.adapters) {
      if (entry.adapter.supports(step)) {
        return entry.adapter;
      }
    }
    return null;
  }

  list() {
    return this.adapters.map((e) => ({
      name: e.adapter.name,
      priority: e.priority,
      supportedStepTypes: [...e.adapter.supportedStepTypes],
      status: e.adapter.status || "implemented",
      configured: e.adapter.status === "configured",
      verified: e.adapter.verified === true,
    }));
  }
}

module.exports = { AutomationAdapter, AdapterRegistry };
