"use strict";

/**
 * SandboxAdapter — Enforces OS/app boundaries: refuses protected system surfaces,
 * UAC/Secure Desktop targets, anti-cheat protected processes, and hidden execution.
 */
const PROTECTED_APPLICATIONS = Object.freeze([
  "winlogon",
  "csrss",
  "lsass",
  "smss",
  "services",
  "consent",
  "uac",
  "secure_desktop",
  "lockapp",
  "taskmgr_elevated",
]);

const PROTECTED_WINDOW_CLASSES = Object.freeze([
  "SecureDesktop",
  "CredentialDialogXAMLHost",
]);

class SandboxAdapter {
  constructor(options = {}) {
    this.protectedApps = new Set([
      ...PROTECTED_APPLICATIONS,
      ...(options.protectedApps || []).map((a) => String(a).toLowerCase()),
    ]);
    this.protectedWindowClasses = new Set([
      ...PROTECTED_WINDOW_CLASSES,
      ...(options.protectedWindowClasses || []),
    ]);
  }

  checkStep(step, context = {}) {
    const app = String(step.target?.application || context.activeApplication || "").toLowerCase();
    if (app && this.protectedApps.has(app)) {
      return {
        allowed: false,
        reason: `sandbox_blocked_protected_app:${app}`,
        code: "PROTECTED_APPLICATION",
      };
    }

    const windowClass = step.target?.windowClass || context.windowClass;
    if (windowClass && this.protectedWindowClasses.has(windowClass)) {
      return {
        allowed: false,
        reason: `sandbox_blocked_protected_window:${windowClass}`,
        code: "PROTECTED_WINDOW",
      };
    }

    if (context.isSecureDesktop === true) {
      return {
        allowed: false,
        reason: "sandbox_blocked_secure_desktop",
        code: "SECURE_DESKTOP",
      };
    }

    if (context.isElevatedTarget === true && context.processElevated !== true) {
      return {
        allowed: false,
        reason: "sandbox_cannot_cross_uac_boundary",
        code: "UAC_BOUNDARY",
      };
    }

    if (context.antiCheatProtected === true) {
      return {
        allowed: false,
        reason: "sandbox_blocked_anti_cheat_target",
        code: "ANTI_CHEAT_PROTECTED",
      };
    }

    return { allowed: true, reason: "ok", code: null };
  }
}

module.exports = { SandboxAdapter, PROTECTED_APPLICATIONS, PROTECTED_WINDOW_CLASSES };
