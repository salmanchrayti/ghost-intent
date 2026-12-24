"use strict";

/**
 * BrowserAdapter — One peer adapter among several (NOT the core of GIC).
 * Designed to wrap SalSky's existing DOM/browser connector (`app/browser.js`).
 * Status: Interface / Wrapper.
 */
const { AutomationAdapter } = require("../adapter-interface");

class BrowserAdapter extends AutomationAdapter {
  constructor(options = {}) {
    super("browser_dom", ["browser_action"]);
    this.browserBridge = options.browserBridge || null;
    this.status = this.browserBridge ? "bound" : "interface_only";
  }

  async execute(step) {
    if (!this.browserBridge) {
      const err = new Error(
        "BrowserAdapter is not bound to a host browser connector (e.g. SalSky app/browser.js).",
      );
      err.code = "ADAPTER_NOT_BOUND";
      throw err;
    }
    return await this.browserBridge.execute(step);
  }

  async verify(condition) {
    if (!this.browserBridge || typeof this.browserBridge.verify !== "function") {
      return { passed: false, method: "dom", reason: "adapter_not_bound" };
    }
    return await this.browserBridge.verify(condition);
  }
}

module.exports = { BrowserAdapter };
