# DAG Format Reference — Ghost Intent Compiler (GIC)

Every executable plan in GIC is a **declarative, validated Directed Acyclic Graph (DAG)**. Arbitrary code (`eval`, `script`, `shell`, `powershell`, `cmd`, `bash`, `javascript`, etc.) is rejected before execution.

## Top-Level DAG Object

```json
{
  "id": "dag_paint_draw_shape",
  "version": "1.0.0",
  "application": "paint",
  "riskLevel": "low",
  "preconditions": [],
  "postconditions": [],
  "steps": [],
  "metadata": {}
}
```

- `steps` (required): Non-empty array of 1–200 step objects.
- `executionOrder` (computed): Topological order produced by Kahn's algorithm after cycle detection.

## Step Object

```json
{
  "id": "step_004_select_shape",
  "type": "ui_action",
  "target": {
    "application": "paint",
    "nodeId": "shape_rectangle",
    "role": "button",
    "name": "rectangle"
  },
  "action": {
    "name": "select",
    "value": "rectangle"
  },
  "dependsOn": ["step_003_focus_paint"],
  "preconditions": [],
  "postconditions": [
    {
      "type": "ui_selected",
      "method": "uia",
      "target": "shape_rectangle",
      "operator": "equals",
      "value": "rectangle"
    }
  ],
  "timeoutMs": 3000,
  "retryPolicy": { "maxAttempts": 1, "backoffMs": 50 },
  "recovery": null,
  "riskLevel": "low",
  "idempotent": true,
  "parallelSafe": false,
  "metadata": {}
}
```

## Supported Step Types & Actions

| `type` | Allowed `action.name` |
| --- | --- |
| `app_resolve` | `resolve` |
| `app_ensure_running` | `launch`, `focus` |
| `window_resolve` | `resolve`, `focus`, `maximize`, `minimize`, `restore` |
| `ui_action` | `activate`, `invoke`, `select`, `toggle`, `set_value`, `expand`, `collapse`, `read_property`, `focus`, `click_node` |
| `input_action` | `click`, `double_click`, `right_click`, `drag`, `move`, `scroll`, `press`, `type` |
| `browser_action` | `navigate`, `click_element`, `fill_input`, `read_element`, `wait_for_selector`, `verify_url` |
| `vision_action` | `locate_text`, `locate_region`, `ocr_read` |
| `verify_state` | `check_accessibility`, `check_dom`, `check_window`, `check_process`, `check_file`, `check_app_state`, `check_local_vision`, `check_patch` |
| `wait` | `delay`, `until_idle` |
| `noop` | `noop` |

## Supported Verification Methods

Preference order (most semantic/reliable first):
1. `accessibility` / `uia` (0.96)
2. `dom` (0.95)
3. `file_system` (0.95)
4. `app_state` (0.94)
5. `process` (0.92)
6. `win32` (0.90)
7. `local_ocr` (0.72)
8. `local_vision` (0.70)
9. `patch_diff` (0.65)

## Supported Condition Operators

`equals`, `not_equals`, `exists`, `not_exists`, `contains`, `matches`, `gte`, `lte`, `changed`.

## Template Parameters

String fields inside steps, preconditions, and postconditions may use `{{param}}` placeholders (e.g., `shape_{{shape}}`), resolved deterministically by `GhostIntentCompiler` from validated intent entities/params.

## Execution Rules

- Steps run strictly in dependency order (`dependsOn`).
- Only steps explicitly marked `parallelSafe: true` in the same ready wave may execute concurrently.
- If a step fails or is blocked, every downstream dependent step is marked `skipped`.
- Non-idempotent steps (`idempotent: false`) are never blindly retried when state may have changed.

## Target-relative desktop coordinates

Desktop `input_action` steps may use `action.coordinateSpace = "target_relative"` for `click` or `drag`. Coordinates are normalized fractions in the range `0..1` relative to the live UI Automation bounds of `step.target`:

```json
{
  "type": "input_action",
  "target": { "application": "paint", "name": "Canvas" },
  "action": {
    "name": "drag",
    "coordinateSpace": "target_relative",
    "from": { "x": 0.15, "y": 0.15 },
    "to": { "x": 0.75, "y": 0.7 }
  }
}
```

This avoids treating a sample's screen coordinates as universal. The adapter must find the target and read its current bounds; missing bounds cause an explicit failure. The Win32 bridge uses virtual-desktop geometry and enables process DPI awareness before resolving coordinates.

A condition may include a `selector` object for semantic UIA verification while retaining a stable logical `target` key for the mock adapter and journal.
