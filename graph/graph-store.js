"use strict";

/**
 * GraphStore — Local persistent graph & cache database backed by Node's built-in node:sqlite.
 * Handles transactions, migrations, internal backup on schema upgrade, corruption detection,
 * and index rebuilding.
 */
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const initialMigration = require("./migrations/001_initial");

const DEFAULT_MIGRATIONS = [initialMigration];

class GraphStore {
  constructor(options = {}) {
    this.dbPath = options.dbPath || ":memory:";
    this.migrations = options.migrations || DEFAULT_MIGRATIONS;
    this.db = null;
    this.initialized = false;
  }

  initialize() {
    if (this.initialized) return this;
    const isMemory = this.dbPath === ":memory:";
    if (!isMemory) {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    }

    try {
      this.db = new DatabaseSync(this.dbPath);
      this._configure();
      this._checkIntegrity();
      this._runMigrations();
      this.initialized = true;
      return this;
    } catch (error) {
      this.close();
      if (!isMemory && this._isCorruptionError(error)) {
        const backupPath = `${this.dbPath}.corrupt.${Date.now()}`;
        try {
          fs.renameSync(this.dbPath, backupPath);
        } catch {
          // Best-effort quarantine.
        }
        this.db = new DatabaseSync(this.dbPath);
        this._configure();
        this._runMigrations();
        this.initialized = true;
        this.recoveredFromCorruption = true;
        this.quarantinedPath = backupPath;
        return this;
      }
      throw error;
    }
  }

  _configure() {
    this.db.exec("PRAGMA foreign_keys = ON;");
    if (this.dbPath !== ":memory:") {
      this.db.exec("PRAGMA journal_mode = WAL;");
      this.db.exec("PRAGMA synchronous = NORMAL;");
    }
  }

  _checkIntegrity() {
    if (this.dbPath === ":memory:") return;
    const row = this.db.prepare("PRAGMA quick_check;").get();
    if (row && Object.values(row)[0] !== "ok") {
      throw new Error(`SQLITE_CORRUPT: integrity check failed (${Object.values(row)[0]})`);
    }
  }

  _isCorruptionError(error) {
    const msg = String(error?.message || error);
    return /SQLITE_CORRUPT|malformed|not a database|integrity check failed/i.test(msg);
  }

  _ensureMigrationsTable() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at INTEGER NOT NULL
      );
    `);
  }

  _backupBeforeMigration(targetVersion) {
    if (this.dbPath === ":memory:" || !fs.existsSync(this.dbPath)) return null;
    const stat = fs.statSync(this.dbPath);
    if (stat.size === 0) return null;
    const backupDir = path.join(path.dirname(this.dbPath), "backups");
    fs.mkdirSync(backupDir, { recursive: true });
    const backupFile = path.join(
      backupDir,
      `${path.basename(this.dbPath)}.pre-v${targetVersion}.${Date.now()}.bak`,
    );
    fs.copyFileSync(this.dbPath, backupFile);
    return backupFile;
  }

  _runMigrations() {
    this._ensureMigrationsTable();
    const appliedRows = this.db.prepare("SELECT version FROM schema_migrations").all();
    const applied = new Set(appliedRows.map((r) => r.version));

    const pending = [...this.migrations]
      .sort((a, b) => a.version - b.version)
      .filter((m) => !applied.has(m.version));

    if (pending.length === 0) return;

    const backupFile = this._backupBeforeMigration(pending[pending.length - 1].version);
    this.lastMigrationBackup = backupFile;

    for (const migration of pending) {
      this.transaction(() => {
        migration.up(this.db);
        this.db
          .prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)")
          .run(migration.version, migration.name, Date.now());
      });
    }
  }

  transaction(fn) {
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const result = fn(this.db);
      this.db.exec("COMMIT;");
      return result;
    } catch (error) {
      try {
        this.db.exec("ROLLBACK;");
      } catch {
        // Already rolled back.
      }
      throw error;
    }
  }

  rebuildIndexes() {
    this.assertOpen();
    this.db.exec("REINDEX;");
    this.db.exec("ANALYZE;");
    return true;
  }

  getSchemaVersion() {
    this.assertOpen();
    const row = this.db.prepare("SELECT MAX(version) AS version FROM schema_migrations").get();
    return row?.version ?? 0;
  }

  assertOpen() {
    if (!this.db || !this.initialized) {
      throw new Error("GraphStore is not initialized");
    }
  }

  close() {
    if (this.db) {
      try {
        this.db.close();
      } catch {
        // Ignore close errors.
      }
      this.db = null;
    }
    this.initialized = false;
  }
}

module.exports = { GraphStore, DEFAULT_MIGRATIONS };
