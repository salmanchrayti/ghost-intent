"use strict";

/**
 * Win32Adapter — Win32 process/window and input adapter.
 * Uses the built-in PowerShell driver on Windows or accepts a host-provided driver.
 * Separates window management from keyboard/mouse input injection.
 */
const { AutomationAdapter } = require("../adapter-interface");
const { PowerShellWin32Driver } = require("./powershell-win32-driver");

class Win32Adapter extends AutomationAdapter {
  constructor(options = {}) {
    super("win32", ["app_resolve", "app_ensure_running", "window_resolve", "input_action"]);
    const platform = options.platform || process.platform;
    this.driver = options.driver || (platform === "win32" ? new PowerShellWin32Driver({ ...options.powerShell, platform, allowInputInjection: options.allowInputInjection === true }) : null);
    this.uiaProvider = options.uiaProvider || (platform === "win32" ? new (require("../windows/powershell-uia-provider").PowerShellUIAProvider)({ ...options.powerShell, platform }) : null);
    this.pointer = options.pointer || null; // Optional host pointer integration.
    this.appLauncher = options.appLauncher || null;
    this.status = this.driver ? "configured" : "interface_only";
    // A configured driver is not considered operational until explicitly probed.
    this.verified = false;
  }

  bindDriver({ driver, pointer = null, appLauncher = null }) {
    this.driver = driver;
    this.pointer = pointer;
    this.appLauncher = appLauncher;
    this.status = driver ? "configured" : "interface_only";
    this.verified = false;
  }

  _requireDriver() {
    if (!this.driver) {
      const err = new Error(
        "Win32Adapter is not bound to a host Win32 driver (e.g. SalSky app/native.js).",
      );
      err.code = "ADAPTER_NOT_BOUND";
      throw err;
    }
  }

  async execute(step, { signal } = {}) {
    this._requireDriver();
    const application = step.target?.application;
    if (step.type === "app_resolve") {
      if (typeof this.driver.resolveApplication === "function") {
        return await this.driver.resolveApplication(application, { signal });
      }
      return { resolved: true, application, method: "host_driver" };
    }
    if (step.type === "app_ensure_running") {
      if (this.appLauncher) return await this.appLauncher(application, { signal });
      if (typeof this.driver.ensureRunning === "function") return await this.driver.ensureRunning(application, { signal });
    }
    if (step.type === "window_resolve") {
      if (typeof this.driver.activate === "function") return await this.driver.activate(application, { signal });
      return { activeWindow: await this.driver.active?.({ signal }) ?? null, method: "win32" };
    }
    if (step.type === "input_action") {
      if (step.action.name === "press" && step.action.text) {
        return await this.driver.press(step.action.text, { signal });
      }
      if (step.action.name === "type" && step.action.text !== undefined) {
        return await this.driver.type(step.action.text, { signal });
      }
      if (step.action.name === "scroll" && Number.isInteger(step.action.dy)) {
        return await this.driver.scroll(step.action.dy, { signal });
      }
      if (step.action.name === "click" && Number.isFinite(step.action.x) && Number.isFinite(step.action.y)) {
        if (step.action.coordinateSpace === "target_relative") {
          const point = await this._resolveRelativePoint(step.target, step.action.x, step.action.y, signal);
          return await this.driver.click(point.x, point.y, { signal });
        }
        return await this.driver.click(step.action.x, step.action.y, { signal });
      }
      if (step.action.name === "drag" && step.action.from && step.action.to) {
        if (step.action.coordinateSpace === "target_relative") {
          const from = await this._resolveRelativePoint(step.target, step.action.from.x, step.action.from.y, signal);
          const to = await this._resolveRelativePoint(step.target, step.action.to.x, step.action.to.y, signal);
          return await this.driver.drag(from, to, { signal });
        }
        return await this.driver.drag(step.action.from, step.action.to, { signal });
      }
    }
    const err = new Error(`Unsupported Win32 action: ${step.type}/${step.action.name}`);
    err.code = "UNSUPPORTED_ACTION";
    throw err;
  }

  async _resolveRelativePoint(target, x, y, signal) {
    if (!this.uiaProvider) {
      const error = new Error("Target-relative input requires a UI Automation provider.");
      error.code = "UIA_PROVIDER_UNAVAILABLE";
      throw error;
    }
    if (![x, y].every((value) => Number.isFinite(value) && value >= 0 && value <= 1)) {
      const error = new Error("Target-relative coordinates must be normalized values between 0 and 1.");
      error.code = "INVALID_RELATIVE_COORDINATES";
      throw error;
    }
    const element = await this.uiaProvider.run("find", target, { signal });
    const bounds = element?.bounds;
    if (!bounds || !(bounds.width > 0) || !(bounds.height > 0)) {
      const error = new Error("Target UI element has no usable bounding rectangle.");
      error.code = "TARGET_BOUNDS_UNAVAILABLE";
      throw error;
    }
    return {
      x: Math.round(bounds.x + x * bounds.width),
      y: Math.round(bounds.y + y * bounds.height),
    };
  }

  async verify(condition) {
    if (!this.driver) {
      return { passed: false, method: "win32", reason: "adapter_not_bound" };
    }
    if (condition.type === "process_running") {
      if (typeof this.driver.isRunning !== "function") {
        return { passed: false, method: "process", reason: "process_inspection_unavailable" };
      }
      const result = await this.driver.isRunning(condition.target);
      return { passed: result.running === true, actual: result.running === true, method: "process" };
    }
    if (condition.type === "visual_region_non_background") {
      if (!this.uiaProvider || typeof this.driver.inspectRegion !== "function") {
        return { passed: false, method: "local_vision", reason: "visual_verification_unavailable" };
      }
      const selector = condition.selector || { name: condition.target };
      const element = await this.uiaProvider.run("find", selector);
      const result = await this.driver.inspectRegion(element.bounds);
      const minimum = Number.isFinite(condition.minNonBackgroundSamples) ? condition.minNonBackgroundSamples : 2;
      return {
        passed: result.nonBackgroundSamples >= minimum,
        actual: result.nonBackgroundSamples,
        expected: minimum,
        method: "local_vision",
        details: result,
      };
    }
    if (condition.type === "window_active") {
      const active = await this.driver.active?.();
      const expected = String(condition.target || "").toLowerCase();
      const aliases = { paint: "mspaint", calculator: "calc", files: "explorer" };
      const normalizedExpected = aliases[expected] || expected;
      const actual = String(active?.processName || active?.title || "").toLowerCase();
      return { passed: Boolean(actual && (actual === normalizedExpected || actual.includes(normalizedExpected))), actual: active, method: "win32" };
    }
    return { passed: false, method: "win32", reason: "unsupported_win32_condition" };
  }
}

module.exports = { Win32Adapter };
