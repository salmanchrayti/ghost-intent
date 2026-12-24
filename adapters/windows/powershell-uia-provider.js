"use strict";

const { spawn } = require("node:child_process");
const path = require("node:path");

class PowerShellUIAProvider {
  constructor(options = {}) {
    this.platform = options.platform || process.platform;
    this.executable = options.executable || "powershell.exe";
    this.timeoutMs = options.timeoutMs ?? 10000;
    this.scriptPath = options.scriptPath || path.join(__dirname, "uia-bridge.ps1");
  }

  async _invoke(operation, payload = {}, options = {}) {
    if (this.platform !== "win32") {
      const error = new Error("Windows UI Automation is available only on Windows.");
      error.code = "PLATFORM_UNSUPPORTED";
      throw error;
    }
    const input = JSON.stringify({ operation, ...payload });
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
        const error = new Error(`Windows UIA operation timed out after ${this.timeoutMs}ms`);
        error.code = "UIA_TIMEOUT";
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
          const error = new Error(`PowerShell UIA returned invalid output (exit ${code}): ${stderr.trim() || stdout.trim()}`);
          error.code = "UIA_INVALID_RESPONSE";
          finish(reject, error);
          return;
        }
        if (code !== 0 || result.error) {
          const error = new Error(result.error || stderr.trim() || `PowerShell UIA exited with code ${code}`);
          error.code = result.error || "UIA_OPERATION_FAILED";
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

  async run(action, target = {}, options = {}) {
    if (action === "matches") {
      const control = target.control || {};
      const result = await this._invoke("matches", {
        target: { ...target, ...control },
        expected: control.state,
      }, options);
      return result.matched === true;
    }
    if (action === "press" || action === "invoke" || action === "activate") {
      return (await this._invoke("invoke", { target }, options)).ok === true;
    }
    if (action === "select") {
      return (await this._invoke("select", { target }, options)).ok === true;
    }
    if (action === "set_value") {
      return (await this._invoke("set_value", { target, value: target.value }, options)).ok === true;
    }
    if (action === "read_value") return await this._invoke("read_value", { target }, options);
    if (action === "find") return await this._invoke("find", { target }, options);
    if (action === "inspect_tree") return await this._invoke("inspect_tree", { target, limit: target.limit || 300 }, options);
    if (action === "inspect_windows") return await this._invoke("inspect_windows", {}, options);
    const error = new Error(`Unsupported UIA provider operation: ${action}`);
    error.code = "UNSUPPORTED_ACTION";
    throw error;
  }

  inspectWindows(options) { return this._invoke("inspect_windows", {}, options); }
  inspectTree(target, options) { return this._invoke("inspect_tree", { target, limit: target.limit || 300 }, options); }
}

module.exports = { PowerShellUIAProvider };
