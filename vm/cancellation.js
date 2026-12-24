"use strict";

/**
 * CancellationToken — Lightweight cooperative cancellation built on AbortController.
 */
class CancellationToken {
  constructor(reason = null) {
    this.controller = new AbortController();
    if (reason) {
      this.cancel(reason);
    }
  }

  get signal() {
    return this.controller.signal;
  }

  get cancelled() {
    return this.controller.signal.aborted;
  }

  get reason() {
    return this.controller.signal.reason || null;
  }

  cancel(reason = "cancelled_by_user") {
    if (!this.controller.signal.aborted) {
      const err = reason instanceof Error ? reason : new Error(String(reason));
      err.code = err.code || "CANCELLED";
      this.controller.abort(err);
    }
  }

  throwIfCancelled() {
    if (this.controller.signal.aborted) {
      throw this.controller.signal.reason || new Error("CANCELLED");
    }
  }
}

module.exports = { CancellationToken };
