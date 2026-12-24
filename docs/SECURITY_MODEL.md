# Security, Privacy, and User Control

Ghost Intent V aims for predictable execution with safeguards proportional to actual impact. Safeguards must not become an unrelated permission framework or silently remove legitimate desktop capabilities.

## Execution boundaries

- DAGs are declarative and schema-validated; arbitrary generated code and shell payloads are not executable step types.
- Adapters receive only validated operations and return explicit results.
- `EmergencyStop` can cancel active execution.
- Protected secure-desktop and credential surfaces are not ordinary automation targets.
- Destructive or externally consequential operations are classified separately from ordinary local UI work.

## Input injection

The standalone Windows Win32 bridge can launch and focus apps without injecting mouse or keyboard input. Input injection is disabled by default. The owner can enable it explicitly through `GHOST_INTENT_ALLOW_INPUT=1` or adapter construction options. There are no recurring prompts for ordinary typing, clicking, scrolling, or dragging once enabled.

Target-relative coordinates are resolved from a live UI Automation bounding rectangle. The adapter rejects missing bounds and out-of-range normalized coordinates rather than silently using fixed screen positions.

## Privacy

- SQLite is local by default.
- Known-skill execution does not require network access.
- Cloud planning is optional and separately configured.
- Screenshots are not uploaded by the ordinary known-skill execution path.
- Recorder mode is passive and should not store raw passwords or authentication secrets.
- Journal and graph validation redact/reject sensitive fields.

## Dependency policy

No dependency is added without a concrete capability requirement. The current runtime uses Node built-ins and Windows PowerShell/.NET UI Automation on Windows. No cloud provider, browser runtime, or vision model is mandatory.

## Desktop adapter readiness

A configured Windows UIA/Win32 provider is not considered verified merely because its PowerShell bridge object was constructed. Diagnostics distinguish configuration from verification and do not perform input actions as a health check. Win32 input injection remains disabled by default.

