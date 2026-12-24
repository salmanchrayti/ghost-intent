# Integration Contract — Ghost Intent V

`GhostIntentEngine` is the reusable SDK surface. SalSky is one possible host, not a runtime dependency.

## Standalone runtime

Use `createStandaloneEngine(options)` from `index.js` to create a persistent engine. It selects a per-user data directory unless `dbPath` or `GHOST_INTENT_HOME` is supplied. On Windows it registers native PowerShell-backed UIA and Win32 adapters by default. Input injection remains disabled unless explicitly enabled.

## Public methods

- `initialize()` — initializes the store and runtime services.
- `registerAdapter(adapter, priority)` — registers a platform adapter.
- `interpretIntent(input, context)` — interprets AR/EN text or a structured intent locally.
- `findSkill(intent, context)` — finds compatible skills.
- `compile(intent, skill, context)` — compiles a validated DAG.
- `runIntent(input, context)` — runs the complete interpret/match/compile/execute/verify/journal path.
- `execute(dag, options)` — executes a validated DAG.
- `verify(conditions, adapter, context)` — verifies local postconditions.
- `cancel(executionId, reason)` — cancels one execution.
- `stopAll(reason)` — triggers the emergency stop and cancels active executions.
- `resetEmergencyStop()` — resets the stop latch.
- `getExecutionStatus(executionId)` — returns execution status.
- `getMetrics()` — returns timings and counters.
- `close()` — closes the SQLite connection.

## Adapter contract

Adapters implement `name`, `supportedStepTypes`, `supports(step)`, `execute(step, context)`, and optionally `verify(condition, context)` and `rollback(step, context)`.

The adapter must return truthful results. A successful dispatch does not mean the task succeeded; postconditions are evaluated separately.

## Future SalSky integration

SalSky may bind its existing native capabilities through adapters:

| Ghost Intent V | Possible SalSky host binding |
| --- | --- |
| `WindowsUIAAdapter.access` | `app/controls/platform.js` |
| `Win32Adapter.driver` | `app/native.js` |
| `Win32Adapter.pointer` | `app/pointer.js` |
| `LocalVisionAdapter.ocrEngine` | existing local OCR provider |
| `BrowserAdapter.browserBridge` | browser control modules |
| `FallbackPlanner` providers | configured local/cloud model clients |

No SalSky source files are modified by this project. The host chooses which adapters to register and how to manage lifecycle.

## Adapter readiness states

Adapter registration and provider construction are not proof of successful desktop access. The registry reports:

- `interface_only`: no provider/driver is attached.
- `configured`: a provider/driver is attached and can be called, but no live readiness check has been recorded.
- `verified`: reserved for a future explicit, read-only readiness check; constructing an adapter or registering a host bridge must never set it.

`doctor` reports `desktopAdaptersConfigured` and `desktopAdaptersVerified` separately. It does not move the pointer, type, click, scroll, or otherwise exercise input injection. Input injection remains disabled unless explicitly enabled by the host/runtime configuration.

