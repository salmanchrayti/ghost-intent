"use strict";

/**
 * EmergencyStop — Independent Kill Switch that halts all execution and input
 * immediately. Decoupled from DAGExecutor so nothing inside a plan can override it.
 */
const { EventEmitter } = require("node:events");

class EmergencyStop extends EventEmitter {
  constructor() {
    super();
    this._active = false;
    this._reason = null;
    this._triggeredAt = null;
    this._controllers = new Set();
  }

  get active() {
    return this._active;
  }

  get reason() {
    return this._reason;
  }

  registerController(controller) {
    if (this._active) {
      controller.abort(new Error(`EMERGENCY_STOP: ${this._reason || "triggered"}`));
      return () => {};
    }
    this._controllers.add(controller);
    return () => this._controllers.delete(controller);
  }

  trigger(reason = "manual_emergency_stop") {
    this._active = true;
    this._reason = reason;
    this._triggeredAt = Date.now();
    const err = new Error(`EMERGENCY_STOP: ${reason}`);
    err.code = "EMERGENCY_STOP";

    for (const controller of this._controllers) {
      try {
        controller.abort(err);
      } catch {
        // Never let one listener block halting the rest.
      }
    }
    this._controllers.clear();
    this.emit("stop", { reason, triggeredAt: this._triggeredAt });
    return true;
  }

  reset() {
    this._active = false;
    this._reason = null;
    this._triggeredAt = null;
    this.emit("reset");
    return true;
  }

  assertNotStopped() {
    if (this._active) {
      const err = new Error(`EMERGENCY_STOP: ${this._reason || "triggered"}`);
      err.code = "EMERGENCY_STOP";
      throw err;
    }
  }

  status() {
    return {
      active: this._active,
      reason: this._reason,
      triggeredAt: this._triggeredAt,
      activeExecutions: this._controllers.size,
    };
  }
}

module.exports = { EmergencyStop };
