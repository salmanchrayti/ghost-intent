# Changelog

## [1.1.1] - 2026-12-24

- Clarified desktop adapter readiness: provider construction reports `configured`, not `bound` or live-verified.
- Added separate `configured` and `verified` fields to adapter diagnostics.
- Updated `doctor` to report configured and verified desktop adapters separately.
- Made adapter tests deterministic and platform-aware across Windows and non-Windows hosts.
- Added simulated Windows auto-configuration coverage without claiming live verification.
- Preserved automatic Windows provider configuration and disabled-by-default input injection.

## [1.1.0] - Standalone foundation

- Fixed target-platform inference in skill matching.
- Added persistent per-user standalone runtime and CLI.
- Added PowerShell-backed Windows UI Automation and Win32 bridges.
- Added cancellation propagation to native PowerShell operations.
- Added opt-in keyboard/mouse injection and target-relative coordinate resolution.
- Replaced fixed Paint sample coordinates with UIA-anchored normalized canvas coordinates.
- Added standalone, platform matching, and coordinate-resolution tests.
- Updated architecture, integration, security, DAG, and implementation documentation.
