"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createStandaloneEngine, GhostIntentEngine } = require("../index");
const { getDataDirectory } = require("../runtime/paths");
const { runCli } = require("../bin/ghost-intent");
const { PowerShellUIAProvider } = require("../adapters/windows/powershell-uia-provider");
const { PowerShellWin32Driver } = require("../adapters/win32/powershell-win32-driver");
const { paintDrawRectangleSkill } = require("../examples/paint-skill");

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "ghost-intent-standalone-"));
}

test("SkillMatcher does not infer target application platform from Node host", () => {
  const engine = new GhostIntentEngine().initialize();
  engine.skills.register(paintDrawRectangleSkill);
  const intent = engine.interpretIntent({
    intent: "create_shape",
    application: "paint",
    params: { shape: "rectangle", color: "blue" },
  });
  assert.equal(engine.findSkill(intent, { appVersion: "11.2409.0" }).matched, true);
  assert.equal(engine.findSkill(intent, {
    appInfo: { appId: "paint", version: "11.2409.0", platform: "linux" },
  }).matched, false);
  assert.equal(engine.findSkill(intent, {
    appInfo: { appId: "paint", version: "11.2409.0", platform: "win32" },
  }).matched, true);
  engine.close();
});

test("createStandaloneEngine uses persistent local storage and survives restart", () => {
  const dir = tempDir();
  const dbPath = path.join(dir, "data", "ghost.sqlite");
  try {
    const first = createStandaloneEngine({ dbPath });
    first.skills.register(paintDrawRectangleSkill);
    first.close();
    const second = createStandaloneEngine({ dbPath });
    assert.equal(second.skills.get("skill_paint_draw_rectangle").name, paintDrawRectangleSkill.name);
    second.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("data directory honors explicit GHOST_INTENT_HOME", () => {
  assert.equal(
    getDataDirectory({ GHOST_INTENT_HOME: "./ghost-test-home" }, "linux", "/tmp/user"),
    path.resolve("./ghost-test-home"),
  );
});

test("CLI doctor reports platform adapters as configured, never verified merely by construction", async () => {
  const dir = tempDir();
  const oldHome = process.env.GHOST_INTENT_HOME;
  process.env.GHOST_INTENT_HOME = dir;
  let output = "";
  try {
    const code = await runCli(["doctor"], {
      stdout: { write: (s) => { output += s; } },
      stderr: { write: (s) => { output += s; } },
    });
    assert.equal(code, 0);
    const report = JSON.parse(output);
    assert.equal(report.product, "Ghost Intent V");
    if (process.platform === "win32") {
      assert.deepEqual(report.adapters.map((adapter) => adapter.name).sort(), ["win32", "windows_uia"]);
      assert.ok(report.adapters.every((adapter) => adapter.status === "configured"));
      assert.ok(report.adapters.every((adapter) => adapter.configured === true));
      assert.ok(report.adapters.every((adapter) => adapter.verified === false));
      assert.equal(report.desktopAdaptersConfigured, true);
    } else {
      assert.deepEqual(report.adapters, []);
      assert.equal(report.desktopAdaptersConfigured, false);
    }
    assert.equal(report.desktopAdaptersVerified, false);
    assert.equal(report.inputInjectionEnabled, false);
  } finally {
    if (oldHome === undefined) delete process.env.GHOST_INTENT_HOME;
    else process.env.GHOST_INTENT_HOME = oldHome;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test("Windows adapter auto-configuration is explicit and remains unverified until a live check", () => {
  const { WindowsUIAAdapter } = require("../adapters/windows/uia-adapter");
  const { Win32Adapter } = require("../adapters/win32/win32-adapter");
  const uia = new WindowsUIAAdapter({ platform: "win32" });
  const win32 = new Win32Adapter({ platform: "win32" });
  assert.equal(uia.status, "configured");
  assert.equal(win32.status, "configured");
  assert.equal(uia.verified, false);
  assert.equal(win32.verified, false);
  assert.equal(win32.driver.allowInputInjection, false);
});

test("native Windows providers fail clearly instead of attempting execution on non-Windows hosts", async () => {
  const uia = new PowerShellUIAProvider({ platform: "linux" });
  const win32 = new PowerShellWin32Driver({ platform: "linux", allowInputInjection: true });
  await assert.rejects(() => uia.inspectWindows(), (error) => error.code === "PLATFORM_UNSUPPORTED");
  await assert.rejects(() => win32.active(), (error) => error.code === "PLATFORM_UNSUPPORTED");
});

test("Win32Adapter resolves normalized target-relative drag coordinates from live UIA bounds", async () => {
  const calls = [];
  const adapter = new (require("../adapters/win32/win32-adapter").Win32Adapter)({
    driver: { drag: async (from, to) => { calls.push({ from, to }); return { ok: true }; } },
    uiaProvider: { run: async (operation, target) => {
      assert.equal(operation, "find");
      assert.equal(target.name, "Canvas");
      return { found: true, bounds: { x: 100, y: 200, width: 400, height: 300 } };
    } },
  });
  await adapter.execute({
    id: "draw", type: "input_action", target: { application: "paint", name: "Canvas" },
    action: { name: "drag", coordinateSpace: "target_relative", from: { x: 0.25, y: 0.2 }, to: { x: 0.75, y: 0.8 } },
  });
  assert.deepEqual(calls, [{ from: { x: 200, y: 260 }, to: { x: 400, y: 440 } }]);
});

test("Win32Adapter rejects out-of-range target-relative coordinates before input dispatch", async () => {
  let dispatched = false;
  const adapter = new (require("../adapters/win32/win32-adapter").Win32Adapter)({
    driver: { drag: async () => { dispatched = true; } },
    uiaProvider: { run: async () => ({ found: true, bounds: { x: 0, y: 0, width: 100, height: 100 } }) },
  });
  await assert.rejects(() => adapter.execute({
    id: "draw", type: "input_action", target: { name: "Canvas" },
    action: { name: "drag", coordinateSpace: "target_relative", from: { x: -0.1, y: 0.2 }, to: { x: 0.8, y: 0.8 } },
  }), (error) => error.code === "INVALID_RELATIVE_COORDINATES");
  assert.equal(dispatched, false);
});


test("CLI validates and registers a JSON skill without executing the skill file", async () => {
  const dir = tempDir();
  const oldHome = process.env.GHOST_INTENT_HOME;
  process.env.GHOST_INTENT_HOME = dir;
  const skillFile = path.join(__dirname, "..", "examples", "notepad-type-text.skill.json");
  const invoke = async (args) => {
    let output = "";
    const code = await runCli(args, {
      stdout: { write: (s) => { output += s; } },
      stderr: { write: (s) => { output += s; } },
    });
    return { code, output: output.trim() };
  };
  try {
    const validation = await invoke(["skills", "validate", skillFile]);
    assert.equal(validation.code, 0);
    assert.equal(JSON.parse(validation.output).valid, true);
    const registration = await invoke(["skills", "add", skillFile]);
    assert.equal(registration.code, 0);
    assert.equal(JSON.parse(registration.output).status, "registered");
    const listing = await invoke(["skills", "list"]);
    assert.equal(listing.code, 0);
    assert.equal(JSON.parse(listing.output).length, 1);
  } finally {
    if (oldHome === undefined) delete process.env.GHOST_INTENT_HOME;
    else process.env.GHOST_INTENT_HOME = oldHome;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test("Win32Adapter verifies a visual region using live UIA bounds and local pixel samples", async () => {
  const adapter = new (require("../adapters/win32/win32-adapter").Win32Adapter)({
    driver: { inspectRegion: async (bounds) => {
      assert.deepEqual(bounds, { x: 10, y: 20, width: 300, height: 200 });
      return { samples: 1000, nonBackgroundSamples: 18, distinctColorBuckets: 3 };
    } },
    uiaProvider: { run: async (operation, selector) => {
      assert.equal(operation, "find");
      assert.equal(selector.name, "Canvas");
      return { found: true, bounds: { x: 10, y: 20, width: 300, height: 200 } };
    } },
  });
  const result = await adapter.verify({
    type: "visual_region_non_background", selector: { application: "paint", name: "Canvas" }, minNonBackgroundSamples: 2,
  });
  assert.equal(result.passed, true);
  assert.equal(result.actual, 18);
});

test("WindowsUIAAdapter verifies editor text through a semantic selector", async () => {
  const { WindowsUIAAdapter } = require("../adapters/windows/uia-adapter");
  const adapter = new WindowsUIAAdapter({ access: {
    run: async (operation, selector) => {
      assert.equal(operation, "read_value");
      assert.equal(selector.role, "edit");
      return { value: "Hello from Ghost Intent" };
    },
  } });
  const result = await adapter.verify({
    type: "ui_text_contains", selector: { application: "notepad", role: "edit" }, value: "Ghost Intent",
  });
  assert.equal(result.passed, true);
});

test("Win32Adapter verifies application process state through the native driver", async () => {
  const adapter = new (require("../adapters/win32/win32-adapter").Win32Adapter)({
    driver: { isRunning: async (application) => ({ running: application === "paint" }) },
  });
  const result = await adapter.verify({ type: "process_running", target: "paint" });
  assert.equal(result.passed, true);
});
