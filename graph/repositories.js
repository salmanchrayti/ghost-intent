"use strict";

/**
 * Repositories — Encapsulated data access layer over GraphStore.
 * No raw SQL should exist outside this module and migrations.
 */
const { randomUUID } = require("node:crypto");
const { sanitizeForLog } = require("../core/schemas");
const {
  validateApplication,
  validateUINode,
  validateEdge,
  assertNoCredentials,
} = require("./graph-validator");

const parseJSON = (str, fallback) => {
  if (typeof str !== "string") return fallback;
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
};

class ApplicationRepository {
  constructor(store) {
    this.store = store;
  }

  upsert(app) {
    this.store.assertOpen();
    validateApplication(app);
    const now = Date.now();
    this.store.db
      .prepare(
        `INSERT INTO applications (
          app_id, name, executable_identity, version, window_class,
          supported_adapters, last_known_compatibility, fingerprint, metadata,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(app_id) DO UPDATE SET
          name = excluded.name,
          executable_identity = excluded.executable_identity,
          version = excluded.version,
          window_class = excluded.window_class,
          supported_adapters = excluded.supported_adapters,
          last_known_compatibility = excluded.last_known_compatibility,
          fingerprint = excluded.fingerprint,
          metadata = excluded.metadata,
          updated_at = excluded.updated_at`,
      )
      .run(
        app.appId,
        app.name,
        app.executableIdentity ?? null,
        app.version ?? null,
        app.windowClass ?? null,
        JSON.stringify(app.supportedAdapters ?? []),
        app.lastKnownCompatibility ?? null,
        app.fingerprint ?? null,
        JSON.stringify(app.metadata ?? {}),
        now,
        now,
      );
    return this.getById(app.appId);
  }

  getById(appId) {
    this.store.assertOpen();
    const row = this.store.db.prepare("SELECT * FROM applications WHERE app_id = ?").get(appId);
    return row ? this._map(row) : null;
  }

  findByName(name) {
    this.store.assertOpen();
    const row = this.store.db
      .prepare("SELECT * FROM applications WHERE LOWER(name) = LOWER(?) LIMIT 1")
      .get(name);
    return row ? this._map(row) : null;
  }

  list() {
    this.store.assertOpen();
    return this.store.db.prepare("SELECT * FROM applications ORDER BY name").all().map((r) => this._map(r));
  }

  delete(appId) {
    this.store.assertOpen();
    const info = this.store.db.prepare("DELETE FROM applications WHERE app_id = ?").run(appId);
    return info.changes > 0;
  }

