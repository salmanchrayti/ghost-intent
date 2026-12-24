<div align="center">

<img src="assets/ghost-intent-logo.png" alt="Ghost Intent logo" width="280" />

# Ghost Intent V 1.1.1

### The Local Intelligence & Execution Engine

**Understand the intent. Compile the task. Execute locally. Verify the result.**

[![Version](https://img.shields.io/badge/version-1.1.1-6f42c1?style=for-the-badge)](package.json)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.13-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=for-the-badge)](LICENSE)
[![Dependencies](https://img.shields.io/badge/runtime%20dependencies-none-brightgreen?style=for-the-badge)](package.json)
[![Platform](https://img.shields.io/badge/desktop%20automation-Windows-0078D4?style=for-the-badge&logo=windows&logoColor=white)](docs/WINDOWS_VALIDATION.md)
[![JavaScript](https://img.shields.io/badge/JavaScript-ES2023-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)](https://developer.mozilla.org/en-US/docs/Web/JavaScript)
[![PowerShell](https://img.shields.io/badge/PowerShell-Windows-5391FE?style=for-the-badge&logo=powershell&logoColor=white)](https://learn.microsoft.com/powershell/)
[![SQLite](https://img.shields.io/badge/SQLite-Local%20Storage-003B57?style=for-the-badge&logo=sqlite&logoColor=white)](https://sqlite.org/)
[![JSON](https://img.shields.io/badge/JSON-Skill%20Definitions-64748B?style=for-the-badge&logo=json&logoColor=white)](https://www.json.org/)
[![Markdown](https://img.shields.io/badge/Markdown-Documentation-000000?style=for-the-badge&logo=markdown&logoColor=white)](https://www.markdownguide.org/)

*An independent, local-first engine for turning user intent into structured, verifiable computer actions.*

</div>

---

## What is Ghost Intent V?

Ghost Intent V is a standalone **intent compilation and local computer-execution engine**. It is designed to sit between what a person wants to accomplish and the applications and operating-system interfaces that can carry out that task.

Instead of treating automation as a sequence of fragile clicks, Ghost Intent V separates the work into a pipeline:

1. **Interpret** â€” receive a natural-language or structured intent and identify the task to perform.
2. **Match** â€” find a registered skill that can handle the requested task.
3. **Compile** â€” turn the selected skill into a validated Directed Acyclic Graph (DAG) execution plan.
4. **Execute** â€” run the plan through local adapters using the execution engine.
5. **Verify** â€” inspect postconditions to determine whether the intended result was achieved.
6. **Recover and record** â€” apply configured recovery behavior and record execution history for later analysis and reuse.

The engine is **local-first**: its core execution path, skill registry, graph store, and runtime are designed to work on the user's machine. A cloud planner can be integrated as an optional fallback, but it is not required for the local execution pipeline.

Ghost Intent V is not a browser automation product. Windows desktop automation is a first-class target, while browser and local-vision integrations are adapters that can participate alongside other execution environments.

## Why it exists

Computer automation often breaks when it depends on fixed coordinates, one-off scripts, or assumptions about the current screen. Ghost Intent V takes a more structured approach:

- **Intent before interaction:** represent the task before attempting to carry it out.
- **Plans instead of improvised click sequences:** compile work into explicit, inspectable DAG steps.
- **Skills that can be registered and reused:** keep task knowledge separate from the engine itself.
- **Verification after execution:** check observable postconditions rather than assuming that an action succeeded.
- **Recovery as an engine concern:** make retry and recovery behavior part of the execution architecture.
- **Adapters instead of platform lock-in:** connect the engine to different applications and environments through defined interfaces.
- **Local data ownership:** persist runtime data in a local SQLite database by default.

## Current capabilities

| Area | What is included | Implementation status |
|---|---|---|
| Intent processing | Intent interpretation, schemas, and skill matching | Implemented |
| Compilation | Skill-to-DAG compilation and graph validation | Implemented |
| Execution | DAG executor, scheduler, execution context, and cancellation | Engine implemented; desktop validation pending |
| Local storage | SQLite graph store, migrations, repositories, and persistent runtime | Implemented |
| Skills | Registry, validation, caching, and semantic versioning support | Implemented |
| Verification | State and confidence verification primitives | Implemented; application-specific validation pending |
| Recovery | Configurable retry and recovery policy | Implemented |
| Recording | Execution journal and passive observation / pattern-proposal foundations | Foundational |
| Planning | Local planning interfaces and optional cloud-fallback interfaces | Integration interfaces |
| Windows UI Automation | PowerShell-backed UI Automation bridge | Implemented; live validation pending |
| Windows desktop control | Win32 bridge for application/window operations and input actions | Implemented; live validation pending |
| Browser | Browser integration adapter | Integration point |
| Local Vision | Injectable local vision/OCR provider interface | Interface only; no built-in model |
| Developer interface | Standalone CLI and JavaScript SDK entry point | Implemented |
### Important implementation status

Ghost Intent V **1.1.1 is an actively developed foundation**, not a claim of a finished, universally reliable desktop agent.

- The core engine and automated tests run on Node.js 22.13 or later.
- Windows UI Automation and Win32 PowerShell bridges are implemented, but still require live acceptance testing on real Windows installations.
- The current automated suite uses mock adapters for much of the execution pipeline. Passing those tests does not establish that every Windows application can be controlled successfully.
- Paint, Notepad, DPI scaling, multi-monitor behavior, and real-world UI element discovery still need dedicated Windows validation.
- Local vision is an injectable provider interface; this release does not include a built-in vision model.
- The browser adapter is an integration point, not a bundled browser runtime.
- Recording and pattern proposals provide foundations for learning workflows; this release should not be described as a fully autonomous self-learning system.

See [Windows Validation](docs/WINDOWS_VALIDATION.md) and the [Implementation Report](docs/IMPLEMENTATION_REPORT.md) for the current validation boundaries.

## Architecture at a glance

```text
User Intent
    |
    v
Intent Interpreter
    |
    v
Skill Registry & Matcher <----> SQLite Graph / Memory Store
    |
    v
Ghost Intent Compiler
    |
    v
DAG Execution Plan
    |
    v
Intent VM / DAG Executor
    |
    +------> Windows UI Automation Adapter
    |
    +------> Win32 Desktop Adapter
    |
    +------> Browser Adapter (integration)
    |
    +------> Local Vision Provider (integration)
    |
    v
State Verification
    |
    +------> Recovery Engine
    |
    v
Execution Journal & Metrics
```

### Project structure

- `core/` â€” intent interpretation, schemas, skill matching, and DAG compilation.
- `graph/` â€” SQLite graph store, migrations, repositories, and validation.
- `skills/` â€” skill registry, cache, and versioning.
- `vm/` â€” DAG executor, scheduler, execution context, and cancellation.
- `verification/` â€” state and confidence verification.
- `recovery/` â€” retry and recovery policies.
- `recorder/` â€” passive observation and pattern-proposal foundations.
- `journal/` and `metrics/` â€” execution history and runtime metrics.
- `planner/` â€” local and optional fallback planning interfaces.
- `adapters/windows/` â€” Windows UI Automation adapter and PowerShell bridge.
- `adapters/win32/` â€” Win32 desktop adapter and PowerShell bridge.
- `adapters/browser/` â€” browser integration adapter.
- `adapters/local-vision/` â€” injectable local vision/OCR provider adapter.
- `runtime/` â€” standalone runtime and platform-specific data paths.
- `bin/` â€” command-line interface.
- `examples/` â€” example skill definitions.
- `test/` â€” automated tests.
- `docs/` â€” architecture, integration, security, DAG, and validation documentation.

## Requirements

- **Node.js 22.13.0 or later** (`node:sqlite` is used; no third-party runtime package is required).
- **Windows desktop adapters:** Windows with Windows PowerShell and the operating-system UI Automation assemblies.
- **Other operating systems:** the core engine and mock-based development/test workflow can run on supported Node.js environments; the Windows desktop bridges are Windows-specific.

## Getting started

Clone or download the repository, then run the following from its root directory:

```bash
npm test
node bin/ghost-intent.js init
node bin/ghost-intent.js doctor
node bin/ghost-intent.js skills list
```

On Windows, you can also inspect the desktop environment with the read-oriented commands:

```powershell
node bin/ghost-intent.js windows list
node bin/ghost-intent.js windows inspect notepad
```

Interpret an example intent (without executing it):

```bash
node bin/ghost-intent.js interpret "open Paint and draw a blue rectangle"
```

This command parses and resolves the intent; it does not execute desktop actions.

### CLI commands

```text
ghost-intent init
ghost-intent doctor
ghost-intent skills list
ghost-intent skills validate <skill.json>
ghost-intent skills add <skill.json>
ghost-intent windows list
ghost-intent windows inspect <application>
ghost-intent interpret <intent>
ghost-intent metrics
```

`skills add` accepts JSON skill definitions. It does not execute arbitrary JavaScript skill files.

## Use Ghost Intent V as a library

The standalone factory creates an engine with persistent local storage and registers the platform adapters available on the host:

```js
const { createStandaloneEngine } = require("./index");

const engine = createStandaloneEngine();

try {
  const result = engine.interpretIntent("open Paint");
  console.log(result);
  console.log(engine.skills.list());
} finally {
  engine.close();
}
```

For a custom host or product integration, instantiate `GhostIntentEngine`, register the adapters supplied by the host, and initialize the engine. The integration boundary is documented in [INTEGRATION_CONTRACT.md](docs/INTEGRATION_CONTRACT.md).

## Local data location

The standalone runtime stores its SQLite database in the user's application-data directory:

| Operating system | Default location |
|---|---|
| Windows | `%LOCALAPPDATA%\GhostIntent\ghost-intent.sqlite` |
| macOS | `~/Library/Application Support/GhostIntent/ghost-intent.sqlite` |
| Linux | `$XDG_DATA_HOME/ghost-intent/ghost-intent.sqlite`, or `~/.local/share/ghost-intent/ghost-intent.sqlite` |

Set `GHOST_INTENT_HOME` to override the base data directory.

## Desktop input configuration

The Windows adapter can perform application and window operations without enabling keyboard or mouse injection. **Keyboard and mouse input injection is disabled by default.**

To explicitly enable it for a process that creates the standalone engine, set:

```powershell
$env:GHOST_INTENT_ALLOW_INPUT = "1"
```

Leave the variable unset to keep input injection disabled. The adapter uses live UI Automation bounds for target-relative coordinate operations and validates coordinates before dispatching input. Review [SECURITY_MODEL.md](docs/SECURITY_MODEL.md) before enabling desktop input in an environment where unintended interaction could have consequences.

## Testing and validation

Run the automated suite:

```bash
npm test
```

The mock-based tests exercise core compilation and execution, persistence, offline skill execution, cancellation, recovery, validation, and adapter-facing behavior. They are useful for development, but **they are not a substitute for live Windows acceptance tests**.

For Windows validation steps and known limitations, see [WINDOWS_VALIDATION.md](docs/WINDOWS_VALIDATION.md).

## Design principles

- **Local-first:** keep the core runtime and its data on the user's machine.
- **Modular:** applications and operating-system capabilities connect through adapters.
- **Inspectable:** skills, DAG plans, execution records, and verification results should be understandable.
- **Reusable:** separate task skills from the engine so that capabilities can be registered and shared.
- **Practical:** prefer direct, maintainable implementations over unnecessary infrastructure.

## Roadmap

The project is being developed toward a more capable general-purpose local execution engine. Areas for continued work include:

- Live Windows validation across applications, display configurations, and UI Automation controls.
- Broader and more reliable intent-to-skill resolution.
- Stronger reusable skill authoring and lifecycle tooling.
- More complete state observation and verification strategies.
- Maturing the recorder and learning workflow from recorded experience into validated, reusable skills.
- Optional vision and browser providers through adapter interfaces.
- A stable integration contract for embedding Ghost Intent V in other applications without making it dependent on them.

Roadmap items are goals, not claims that those capabilities are complete in this release.

## Contributing

Contributions, issue reports, test cases, and adapter implementations are welcome. Please include the operating system, Node.js version, reproduction steps, and whether a report comes from a mock test or a live desktop run. Avoid including private screen contents, credentials, or other sensitive data in issue reports.

## License

Ghost Intent V is released under the [MIT License](LICENSE).

---

## Author & Developer

**Created and developed by Salman Chrayti.**

GitHub: **[@salmanchrayti](https://github.com/salmanchrayti)**

*Ghost Intent V â€” The Local Intelligence & Execution Engine.*




---

## Architecture Overview

The diagram below illustrates the architecture of Ghost Intent, including its core engine, execution pipeline, adapters, and standalone runtime.

<div align="center">

<img src="assets/ghost-intent-architecture.png" alt="Ghost Intent Architecture Diagram" width="100%" />

</div>
