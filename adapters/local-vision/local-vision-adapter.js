"use strict";

/**
 * LocalVisionAdapter — Local OCR / Local Vision adapter for apps that do not
 * expose accessibility trees or DOM (designed to wrap SalSky's `tesseract-wasm`
 * and local vision models). Never uploads screenshots to the cloud.
 * Status: Interface / Wrapper.
 */
const { AutomationAdapter } = require("../adapter-interface");

class LocalVisionAdapter extends AutomationAdapter {
  constructor(options = {}) {
    super("local_vision", ["vision_action"]);
    this.ocrEngine = options.ocrEngine || null;
    this.visionEngine = options.visionEngine || null;
    this.status = this.ocrEngine || this.visionEngine ? "bound" : "interface_only";
  }

  async execute(step) {
    if (step.action.name === "ocr_read" && this.ocrEngine) {
      return await this.ocrEngine.read(step.target);
    }
    if (this.visionEngine) {
      return await this.visionEngine.locate(step.action, step.target);
    }
    const err = new Error(
      "LocalVisionAdapter is not bound to a local OCR/Vision provider (e.g. tesseract-wasm).",
    );
    err.code = "ADAPTER_NOT_BOUND";
    throw err;
  }

  async verify(condition) {
    if (!this.ocrEngine && !this.visionEngine) {
      return { passed: false, method: "local_vision", reason: "adapter_not_bound" };
    }
    if (this.ocrEngine?.verify) {
      return await this.ocrEngine.verify(condition);
    }
    return { passed: false, method: "local_vision", reason: "verify_not_bound" };
  }
}

module.exports = { LocalVisionAdapter };