  _map(row) {
    return {
      appId: row.app_id,
      name: row.name,
      executableIdentity: row.executable_identity,
      version: row.version,
      windowClass: row.window_class,
      supportedAdapters: parseJSON(row.supported_adapters, []),
      lastKnownCompatibility: row.last_known_compatibility,
      fingerprint: row.fingerprint,
      metadata: parseJSON(row.metadata, {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}

class UINodeRepository {
  constructor(store) {
    this.store = store;
  }

  upsert(node) {
    this.store.assertOpen();
    validateUINode(node);
    const now = node.lastObservedAt ?? Date.now();
    this.store.db
      .prepare(
        `INSERT INTO ui_nodes (
          node_id, app_id, parent_node_id, role, name, accessible_description,
          control_type, supported_actions, enabled, visible, stable_identifier,
          confidence, last_observed_at, metadata
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(node_id) DO UPDATE SET
          parent_node_id = excluded.parent_node_id,
          role = excluded.role,
          name = excluded.name,
          accessible_description = excluded.accessible_description,
          control_type = excluded.control_type,
          supported_actions = excluded.supported_actions,
          enabled = excluded.enabled,
          visible = excluded.visible,
          stable_identifier = excluded.stable_identifier,
          confidence = excluded.confidence,
          last_observed_at = excluded.last_observed_at,
          metadata = excluded.metadata`,
      )
      .run(
        node.nodeId,
        node.appId,
        node.parentNodeId ?? null,
        node.role ?? null,
        node.name ?? null,
        node.accessibleDescription ?? null,
        node.controlType ?? null,
        JSON.stringify(node.supportedActions ?? []),
        node.enabled === false ? 0 : 1,
        node.visible === false ? 0 : 1,
        node.stableIdentifier ?? null,
        node.confidence ?? 1.0,
        now,
        JSON.stringify(node.metadata ?? {}),
      );
    return this.getById(node.nodeId);
  }

  getById(nodeId) {
    this.store.assertOpen();
    const row = this.store.db.prepare("SELECT * FROM ui_nodes WHERE node_id = ?").get(nodeId);
    return row ? this._map(row) : null;
  }

  findByApp(appId, filters = {}) {
    this.store.assertOpen();
    const clauses = ["app_id = ?"];
    const params = [appId];
    if (filters.role) {
      clauses.push("LOWER(role) = LOWER(?)");
      params.push(filters.role);
    }
    if (filters.name) {
      clauses.push("LOWER(name) = LOWER(?)");
      params.push(filters.name);
    }
    if (filters.stableIdentifier) {
      clauses.push("stable_identifier = ?");
      params.push(filters.stableIdentifier);
    }
    const sql = `SELECT * FROM ui_nodes WHERE ${clauses.join(" AND ")} ORDER BY confidence DESC`;
    return this.store.db.prepare(sql).all(...params).map((r) => this._map(r));
  }

  _map(row) {
    return {
      nodeId: row.node_id,
      appId: row.app_id,
      parentNodeId: row.parent_node_id,
      role: row.role,
      name: row.name,
      accessibleDescription: row.accessible_description,
      controlType: row.control_type,
      supportedActions: parseJSON(row.supported_actions, []),
      enabled: row.enabled === 1,
      visible: row.visible === 1,
      stableIdentifier: row.stable_identifier,
      confidence: row.confidence,
      lastObservedAt: row.last_observed_at,
      metadata: parseJSON(row.metadata, {}),
    };
  }
}

class StateRepository {
  constructor(store) {
    this.store = store;
  }

  save(state) {
    this.store.assertOpen();
    assertNoCredentials(state, "state");
    const stateId = state.stateId || `state_${randomUUID()}`;
    const now = state.timestamp ?? Date.now();
    this.store.db
      .prepare(
        `INSERT INTO states (
          state_id, app_id, window_identity, active_document_identity,
          relevant_node_states, preconditions, fingerprint, version, confidence, timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(state_id) DO UPDATE SET
          window_identity = excluded.window_identity,
          active_document_identity = excluded.active_document_identity,
          relevant_node_states = excluded.relevant_node_states,
          preconditions = excluded.preconditions,
          fingerprint = excluded.fingerprint,
          version = excluded.version,
          confidence = excluded.confidence,
          timestamp = excluded.timestamp`,
      )
      .run(
        stateId,
        state.appId,
        state.windowIdentity ?? null,
        state.activeDocumentIdentity ?? null,
        JSON.stringify(state.relevantNodeStates ?? {}),
        JSON.stringify(state.preconditions ?? []),
        state.fingerprint,
        state.version ?? "1.0.0",
        state.confidence ?? 1.0,
        now,
      );
    return this.getById(stateId);
  }

  getById(stateId) {
    this.store.assertOpen();
    const row = this.store.db.prepare("SELECT * FROM states WHERE state_id = ?").get(stateId);
    return row ? this._map(row) : null;
  }

  findByFingerprint(appId, fingerprint) {
    this.store.assertOpen();
    const row = this.store.db
      .prepare("SELECT * FROM states WHERE app_id = ? AND fingerprint = ? ORDER BY timestamp DESC LIMIT 1")
      .get(appId, fingerprint);
    return row ? this._map(row) : null;
  }

  _map(row) {
    return {
      stateId: row.state_id,
      appId: row.app_id,
      windowIdentity: row.window_identity,
      activeDocumentIdentity: row.active_document_identity,
      relevantNodeStates: parseJSON(row.relevant_node_states, {}),
      preconditions: parseJSON(row.preconditions, []),
      fingerprint: row.fingerprint,
      version: row.version,
      confidence: row.confidence,
      timestamp: row.timestamp,
    };
  }
}

class SkillRepository {
  constructor(store) {
    this.store = store;
  }

  upsert(skill) {
    this.store.assertOpen();
    assertNoCredentials(skill, "skill");
    const now = Date.now();
    this.store.db
      .prepare(
        `INSERT INTO skills (
          skill_id, name, description, app_id, intent_pattern, preconditions,
          dag_definition, postconditions, risk_level, version, status,
          success_count, failure_count, last_successful_execution,
          compatibility_metadata, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(skill_id) DO UPDATE SET
          name = excluded.name,
          description = excluded.description,
          app_id = excluded.app_id,
          intent_pattern = excluded.intent_pattern,
          preconditions = excluded.preconditions,
          dag_definition = excluded.dag_definition,
          postconditions = excluded.postconditions,
          risk_level = excluded.risk_level,
          version = excluded.version,
          status = excluded.status,
          compatibility_metadata = excluded.compatibility_metadata,
          updated_at = excluded.updated_at`,
      )
      .run(
        skill.skillId,
        skill.name,
        skill.description ?? null,
        skill.appId ?? null,
        skill.intentPattern,
        JSON.stringify(skill.preconditions ?? []),
        JSON.stringify(skill.dagDefinition),
        JSON.stringify(skill.postconditions ?? []),
        skill.riskLevel ?? "low",
        skill.version ?? "1.0.0",
        skill.status ?? "active",
        skill.successCount ?? 0,
        skill.failureCount ?? 0,
        skill.lastSuccessfulExecution ?? null,
        JSON.stringify(skill.compatibilityMetadata ?? {}),
        skill.createdAt ?? now,
        now,
      );
    return this.getById(skill.skillId);
  }

  getById(skillId) {
    this.store.assertOpen();
    const row = this.store.db.prepare("SELECT * FROM skills WHERE skill_id = ?").get(skillId);
    return row ? this._map(row) : null;
  }

  findCandidates({ appId = null, intentPattern = null, includeInactive = false } = {}) {
    this.store.assertOpen();
    const clauses = [];
    const params = [];
    if (!includeInactive) {
      clauses.push("status = 'active'");
    }
    if (appId) {
      clauses.push("(app_id = ? OR app_id IS NULL)");
      params.push(appId);
    }
    if (intentPattern) {
      clauses.push("LOWER(intent_pattern) = LOWER(?)");
      params.push(intentPattern);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    return this.store.db
      .prepare(`SELECT * FROM skills ${where} ORDER BY success_count DESC, updated_at DESC`)
      .all(...params)
      .map((r) => this._map(r));
  }

  listAll() {
    this.store.assertOpen();
    return this.store.db.prepare("SELECT * FROM skills ORDER BY updated_at DESC").all().map((r) => this._map(r));
  }

  recordOutcome(skillId, success) {
    this.store.assertOpen();
    const now = Date.now();
    if (success) {
      this.store.db
        .prepare(
          `UPDATE skills
           SET success_count = success_count + 1,
               last_successful_execution = ?,
               updated_at = ?
           WHERE skill_id = ?`,
        )
        .run(now, now, skillId);
    } else {
      this.store.db
        .prepare(
          `UPDATE skills
           SET failure_count = failure_count + 1,
               updated_at = ?
           WHERE skill_id = ?`,
        )
        .run(now, skillId);
    }
    return this.getById(skillId);
  }

  setStatus(skillId, status) {
    this.store.assertOpen();
    this.store.db
      .prepare("UPDATE skills SET status = ?, updated_at = ? WHERE skill_id = ?")
      .run(status, Date.now(), skillId);
    return this.getById(skillId);
  }

  delete(skillId) {
    this.store.assertOpen();
    const info = this.store.db.prepare("DELETE FROM skills WHERE skill_id = ?").run(skillId);
    return info.changes > 0;
  }

  _map(row) {
    return {
      skillId: row.skill_id,
      name: row.name,
      description: row.description,
      appId: row.app_id,
      intentPattern: row.intent_pattern,
      preconditions: parseJSON(row.preconditions, []),
      dagDefinition: parseJSON(row.dag_definition, null),
      postconditions: parseJSON(row.postconditions, []),
      riskLevel: row.risk_level,
      version: row.version,
      status: row.status,
      successCount: row.success_count,
      failureCount: row.failure_count,
      lastSuccessfulExecution: row.last_successful_execution,
      compatibilityMetadata: parseJSON(row.compatibility_metadata, {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}

class EdgeRepository {
  constructor(store) {
    this.store = store;
  }

  add(edge) {
    this.store.assertOpen();
    validateEdge(edge);
    const edgeId = edge.edgeId || `edge_${randomUUID()}`;
    this.store.db
      .prepare(
        `INSERT INTO graph_edges (
          edge_id, source_type, source_id, relation, target_type, target_id,
          weight, metadata, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        edgeId,
        edge.sourceType,
        edge.sourceId,
        edge.relation,
        edge.targetType,
        edge.targetId,
        edge.weight ?? 1.0,
        JSON.stringify(edge.metadata ?? {}),
        Date.now(),
      );
    return edgeId;
  }

  getOutgoing(sourceType, sourceId, relation = null) {
    this.store.assertOpen();
    if (relation) {
      return this.store.db
        .prepare(
          "SELECT * FROM graph_edges WHERE source_type = ? AND source_id = ? AND relation = ? ORDER BY weight DESC",
        )
        .all(sourceType, sourceId, relation)
        .map((r) => this._map(r));
    }
    return this.store.db
      .prepare("SELECT * FROM graph_edges WHERE source_type = ? AND source_id = ? ORDER BY weight DESC")
      .all(sourceType, sourceId)
      .map((r) => this._map(r));
  }

  _map(row) {
    return {
      edgeId: row.edge_id,
      sourceType: row.source_type,
      sourceId: row.source_id,
      relation: row.relation,
      targetType: row.target_type,
      targetId: row.target_id,
      weight: row.weight,
      metadata: parseJSON(row.metadata, {}),
      createdAt: row.created_at,
    };
  }
}

class JournalRepository {
  constructor(store) {
    this.store = store;
  }

  append(entry) {
    this.store.assertOpen();
    const clean = sanitizeForLog(entry);
    const entryId = clean.entryId || `jrn_${randomUUID()}`;
    this.store.db
      .prepare(
        `INSERT INTO journal_entries (
          entry_id, execution_id, intent, skill_id, skill_version, status,
          local_steps, cloud_calls, fallback_reason, cancelled, duration_ms,
          steps_summary, errors, recovery_events, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entryId,
        clean.executionId,
        clean.intent ? JSON.stringify(clean.intent) : null,
        clean.skillId ?? null,
        clean.skillVersion ?? null,
        clean.status,
        clean.localSteps ?? 0,
        clean.cloudCalls ?? 0,
        clean.fallbackReason ?? null,
        clean.cancelled ? 1 : 0,
        clean.durationMs ?? 0,
        JSON.stringify(clean.stepsSummary ?? []),
        JSON.stringify(clean.errors ?? []),
        JSON.stringify(clean.recoveryEvents ?? []),
        clean.createdAt ?? Date.now(),
      );
    return entryId;
  }

  list({ limit = 100, executionId = null } = {}) {
    this.store.assertOpen();
    if (executionId) {
      return this.store.db
        .prepare("SELECT * FROM journal_entries WHERE execution_id = ? ORDER BY created_at DESC LIMIT ?")
        .all(executionId, limit)
        .map((r) => this._map(r));
    }
    return this.store.db
      .prepare("SELECT * FROM journal_entries ORDER BY created_at DESC LIMIT ?")
      .all(limit)
      .map((r) => this._map(r));
  }

  clear() {
    this.store.assertOpen();
    const info = this.store.db.prepare("DELETE FROM journal_entries").run();
    return info.changes;
  }

  _map(row) {
    return {
      entryId: row.entry_id,
      executionId: row.execution_id,
      intent: parseJSON(row.intent, null),
      skillId: row.skill_id,
      skillVersion: row.skill_version,
      status: row.status,
      localSteps: row.local_steps,
      cloudCalls: row.cloud_calls,
      fallbackReason: row.fallback_reason,
      cancelled: row.cancelled === 1,
      durationMs: row.duration_ms,
      stepsSummary: parseJSON(row.steps_summary, []),
      errors: parseJSON(row.errors, []),
      recoveryEvents: parseJSON(row.recovery_events, []),
      createdAt: row.created_at,
    };
  }
}

function createRepositories(store) {
  return {
    applications: new ApplicationRepository(store),
    uiNodes: new UINodeRepository(store),
    states: new StateRepository(store),
    skills: new SkillRepository(store),
    edges: new EdgeRepository(store),
    journal: new JournalRepository(store),
  };
}

module.exports = {
  createRepositories,
  ApplicationRepository,
  UINodeRepository,
  StateRepository,
  SkillRepository,
  EdgeRepository,
  JournalRepository,
};
