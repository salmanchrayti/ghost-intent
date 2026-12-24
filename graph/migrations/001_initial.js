"use strict";

/**
 * Migration 001 — Initial schema for Ghost Intent Compiler Local Graph & Cache Store.
 */
module.exports = {
  version: 1,
  name: "001_initial",
  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS applications (
        app_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        executable_identity TEXT,
        version TEXT,
        window_class TEXT,
        supported_adapters TEXT NOT NULL DEFAULT '[]',
        last_known_compatibility TEXT,
        fingerprint TEXT,
        metadata TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_applications_name ON applications(name);
      CREATE INDEX IF NOT EXISTS idx_applications_window_class ON applications(window_class);

      CREATE TABLE IF NOT EXISTS ui_nodes (
        node_id TEXT PRIMARY KEY,
        app_id TEXT NOT NULL,
        parent_node_id TEXT,
        role TEXT,
        name TEXT,
        accessible_description TEXT,
        control_type TEXT,
        supported_actions TEXT NOT NULL DEFAULT '[]',
        enabled INTEGER NOT NULL DEFAULT 1,
        visible INTEGER NOT NULL DEFAULT 1,
        stable_identifier TEXT,
        confidence REAL NOT NULL DEFAULT 1.0,
        last_observed_at INTEGER NOT NULL,
        metadata TEXT NOT NULL DEFAULT '{}',
        FOREIGN KEY (app_id) REFERENCES applications(app_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_ui_nodes_app ON ui_nodes(app_id);
      CREATE INDEX IF NOT EXISTS idx_ui_nodes_role_name ON ui_nodes(app_id, role, name);
      CREATE INDEX IF NOT EXISTS idx_ui_nodes_stable ON ui_nodes(app_id, stable_identifier);

      CREATE TABLE IF NOT EXISTS states (
        state_id TEXT PRIMARY KEY,
        app_id TEXT NOT NULL,
        window_identity TEXT,
        active_document_identity TEXT,
        relevant_node_states TEXT NOT NULL DEFAULT '{}',
        preconditions TEXT NOT NULL DEFAULT '[]',
        fingerprint TEXT NOT NULL,
        version TEXT NOT NULL DEFAULT '1.0.0',
        confidence REAL NOT NULL DEFAULT 1.0,
        timestamp INTEGER NOT NULL,
        FOREIGN KEY (app_id) REFERENCES applications(app_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_states_app ON states(app_id);
      CREATE INDEX IF NOT EXISTS idx_states_fingerprint ON states(app_id, fingerprint);

      CREATE TABLE IF NOT EXISTS skills (
        skill_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        app_id TEXT,
        intent_pattern TEXT NOT NULL,
        preconditions TEXT NOT NULL DEFAULT '[]',
        dag_definition TEXT NOT NULL,
        postconditions TEXT NOT NULL DEFAULT '[]',
        risk_level TEXT NOT NULL DEFAULT 'low',
        version TEXT NOT NULL DEFAULT '1.0.0',
        status TEXT NOT NULL DEFAULT 'active',
        success_count INTEGER NOT NULL DEFAULT 0,
        failure_count INTEGER NOT NULL DEFAULT 0,
        last_successful_execution INTEGER,
        compatibility_metadata TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (app_id) REFERENCES applications(app_id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_skills_app ON skills(app_id);
      CREATE INDEX IF NOT EXISTS idx_skills_status ON skills(status);
      CREATE INDEX IF NOT EXISTS idx_skills_intent ON skills(intent_pattern);

      CREATE TABLE IF NOT EXISTS graph_edges (
        edge_id TEXT PRIMARY KEY,
        source_type TEXT NOT NULL,
        source_id TEXT NOT NULL,
        relation TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        weight REAL NOT NULL DEFAULT 1.0,
        metadata TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_edges_source ON graph_edges(source_type, source_id, relation);
      CREATE INDEX IF NOT EXISTS idx_edges_target ON graph_edges(target_type, target_id, relation);

      CREATE TABLE IF NOT EXISTS journal_entries (
        entry_id TEXT PRIMARY KEY,
        execution_id TEXT NOT NULL,
        intent TEXT,
        skill_id TEXT,
        skill_version TEXT,
        status TEXT NOT NULL,
        local_steps INTEGER NOT NULL DEFAULT 0,
        cloud_calls INTEGER NOT NULL DEFAULT 0,
        fallback_reason TEXT,
        cancelled INTEGER NOT NULL DEFAULT 0,
        duration_ms REAL NOT NULL DEFAULT 0,
        steps_summary TEXT NOT NULL DEFAULT '[]',
        errors TEXT NOT NULL DEFAULT '[]',
        recovery_events TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_journal_execution ON journal_entries(execution_id);
      CREATE INDEX IF NOT EXISTS idx_journal_created ON journal_entries(created_at);
    `);
  },
};
