"use strict";

/**
 * ExecutionJournal — Auditable local execution log backed by JournalRepository
 * (or in-memory list when no repository is attached). Automatically redacts secrets.
 */
const { randomUUID } = require("node:crypto");
const { sanitizeForLog } = require("../core/schemas");

class ExecutionJournal {
  constructor(journalRepo = null) {
    this.repo = journalRepo;
    this.memoryEntries = [];
  }

  record(entry) {
    const clean = sanitizeForLog({
      entryId: entry.entryId || `jrn_${randomUUID().slice(0, 12)}`,
      executionId: entry.executionId || `exec_${randomUUID().slice(0, 12)}`,
      intent: entry.intent || null,
      skillId: entry.skillId || null,
      skillVersion: entry.skillVersion || null,
      status: entry.status || "unknown",
      localSteps: entry.localSteps ?? 0,
      cloudCalls: entry.cloudCalls ?? 0,
      fallbackReason: entry.fallbackReason || null,
      cancelled: Boolean(entry.cancelled),
      durationMs: entry.durationMs ?? 0,
      stepsSummary: entry.stepsSummary || [],
      errors: entry.errors || [],
      recoveryEvents: entry.recoveryEvents || [],
      createdAt: Date.now(),
    });

    if (this.repo) {
      this.repo.append(clean);
    } else {
      this.memoryEntries.unshift(clean);
      if (this.memoryEntries.length > 500) {
        this.memoryEntries.pop();
      }
    }
    return clean;
  }

  list(options = {}) {
    if (this.repo) {
      return this.repo.list(options);
    }
    const limit = options.limit ?? 100;
    const items = options.executionId
      ? this.memoryEntries.filter((e) => e.executionId === options.executionId)
      : this.memoryEntries;
    return items.slice(0, limit);
  }

  clear() {
    if (this.repo) {
      return this.repo.clear();
    }
    const count = this.memoryEntries.length;
    this.memoryEntries = [];
    return count;
  }
}

module.exports = { ExecutionJournal };
