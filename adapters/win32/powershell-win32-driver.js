"use strict";

const { spawn } = require("node:child_process");
const path = require("node:path");

class PowerShellWin32Driver {
  constructor(options = {}) {
    this.platform = options.platform || process.platform;
    this.executable = options.executable || "powershell.exe";
    this.timeoutMs = options.timeoutMs ?? 12000;
    this.scriptPath = options.scriptPath || path.join(__dirname, "win32-bridge.ps1");
    this.allowInputInjection = options.allowInputInjection === true;
  }

  async _invoke(operation, payload = {}, options = {}) {
    if (this.platform !== "win32") {
      const error = new Error("Win32 automation is available only on Windows.");
      error.code = "PLATFORM_UNSUPPORTED";
      throw error;
    }
    const input = JSON.stringify({ operation, ...payload, allowInputInjection: this.allowInputInjection });
    return await new Promise((resolve, reject) => {
      const child = spawn(this.executable, [
        "-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", this.scriptPath,
      ], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
      let stdout = "";
      let stderr = "";
      let settled = false;
      const cleanup = () => {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", onAbort);
      };
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        cleanup();
        fn(value);
      };
      const onAbort = () => {
        child.kill();
        const error = new Error("Operation cancelled");
        error.code = "CANCELLED";
        finish(reject, error);
      };
      const timer = setTimeout(() => {
        child.kill();
        const error = new Error(`Win32 operation timed out after ${this.timeoutMs}ms`);
        error.code = "WIN32_TIMEOUT";
        finish(reject, error);
      }, this.timeoutMs);
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk) => { stdout += chunk; });
      child.stderr.on("data", (chunk) => { stderr += chunk; });
      child.on("error", (error) => finish(reject, error));
      child.on("close", (code) => {
        let result;
        try { result = JSON.parse(stdout.trim()); }
        catch {
          const error = new Error(`PowerShell Win32 returned invalid output (exit ${code}): ${stderr.trim() || stdout.trim()}`);
          error.code = "WIN32_INVALID_RESPONSE";
          finish(reject, error);
          return;
        }
        if (code !== 0 || result.error) {
          const message = result.error || stderr.trim() || `PowerShell Win32 exited with code ${code}`;
          const error = new Error(message);
          error.code = String(message).split(":")[0] || "WIN32_OPERATION_FAILED";
          finish(reject, error);
          return;
        }
        finish(resolve, result);
      });
      if (options.signal?.aborted) {
        onAbort();
        return;
      }
      options.signal?.addEventListener("abort", onAbort, { once: true });
      child.stdin.end(input);
    });
  }

  resolveApplication(application, options) { return this._invoke("resolve", { application }, options); }
  ensureRunning(application, options) { return this._invoke("launch", { application }, options); }
  active(options) { return this._invoke("active", {}, options); }
  isRunning(application, options) { return this._invoke("process_running", { application }, options); }
  inspectRegion(bounds, options) { return this._invoke("inspect_region", { bounds }, options); }
  activate(application, options) { return this._invoke("focus", { application }, options); }
  press(text, options) { return this._invoke("input", { action: "press", text }, options); }
  type(text, options) { return this._invoke("input", { action: "type", text }, options); }
  scroll(dy, options) { return this._invoke("input", { action: "scroll", dy }, options); }
  click(x, y, options) { return this._invoke("input", { action: "click", x, y }, options); }
  drag(from, to, options) { return this._invoke("input", { action: "drag", from, to }, options); }
}

module.exports = { PowerShellWin32Driver };
