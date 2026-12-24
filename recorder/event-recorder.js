"use strict";

/**
 * EventRecorder — Local passive event recorder for Shadow Mode.
 * Records ONLY allowed transition metadata (Before State -> Action -> After State).
 * Never records raw keystrokes, passwords, or sensitive field values.
 */
const { isSensitiveKey, sanitizeForLog } = require("../core/schemas");

class EventRecorder {
  constructor(options = {}) {
    this.maxEvents = options.maxEvents ?? 500;
    this.events = [];
    this.enabled = false;
  }

  enable() {
    this.enabled = true;
  }

  disable() {
    this.enabled = false;
  }

  recordTransition(transition) {
    if (!this.enabled) return null;
    if (!transition || !transition.action) return null;

    // Never record raw keystrokes or sensitive fields.
    if (transition.action === "raw_keystroke" || transition.isPasswordField === true) {
      return null;
    }
    if (transition.fieldName && isSensitiveKey(transition.fieldName)) {
      return null;
    }
    if (transition.isPrivateWindow === true) {
      return null;
    }

    const event = sanitizeForLog({
      sessionId: transition.sessionId || "default",
      application: transition.application || null,
      beforeState: transition.beforeState || null,
      action: {
        type: transition.action.type || "ui_action",
        name: transition.action.name,
        target: transition.action.target || {},
      },
      afterState: transition.afterState || null,
      timestamp: transition.timestamp ?? Date.now(),
    });

    this.events.push(event);
    if (this.events.length > this.maxEvents) {
      this.events.shift();
    }
    return event;
  }

  getEvents(sessionId = null) {
    if (!sessionId) return [...this.events];
    return this.events.filter((e) => e.sessionId === sessionId);
  }

  clear() {
    this.events = [];
  }
}

module.exports = { EventRecorder };
