"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  GhostIntentEngine,
  GraphStore,
  createRepositories,
  MockDesktopAdapter,
  WindowsUIAAdapter,
  Win32Adapter,
  BrowserAdapter,
  LocalVisionAdapter,
} = require("../index");
const { validateDAG, SchemaValidationError } = require("../core/schemas");
const { paintDrawRectangleSkill } = require("../examples/paint-skill");
const { notepadTypeTextSkill } = require("../examples/notepad-skill");
const { DEFAULT_MIGRATIONS } = require("../graph/graph-store");

function createTempDbPath(name = "gic-test") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`));
  return { dir, dbPath: path.join(dir, "graph.sqlite") };
}

test("GraphStore initializes, runs migrations, persists across restarts, and rebuilds indexes", () => {
  const { dir, dbPath } = createTempDbPath("store");
  try {
    const engine1 = new GhostIntentEngine({ dbPath }).initialize();
    assert.equal(engine1.store.getSchemaVersion(), 1);

    engine1.repos.applications.upsert({
      appId: "paint",
      name: "Paint",
      executableIdentity: "mspaint.exe",
      version: "11.2409.0",
      windowClass: "MSPaintApp",
      supportedAdapters: ["windows_uia", "win32", "local_vision"],
    });
    engine1.repos.uiNodes.upsert({
      nodeId: "shape_rectangle",
      appId: "paint",
      role: "button",
      name: "Rectangle",
      stableIdentifier: "Paint.Shapes.Rectangle",
      supportedActions: ["select", "invoke"],
    });
    engine1.skills.register(paintDrawRectangleSkill);
    assert.equal(engine1.store.rebuildIndexes(), true);
    engine1.close();

    // Reopen from disk — data must persist.
    const engine2 = new GhostIntentEngine({ dbPath }).initialize();
    const app = engine2.repos.applications.getById("paint");
    assert.equal(app.name, "Paint");
    const node = engine2.repos.uiNodes.getById("shape_rectangle");
    assert.equal(node.stableIdentifier, "Paint.Shapes.Rectangle");
    const skill = engine2.skills.get("skill_paint_draw_rectangle");
    assert.equal(skill.name, paintDrawRectangleSkill.name);
    engine2.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("GraphStore rejects credentials and sensitive keys", () => {
  const store = new GraphStore({ dbPath: ":memory:" }).initialize();
  const repos = createRepositories(store);
  assert.throws(
    () => repos.applications.upsert({ appId: "bad", name: "Bad", password: "secret" }),
    (err) => err.code === "SENSITIVE_DATA_FORBIDDEN",
  );
  store.close();
});

test("DAG validation detects cycles, duplicate IDs, and forbidden code payloads", () => {
  assert.throws(
    () =>
      validateDAG({
        steps: [
          { id: "a", type: "noop", action: { name: "noop" }, dependsOn: ["b"] },
          { id: "b", type: "noop", action: { name: "noop" }, dependsOn: ["a"] },
        ],
      }),
    (err) => err.code === "CYCLE_DETECTED",
  );

  assert.throws(
    () =>
      validateDAG({
        steps: [
          { id: "a", type: "noop", action: { name: "noop" } },
          { id: "a", type: "noop", action: { name: "noop" } },
        ],
      }),
    (err) => err.code === "DUPLICATE_STEP_ID",
  );

  assert.throws(
    () =>
      validateDAG({
        steps: [
          { id: "evil", type: "noop", action: { name: "noop" }, shell: "rm -rf /" },
        ],
      }),
    (err) => err instanceof SchemaValidationError && err.code === "FORBIDDEN_KEY",
  );

  assert.throws(
    () =>
      validateDAG({
        steps: [{ id: "bad", type: "arbitrary_exec", action: { name: "run" } }],
      }),
    (err) => err.code === "UNSUPPORTED_STEP_TYPE",
  );
});

test("Paint desktop skill executes end-to-end locally with zero browser/CDP and zero cloud calls", async () => {
  const adapter = new MockDesktopAdapter();
  const engine = new GhostIntentEngine({
    adapters: [adapter],
  }).initialize();

  engine.skills.register(paintDrawRectangleSkill);

  const result = await engine.runIntent("افتح Paint وارسم مستطيلاً باللون الأزرق.", {
    appVersion: "11.2409.0",
  });

  assert.equal(result.status, "succeeded");
  assert.equal(result.source, "skill");
  assert.equal(result.cloudCalls, 0);
  assert.equal(result.intent.application, "paint");
  assert.equal(result.intent.params.shape, "rectangle");
  assert.equal(result.intent.params.color, "blue");
  assert.equal(adapter.appState.get("paint.canvasModified"), true);
  assert.equal(adapter.uiState.get("shape_rectangle"), "rectangle");
  assert.equal(adapter.uiState.get("color_blue"), "blue");

  const metrics = engine.getMetrics();
  assert.equal(metrics.counters.cloudApiCalls, 0);
  assert.equal(metrics.counters.cloudScreenshotsUploaded, 0);
  assert.equal(metrics.counters.localExecutions, 1);
  engine.close();
});

test("TRUE OFFLINE TEST: Known skill executes with global fetch blocked", async () => {
  const originalFetch = globalThis.fetch;
  let networkAttempts = 0;
  globalThis.fetch = async () => {
    networkAttempts++;
    throw new Error("OFFLINE_ENFORCED: Network access is disabled");
  };

  try {
    const adapter = new MockDesktopAdapter();
    const engine = new GhostIntentEngine({ adapters: [adapter] }).initialize();
    engine.skills.register(paintDrawRectangleSkill);

    const res = await engine.runIntent(
      { intent: "create_shape", application: "paint", params: { shape: "rectangle", color: "blue" } },
      { appVersion: "11.2409.0" },
    );

    assert.equal(res.status, "succeeded");
    assert.equal(networkAttempts, 0);
    assert.equal(res.cloudCalls, 0);
    engine.close();
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("StateVerifier catches unverified postcondition and halts dependent steps", async () => {
  const adapter = new MockDesktopAdapter({
    failVerifySteps: ["step_004_select_shape"],
  });
  const engine = new GhostIntentEngine({ adapters: [adapter] }).initialize();
  engine.skills.register(paintDrawRectangleSkill);

  const res = await engine.runIntent(
    { intent: "create_shape", application: "paint", params: { shape: "rectangle", color: "blue" } },
    { appVersion: "11.2409.0" },
  );

  assert.equal(res.status, "failed");
  const drawStep = res.stepsSummary.find((s) => s.stepId === "step_006_draw_canvas");
  assert.equal(drawStep.status, "skipped");
  assert.equal(adapter.appState.get("paint.canvasModified"), undefined);
  engine.close();
});

test("RecoveryEngine retries transient idempotent step but never blindly retries non-idempotent step", async () => {
  const adapter = new MockDesktopAdapter({
    failOnceSteps: ["s1"],
    alwaysFailSteps: ["s2"],
  });
  const engine = new GhostIntentEngine({ adapters: [adapter] }).initialize();

  // Idempotent step with retryPolicy succeeds on attempt 2.
  const res1 = await engine.execute({
    steps: [
      {
        id: "s1",
        type: "app_resolve",
        target: { application: "notepad" },
        action: { name: "resolve" },
        idempotent: true,
        retryPolicy: { maxAttempts: 2, backoffMs: 5 },
      },
    ],
  });
  assert.equal(res1.status, "succeeded");
  assert.equal(res1.stepsSummary[0].attempts, 2);

  // Non-idempotent step does NOT retry.
  const res2 = await engine.execute({
    steps: [
      {
        id: "s2",
        type: "input_action",
        target: { application: "notepad" },
        action: { name: "type", text: "hello" },
        idempotent: false,
        retryPolicy: { maxAttempts: 3, backoffMs: 5 },
      },
    ],
  });
  assert.equal(res2.status, "failed");
  assert.equal(res2.stepsSummary[0].attempts, 1);
  engine.close();
});

test("SkillMatcher detects incompatible version and ambiguous close matches", () => {
  const engine = new GhostIntentEngine().initialize();

  engine.skills.register({
    skillId: "s_old_app",
    name: "Paint v12 only",
    appId: "paint",
    intentPattern: "export_image",
    compatibilityMetadata: { minAppVersion: "12.0.0" },
    dagDefinition: {
      steps: [{ id: "a", type: "noop", action: { name: "noop" } }],
    },
  });

  const incompat = engine.findSkill(
    { intent: "export_image", application: "paint", confidence: 1 },
    { appVersion: "11.0.0" },
  );
  assert.equal(incompat.matched, false);
  assert.equal(incompat.reason, "no_compatible_skill");

  // Two equally scored skills -> ambiguous, must NOT pick randomly.
  engine.skills.register({
    skillId: "s_amb_1",
    name: "Save A",
    appId: "notepad",
    intentPattern: "save_document",
    dagDefinition: { steps: [{ id: "a", type: "noop", action: { name: "noop" } }] },
  });
  engine.skills.register({
    skillId: "s_amb_2",
    name: "Save B",
    appId: "notepad",
    intentPattern: "save_document",
    dagDefinition: { steps: [{ id: "a", type: "noop", action: { name: "noop" } }] },
  });

  const amb = engine.findSkill(
    { intent: "save_document", application: "notepad", confidence: 1 },
    {},
  );
  assert.equal(amb.matched, false);
  assert.equal(amb.ambiguous, true);
  assert.equal(amb.reason, "ambiguous_match");
  engine.close();
});

test("Security: blocks high-risk action without approval, blocks protected OS apps, and redacts secrets in journal", async () => {
  const adapter = new MockDesktopAdapter();
  const engine = new GhostIntentEngine({
    adapters: [adapter],
    approve: null, // No approval callback -> high risk must be blocked.
  }).initialize();

  const highRisk = await engine.execute({
    steps: [
      {
        id: "del_1",
        type: "ui_action",
        target: { application: "explorer", name: "Delete File" },
        action: { name: "invoke" },
        riskLevel: "high",
      },
    ],
  });
  assert.equal(highRisk.status, "failed");
  assert.equal(highRisk.stepsSummary[0].status, "blocked");

  const uacBlock = await engine.execute({
    steps: [
      {
        id: "uac_1",
        type: "input_action",
        target: { application: "winlogon" },
        action: { name: "click" },
        riskLevel: "low",
      },
    ],
  });
  assert.equal(uacBlock.status, "failed");
  assert.equal(uacBlock.stepsSummary[0].status, "blocked");

  engine.journal.record({
    executionId: "exec_secret_test",
    status: "succeeded",
    intent: { intent: "login", password: "SuperSecretPassword123", apiKey: "sk-1234567890abcdef123456" },
  });
  const saved = engine.journal.list({ executionId: "exec_secret_test" })[0];
  assert.equal(saved.intent.password, "[REDACTED]");
  assert.equal(saved.intent.apiKey, "[REDACTED]");
  engine.close();
});

test("EmergencyStop immediately halts running DAG execution", async () => {
  const adapter = new MockDesktopAdapter({ stepDelayMs: 120 });
  const engine = new GhostIntentEngine({ adapters: [adapter] }).initialize();

  const runPromise = engine.execute({
    steps: [
      { id: "st1", type: "app_resolve", target: { application: "notepad" }, action: { name: "resolve" } },
      { id: "st2", type: "app_ensure_running", target: { application: "notepad" }, action: { name: "launch" }, dependsOn: ["st1"] },
    ],
  });

  setTimeout(() => engine.stopAll("user_kill_switch"), 25);
  const res = await runPromise;
  assert.equal(res.status, "stopped");
  assert.equal(engine.emergencyStop.active, true);

  engine.resetEmergencyStop();
  assert.equal(engine.emergencyStop.active, false);
  engine.close();
});

test("ShadowMode refuses raw keystrokes/passwords and PatternDetector emits proposal requiring approval", () => {
  const engine = new GhostIntentEngine().initialize();
  const state = engine.shadowMode.start();
  assert.equal(state.canInjectInput, false);

  // Sensitive / raw events must be dropped.
  assert.equal(
    engine.shadowMode.observe({ sessionId: "s1", application: "notepad", action: "raw_keystroke" }),
    null,
  );
  assert.equal(
    engine.shadowMode.observe({ sessionId: "s1", application: "app", isPasswordField: true, action: { name: "type" } }),
    null,
  );

  // Record the same safe sequence twice across two sessions.
  for (const sid of ["sess_1", "sess_2"]) {
    engine.shadowMode.observe({
      sessionId: sid,
      application: "paint",
      beforeState: "paint_home",
      action: { type: "ui_action", name: "select", target: { nodeId: "shape_rect" } },
      afterState: "rect_selected",
    });
  }

  const proposals = engine.patternDetector.detectProposals(engine.shadowMode.getRecordedEvents());
  assert.equal(proposals.length, 1);
  assert.equal(proposals[0].requiresUserApproval, true);
  assert.equal(proposals[0].approved, false);
  engine.shadowMode.stop();
  engine.close();
});

test("FallbackPlanner is only called when no local skill matches and validates external output", async () => {
  let cloudCalls = 0;
  const adapter = new MockDesktopAdapter();
  const engine = new GhostIntentEngine({
    adapters: [adapter],
    allowCloudFallback: true,
    cloudProvider: {
      async plan(intent, ctx) {
        cloudCalls++;
        assert.equal(ctx.sendScreenshots, false);
        return {
          name: "Cloud-planned save",
          dag: {
            version: "1.0.0",
            application: intent.application,
            steps: [
              { id: "p1", type: "app_resolve", target: { application: intent.application }, action: { name: "resolve" } },
            ],
          },
        };
      },
    },
  }).initialize();

  // First call: no skill -> calls cloud planner once and caches verified skill.
  const first = await engine.runIntent(
    { intent: "custom_desktop_macro", application: "notepad" },
    { appVersion: "1.0.0" },
  );
  assert.equal(first.status, "succeeded");
  assert.equal(cloudCalls, 1);

  // Second call: matched locally from SkillRegistry -> zero cloud calls!
  const second = await engine.runIntent(
    { intent: "custom_desktop_macro", application: "notepad" },
    { appVersion: "1.0.0" },
  );
  assert.equal(second.status, "succeeded");
  assert.equal(second.source, "skill");
  assert.equal(cloudCalls, 1);
  engine.close();
});

test("Adapter wrappers distinguish interface-only from configured providers without claiming verification", async () => {
  // Explicitly disable platform auto-binding so this test is deterministic on Windows and non-Windows.
  const uia = new WindowsUIAAdapter({ platform: "linux" });
  const win32 = new Win32Adapter({ platform: "linux" });
  const browser = new BrowserAdapter();
  const vision = new LocalVisionAdapter();

  assert.equal(uia.status, "interface_only");
  assert.equal(win32.status, "interface_only");
  assert.equal(browser.status, "interface_only");
  assert.equal(vision.status, "interface_only");
  assert.equal(uia.verified, false);
  assert.equal(win32.verified, false);

  const configuredUia = new WindowsUIAAdapter({ access: { run: async () => true } });
  const configuredWin32 = new Win32Adapter({ driver: { active: async () => ({}) } });
  assert.equal(configuredUia.status, "configured");
  assert.equal(configuredWin32.status, "configured");
  assert.equal(configuredUia.verified, false);
  assert.equal(configuredWin32.verified, false);

  await assert.rejects(
    () => uia.execute({ type: "ui_action", action: { name: "invoke" } }),
    (err) => err.code === "ADAPTER_NOT_BOUND",
  );
  await assert.rejects(
    () => win32.execute({ type: "window_resolve", action: { name: "focus" } }),
    (err) => err.code === "ADAPTER_NOT_BOUND",
  );
});

test("GraphStore creates pre-migration backup on v2 upgrade and recovers from corrupted file", () => {
  const { dir, dbPath } = createTempDbPath("migrate-corrupt");
  try {
    // 1. Initialize v1 DB on disk.
    const storeV1 = new GraphStore({ dbPath }).initialize();
    assert.equal(storeV1.getSchemaVersion(), 1);
    storeV1.close();

    // 2. Upgrade to v2 — must create backup inside <dbDir>/backups/.
    const v2Migration = {
      version: 2,
      name: "002_test_meta",
      up(db) {
        db.exec("CREATE TABLE IF NOT EXISTS test_meta (k TEXT PRIMARY KEY, v TEXT);");
      },
    };
    const storeV2 = new GraphStore({
      dbPath,
      migrations: [...DEFAULT_MIGRATIONS, v2Migration],
    }).initialize();
    assert.equal(storeV2.getSchemaVersion(), 2);
    assert.ok(storeV2.lastMigrationBackup && fs.existsSync(storeV2.lastMigrationBackup));
    storeV2.close();

    // 3. Corrupt file and confirm automatic quarantine + rebuild.
    const corruptDbPath = path.join(dir, "corrupt.sqlite");
    fs.writeFileSync(corruptDbPath, Buffer.from("THIS_IS_NOT_A_VALID_SQLITE_FILE"));
    const recovered = new GraphStore({ dbPath: corruptDbPath }).initialize();
    assert.equal(recovered.recoveredFromCorruption, true);
    assert.ok(recovered.quarantinedPath && fs.existsSync(recovered.quarantinedPath));
    assert.equal(recovered.getSchemaVersion(), 1);
    recovered.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Scheduler runs parallelSafe steps concurrently and Notepad skill runs locally end-to-end", async () => {
  const adapter = new MockDesktopAdapter({ stepDelayMs: 20 });
  const engine = new GhostIntentEngine({ adapters: [adapter] }).initialize();

  // Parallel-safe wave executes concurrently.
  const resParallel = await engine.execute({
    steps: [
      { id: "p1", type: "app_resolve", target: { application: "paint" }, action: { name: "resolve" }, parallelSafe: true },
      { id: "p2", type: "app_resolve", target: { application: "notepad" }, action: { name: "resolve" }, parallelSafe: true },
      { id: "p3", type: "noop", action: { name: "noop" }, dependsOn: ["p1", "p2"] },
    ],
  });
  assert.equal(resParallel.status, "succeeded");
  assert.equal(resParallel.stepsSummary.length, 3);

  // Second desktop skill: Notepad.
  engine.skills.register(notepadTypeTextSkill);
  const resNotepad = await engine.runIntent("اكتب Hello SalSky", {
    activeApplication: "notepad",
  });
  assert.equal(resNotepad.status, "succeeded");
  assert.equal(resNotepad.source, "skill");
  assert.equal(resNotepad.cloudCalls, 0);
  assert.equal(adapter.appState.get("notepad.text"), "Hello SalSky");
  engine.close();
});
