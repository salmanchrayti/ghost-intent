# Database Schema — Local Graph & Cache Store

Backed by Node's built-in `node:sqlite` (`DatabaseSync`) with `PRAGMA foreign_keys = ON`, WAL journaling (for file-backed DBs), automatic pre-migration backups, `quick_check` corruption quarantine, and `REINDEX` / `ANALYZE` support.

## Tables (Migration `001_initial`)

1. **`schema_migrations`**: Tracks applied migration versions.
2. **`applications`**: `app_id`, `name`, `executable_identity`, `version`, `window_class`, `supported_adapters`, `last_known_compatibility`, `fingerprint`, `metadata`, timestamps.
3. **`ui_nodes`**: `node_id`, `app_id` (FK), `parent_node_id`, `role`, `name`, `accessible_description`, `control_type`, `supported_actions`, `enabled`, `visible`, `stable_identifier`, `confidence`, `last_observed_at`, `metadata`. (Coordinates are intentionally NOT the primary identity.)
4. **`states`**: `state_id`, `app_id` (FK), `window_identity`, `active_document_identity`, `relevant_node_states`, `preconditions`, `fingerprint`, `version`, `confidence`, `timestamp`.
5. **`skills`**: `skill_id`, `name`, `description`, `app_id` (FK), `intent_pattern`, `preconditions`, `dag_definition`, `postconditions`, `risk_level`, `version`, `status`, `success_count`, `failure_count`, `last_successful_execution`, `compatibility_metadata`, timestamps.
6. **`graph_edges`**: `edge_id`, `source_type`, `source_id`, `relation`, `target_type`, `target_id`, `weight`, `metadata`, `created_at`.
7. **`journal_entries`**: `entry_id`, `execution_id`, `intent`, `skill_id`, `skill_version`, `status`, `local_steps`, `cloud_calls`, `fallback_reason`, `cancelled`, `duration_ms`, `steps_summary`, `errors`, `recovery_events`, `created_at`.

All SQL lives strictly inside `graph/migrations/` and `graph/repositories.js`. Sensitive keys/credentials are rejected before persistence and redacted in journal logs.
