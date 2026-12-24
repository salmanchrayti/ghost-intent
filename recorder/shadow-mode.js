"use strict";

/**
 * ShadowMode — Safe passive observation mode.
 * Explicitly forbidden from moving cursor, clicking, injecting keys, or changing OS settings.
 */
const { EventRecorder } = require("./event-recorder");

class ShadowMode {
  constructor(options = {}) {
    this.recorder = options.recorder || new EventRecorder(options.recorderOptions);
    this.active = false;
    this.canInjectInput = false; // Hard invariant: Shadow Mode never injects input.
  }

  start() {
    this.active = true;
    this.recorder.enable();
    return { active: true, canInjectInput: false };
  }

  stop() {
    this.active = false;
    this.recorder.disable();
    return { active: false, canInjectInput: false };
  }

  observe(transition) {
    if (!this.active) return null;
    return this.recorder.recordTransition(transition);
  }

  getRecordedEvents(sessionId = null) {
    return this.recorder.getEvents(sessionId);
  }

  clear() {
    this.recorder.clear();
  }
}

module.exports = { ShadowMode };
