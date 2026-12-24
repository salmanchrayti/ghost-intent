"use strict";

/**
 * Ghost Intent Compiler (GIC) — Standalone Local Intelligence & Execution Engine.
 * Exposes a clean, documented Integration Contract for future embedding into SalSky.
 */
const { GraphStore } = require("./graph/graph-store");
const { createRepositories } = require("./graph/repositories");
const { SkillRegistry } = require("./skills/skill-registry");
const { IntentInterpreter } = require("./core/intent-interpreter");
const { SkillMatcher } = require("./core/skill-matcher");
const { GhostIntentCompiler } = require("./core/compiler");
const { DAGExecutor } = require("./vm/dag-executor");
const { StateVerifier } = require("./verification/state-verifier");
const { RecoveryEngine } = require("./recovery/recovery-engine");
const { EmergencyStop } = require("./security/emergency-stop");
const { RiskPolicy } = require("./security/risk-policy");
const { SandboxAdapter } = require("./security/sandbox");
const { PermissionBroker } = require("./security/permission-broker");
const { ExecutionJournal } = require("./journal/execution-journal");
const { PerformanceMonitor } = require("./metrics/performance-monitor");
const { ShadowMode } = require("./recorder/shadow-mode");
const { PatternDetector } = require("./recorder/pattern-detector");
const { FallbackPlanner } = require("./planner/fallback-planner");
const { AdapterRegistry } = require("./adapters/adapter-interface");
const { WindowsUIAAdapter } = require("./adapters/windows/uia-adapter");
const { PowerShellUIAProvider } = require("./adapters/windows/powershell-uia-provider");
const { Win32Adapter } = require("./adapters/win32/win32-adapter");
const { PowerShellWin32Driver } = require("./adapters/win32/powershell-win32-driver");
const { BrowserAdapter } = require("./adapters/browser/browser-adapter");
const { LocalVisionAdapter } = require("./adapters/local-vision/local-vision-adapter");
const { MockDesktopAdapter } = require("./adapters/mock-adapter");

class GhostIntentEngine {
  constructor(options = {}) {
    this.options = options;
    this.store = new GraphStore({ dbPath: options.dbPath || ":memory:", migrations: options.migrations });
    this.repos = null;
    this.metrics = new PerformanceMonitor();
    this.emergencyStop = options.emergencyStop || new EmergencyStop();
    this.riskPolicy = new RiskPolicy(options.riskOptions);
    this.sandbox = new SandboxAdapter(options.sandboxOptions);
    this.permissionBroker = new PermissionBroker({
      emergencyStop: this.emergencyStop,
      riskPolicy: this.riskPolicy,
      sandbox: this.sandbox,
      approve: options.approve || null,
    });
    this.interpreter = new IntentInterpreter();
    this.compiler = new GhostIntentCompiler(options.compilerOptions);
    this.verifier = new StateVerifier();
    this.recoveryEngine = new RecoveryEngine(options.recoveryOptions);
    this.adapterRegistry = new AdapterRegistry();
    this.shadowMode = new ShadowMode();
    this.patternDetector = new PatternDetector(options.patternOptions);
    this.fallbackPlanner = new FallbackPlanner({
      localSlmProvider: options.localSlmProvider || null,
      cloudProvider: options.cloudProvider || null,
      allowCloudFallback: options.allowCloudFallback === true,
      metrics: this.metrics,
    });

    this.skills = null;
    this.matcher = null;
    this.executor = null;
    this.journal = null;
    this.initialized = false;
  }

  initialize() {
    if (this.initialized) return this;
    this.store.initialize();
    this.repos = createRepositories(this.store);
    this.skills = new SkillRegistry(this.repos.skills, {
      edgesRepo: this.repos.edges,
      appRepo: this.repos.applications,
      cacheOptions: this.options.cacheOptions,
    });
    this.matcher = new SkillMatcher(this.skills, this.options.matcherOptions);
    this.journal = new ExecutionJournal(this.repos.journal);
    this.executor = new DAGExecutor({
      adapterRegistry: this.adapterRegistry,
      verifier: this.verifier,
      permissionBroker: this.permissionBroker,
      recoveryEngine: this.recoveryEngine,
      emergencyStop: this.emergencyStop,
      metrics: this.metrics,
    });

    if (this.options.adapters) {
      for (const item of this.options.adapters) {
        if (item.adapter) {
          this.adapterRegistry.register(item.adapter, item.priority ?? 0);
        } else {
          this.adapterRegistry.register(item, 0);
        }
      }
    }

    this.initialized = true;
    return this;
  }

  _assertReady() {
    if (!this.initialized) {
      throw new Error("GhostIntentEngine must be initialized via initialize()");
    }
  }

  registerAdapter(adapter, priority = 0) {
    return this.adapterRegistry.register(adapter, priority);
  }

  interpretIntent(input, context = {}) {
    const t0 = this.metrics.startTimer();
    const result = this.interpreter.interpret(input, context);
    this.metrics.endTimer("intent_interpretation_ms", t0);
    return result;
  }

  findSkill(intent, context = {}) {
    this._assertReady();
    const t0 = this.metrics.startTimer();
    const result = this.matcher.match(intent, context);
    this.metrics.endTimer("skill_lookup_ms", t0);
    return result;
  }

  compile(intent, skill = null, context = {}) {
    const t0 = this.metrics.startTimer();
    const result = this.compiler.compile(intent, skill, context);
    this.metrics.endTimer("dag_compilation_ms", t0);
    return result;
  }

