# Windows Validation Checklist

This checklist is intentionally split into read-only checks and input-injection checks.

## 1. Read-only runtime checks

Run from the project directory in PowerShell:

```powershell
node --version
node bin/ghost-intent.js doctor
node bin/ghost-intent.js windows list
```

Expected: Node is `>=22.13.0`; the standalone database initializes; on Windows, `windows_uia` and `win32` adapters appear as `configured`, with `verified: false` (provider construction alone is not a live health check). `inputInjectionEnabled` should be `false` unless it was explicitly enabled.

## 2. Inspect application accessibility trees

Open Paint and Notepad manually, then run:

```powershell
node bin/ghost-intent.js windows inspect paint
node bin/ghost-intent.js windows inspect notepad
```

Use the returned accessible names, control types, AutomationIds, and bounds to validate or refine skill selectors. Do not assume English UI names on a localized Windows installation.

## 3. Process and window checks

Use `doctor` and the read-only window listing before testing any interaction. Confirm the intended application process and window are discoverable.

## 4. Input-injection acceptance

Do not enable keyboard/mouse injection until the host computer is stable and the operator explicitly chooses to test it. When ready, enable it for the current PowerShell session only:

```powershell
$env:GHOST_INTENT_ALLOW_INPUT = "1"
node bin/ghost-intent.js doctor
```

The doctor output must show `inputInjectionEnabled: true`. Begin with a harmless, bounded Notepad text-entry test. Do not start with Paint drawing, scrolling loops, or multi-step unattended workflows.

## 5. Paint acceptance

Before executing the Paint example:

- Inspect Paint's UIA tree and confirm the shape selector, color selector, and canvas selector.
- Confirm the canvas has a usable bounding rectangle.
- Confirm the Paint window is foreground and unobstructed.
- Confirm the skill's normalized points are inside the canvas bounds.

Then run one controlled drawing operation and inspect the actual result. The current local pixel-region verifier checks for non-background pixels in the canvas region; it is not semantic image understanding and may need refinement for different Paint versions, themes, or pre-existing canvas content.

## 6. Record results

Record Windows version, Node/Electron runtime, PowerShell version, display scale, monitor layout, adapter status, test result, and measured task latency. Keep mock benchmarks separate from live desktop measurements.
