# Ghost Intent V — Architecture

## Product boundary

Ghost Intent V is a general-purpose local intent compilation and computer execution engine. Windows desktop applications, operating-system interfaces, browser environments, and future adapters are peers. Browser DOM/CDP is not a required part of desktop execution.

## Core data flow

### Known skill

`Intent -> Interpreter -> SkillMatcher -> Compiler -> DAG validation -> DAGExecutor -> Local Adapter -> StateVerifier -> Journal -> Skill outcome`

### Unknown or changed task

`Intent -> SkillMatcher -> Local templates -> FallbackPlanner (cache -> optional local planner -> optional cloud planner) -> PlanValidator -> DAGExecutor -> StateVerifier -> verified skill candidate`

Cloud planning is optional. Known validated skills do not require a network call.

## Responsibilities

- **Interpreter:** produces structured intent and parameters; the built-in interpreter is a deterministic AR/EN baseline, not a general LLM.
- **Compiler:** emits declarative DAGs; it does not perform operating-system actions.
- **Graph Store:** persists skills, application metadata, UI nodes, edges, and journal records in SQLite.
- **Skill Registry/Matcher:** retrieves compatible skills and checks confidence, application version, preconditions, and ambiguity.
- **DAG Executor:** schedules dependency-ready steps and coordinates cancellation, adapter dispatch, verification, and recovery.
- **Adapters:** translate declarative operations into platform-specific operations.
- **State Verifier:** checks postconditions against actual local state; dispatching an input is not proof of success.
- **Recorder/Pattern Detector:** stores passive observations and proposes candidate reusable patterns; proposals are not silently promoted as proven skills.

## Windows adapters

The standalone factory registers PowerShell-backed Windows UIA and Win32 adapters on Windows. UIA supports window/control discovery and supported Invoke, Select, and Value patterns. Win32 supports application resolution/launch, window focus, and input operations. Mouse/keyboard injection is disabled unless explicitly enabled with `GHOST_INTENT_ALLOW_INPUT=1` or constructor options.

The Win32 bridge sets process DPI awareness before reading virtual desktop geometry. Paint drawing uses normalized coordinates relative to a UIA-discovered canvas element rather than fixed screen coordinates. If the target element cannot be found, the operation fails instead of falling back to an arbitrary coordinate. The Paint example's postcondition uses a local pixel-region non-background sample; this is a narrow signal for the sample skill, not a general-purpose vision model.

## Explicit implementation boundaries

- Local vision/OCR requires an injected local provider; no vision model is bundled.
- Browser control requires an injected browser bridge; no browser runtime is mandatory.
- The default intent interpreter is rule-based AR/EN. It is a deterministic baseline and should be extended through a provider interface for broader language understanding.
- Real Windows acceptance testing is still required for the PowerShell bridges and Paint selectors.
