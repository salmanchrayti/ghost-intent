"use strict";

/**
 * SkillRegistry — Manages registration, validation, versioning, invalidation,
 * and cached lookup of reusable local skills.
 */
const { randomUUID } = require("node:crypto");
const { validateDAG, highestRisk } = require("../core/schemas");
const { bumpPatch } = require("./skill-versioning");
const { SkillCache } = require("./skill-cache");

class SkillRegistry {
  constructor(skillRepo, options = {}) {
    this.repo = skillRepo;
    this.cache = options.cache || new SkillCache(options.cacheOptions);
    this.edgesRepo = options.edgesRepo || null;
    this.appRepo = options.appRepo || null;
  }

  register(definition) {
    if (!definition || typeof definition !== "object") {
      throw new Error("Skill definition must be an object");
    }
    if (!definition.name || !definition.intentPattern) {
      throw new Error("Skill requires name and intentPattern");
    }
    if (!definition.dagDefinition) {
      throw new Error("Skill requires dagDefinition");
    }
    // Validate DAG structure & forbid arbitrary code before persisting.
    const validatedDag = validateDAG(definition.dagDefinition);

    const skillId = definition.skillId || `skill_${randomUUID().slice(0, 12)}`;
    const existing = this.repo.getById(skillId);
    const version = definition.version || (existing ? bumpPatch(existing.version) : "1.0.0");
    const riskLevel = highestRisk([
      definition.riskLevel || "low",
      validatedDag.riskLevel || "low",
    ]);

    const appId = definition.appId ?? validatedDag.application ?? null;
    if (appId && this.appRepo && !this.appRepo.getById(appId)) {
      this.appRepo.upsert({
        appId,
        name: appId,
        supportedAdapters: [],
      });
    }

    const saved = this.repo.upsert({
      skillId,
      name: definition.name,
      description: definition.description ?? null,
      appId,
      intentPattern: definition.intentPattern.toLowerCase(),
      preconditions: definition.preconditions ?? validatedDag.preconditions ?? [],
      dagDefinition: validatedDag,
      postconditions: definition.postconditions ?? validatedDag.postconditions ?? [],
      riskLevel,
      version,
      status: definition.status ?? "active",
      successCount: definition.successCount ?? existing?.successCount ?? 0,
      failureCount: definition.failureCount ?? existing?.failureCount ?? 0,
      lastSuccessfulExecution:
        definition.lastSuccessfulExecution ?? existing?.lastSuccessfulExecution ?? null,
      compatibilityMetadata: definition.compatibilityMetadata ?? {},
    });

    if (this.edgesRepo && saved.appId) {
      try {
        this.edgesRepo.add({
          sourceType: "application",
          sourceId: saved.appId,
          relation: "supports_skill",
          targetType: "skill",
          targetId: saved.skillId,
        });
      } catch {
        // Non-fatal edge linkage.
      }
    }

    this.cache.invalidate(saved.appId, saved.intentPattern);
    return saved;
  }

  get(skillId) {
    return this.repo.getById(skillId);
  }

  list() {
    return this.repo.listAll();
  }

  findCandidates({ appId = null, intentPattern = null, includeInactive = false } = {}) {
    if (!includeInactive) {
      const cached = this.cache.get(appId, intentPattern);
      if (cached) return cached;
    }
    const candidates = this.repo.findCandidates({ appId, intentPattern, includeInactive });
    if (!includeInactive) {
      this.cache.set(appId, intentPattern, candidates);
    }
    return candidates;
  }

  recordExecution(skillId, success) {
    const updated = this.repo.recordOutcome(skillId, success);
    if (updated) {
      this.cache.invalidate(updated.appId, updated.intentPattern);
    }
    return updated;
  }

  invalidate(skillId, reason = "manual") {
    const skill = this.repo.getById(skillId);
    if (!skill) return null;
    const updated = this.repo.setStatus(skillId, "invalidated");
    this.cache.invalidate(skill.appId, skill.intentPattern);
    return { ...updated, invalidationReason: reason };
  }

  remove(skillId) {
    const skill = this.repo.getById(skillId);
    if (!skill) return false;
    const ok = this.repo.delete(skillId);
    if (ok) {
      this.cache.invalidate(skill.appId, skill.intentPattern);
    }
    return ok;
  }

  clearCache() {
    this.cache.invalidate();
  }
}

module.exports = { SkillRegistry };