  async runIntent(input, context = {}) {
    this._assertReady();
    this.metrics.increment("executions");

    const intent = this.interpretIntent(input, context);
    const match = this.findSkill(intent, context);

    if (match.ambiguous) {
      return {
        status: "clarification_required",
        reason: "ambiguous_match",
        intent,
        candidates: match.candidates,
      };
    }

    let compiled;
    let fallbackReason = null;
    let cloudCalls = 0;

    if (match.matched) {
      compiled = this.compile(intent, match.skill, context);
    } else {
      compiled = this.compile(intent, null, context);
      if (!compiled.compiled) {
        fallbackReason = match.reason;
        const planned = await this.fallbackPlanner.plan(intent, context, fallbackReason);
        if (!planned.planned) {
          this.journal.record({
            intent,
            status: "no_skill_or_plan",
            fallbackReason,
            cloudCalls: planned.cloudCalled ? 1 : 0,
          });
          return {
            status: "no_skill_or_plan",
            reason: planned.reason,
            intent,
          };
        }
        cloudCalls = planned.cloudCalled ? 1 : 0;
        compiled = {
          compiled: true,
          source: planned.source,
          skillId: null,
          skillVersion: planned.plan.dag.version,
          dag: planned.plan.dag,
          suggestedSkillName: planned.plan.name,
        };
      }
    }

    const result = await this.execute(compiled.dag, {
      intent,
      skillId: compiled.skillId,
      skillVersion: compiled.skillVersion,
      state: context.state,
      activeApplication: intent.application || context.activeApplication,
    });

    if (compiled.skillId) {
      this.skills.recordExecution(compiled.skillId, result.status === "succeeded");
    } else if (
      result.status === "succeeded" &&
      optionsShouldCacheSkill(context, compiled)
    ) {
      // Cache only verified successful plans.
      this.skills.register({
        name: compiled.suggestedSkillName || `Learned ${intent.intent}`,
        appId: intent.application,
        intentPattern: intent.intent,
        dagDefinition: compiled.dag,
        riskLevel: compiled.dag.riskLevel,
        compatibilityMetadata: context.appVersion
          ? { minAppVersion: context.appVersion }
          : {},
      });
    }

    if (cloudCalls === 0) {
      this.metrics.increment("localExecutions");
    }

    this.journal.record({
      executionId: result.executionId,
      intent,
      skillId: compiled.skillId,
      skillVersion: compiled.skillVersion,
      status: result.status,
      localSteps: result.stepsSummary.filter((s) => s.status === "succeeded").length,
      cloudCalls,
      fallbackReason,
      cancelled: result.status === "cancelled" || result.status === "stopped",
      durationMs: result.durationMs,
      stepsSummary: result.stepsSummary,
      errors: result.errors,
      recoveryEvents: result.recoveryEvents,
    });

    return {
      ...result,
      intent,
      source: compiled.source,
      cloudCalls,
    };
  }

  async execute(dag, options = {}) {
    this._assertReady();
    return await this.executor.execute(dag, options);
  }

  async verify(conditions, adapter, context = {}) {
    return await this.verifier.verifyConditions(conditions, adapter, context);
  }

  cancel(executionId, reason) {
    return this.executor ? this.executor.cancel(executionId, reason) : false;
  }

  stopAll(reason = "emergency_stop") {
    this.emergencyStop.trigger(reason);
    if (this.executor) this.executor.cancelAll(reason);
    return true;
  }

  resetEmergencyStop() {
    return this.emergencyStop.reset();
  }

  getExecutionStatus(executionId) {
    return this.executor ? this.executor.getExecutionStatus(executionId) : null;
  }

  getMetrics() {
    return this.metrics.snapshot();
  }

  close() {
    this.store.close();
    this.initialized = false;
  }
}

function createStandaloneEngine(options = {}) {
  const { getDatabasePath } = require("./runtime/paths");
  const dbPath = options.dbPath || getDatabasePath(options.paths || {});
  const win32Options = options.win32Options || {
    allowInputInjection: process.env.GHOST_INTENT_ALLOW_INPUT === "1",
  };
  const adapters = options.adapters ?? (process.platform === "win32"
    ? [new WindowsUIAAdapter(options.uiaOptions), new Win32Adapter(win32Options)]
    : []);
  return new GhostIntentEngine({ ...options, adapters, dbPath }).initialize();
}

function optionsShouldCacheSkill(context, compiled) {
  if (context.cacheVerifiedPlan === false) return false;
  return compiled.source === "local_slm" || compiled.source === "cloud_planner";
}

module.exports = {
  GhostIntentEngine,
  createStandaloneEngine,
  GraphStore,
  createRepositories,
  SkillRegistry,
  IntentInterpreter,
  SkillMatcher,
  GhostIntentCompiler,
  DAGExecutor,
  StateVerifier,
  RecoveryEngine,
  EmergencyStop,
  RiskPolicy,
  SandboxAdapter,
  PermissionBroker,
  ExecutionJournal,
  PerformanceMonitor,
  ShadowMode,
  PatternDetector,
  FallbackPlanner,
  AdapterRegistry,
  WindowsUIAAdapter,
  PowerShellUIAProvider,
  Win32Adapter,
  PowerShellWin32Driver,
  BrowserAdapter,
  LocalVisionAdapter,
  MockDesktopAdapter,
};
