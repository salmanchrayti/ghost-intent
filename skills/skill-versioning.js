"use strict";

/**
 * SkillVersioning — Semantic version parsing, comparison, and compatibility checks.
 */
function parseVersion(version) {
  if (typeof version !== "string") return { major: 0, minor: 0, patch: 0, valid: false };
  const match = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(version.trim());
  if (!match) return { major: 0, minor: 0, patch: 0, valid: false };
  return {
    major: Number(match[1]),
    minor: Number(match[2] ?? 0),
    patch: Number(match[3] ?? 0),
    valid: true,
  };
}

function compareVersions(a, b) {
  const va = parseVersion(a);
  const vb = parseVersion(b);
  if (va.major !== vb.major) return va.major - vb.major;
  if (va.minor !== vb.minor) return va.minor - vb.minor;
  return va.patch - vb.patch;
}

function bumpPatch(version) {
  const v = parseVersion(version);
  if (!v.valid) return "1.0.1";
  return `${v.major}.${v.minor}.${v.patch + 1}`;
}

function bumpMinor(version) {
  const v = parseVersion(version);
  if (!v.valid) return "1.1.0";
  return `${v.major}.${v.minor + 1}.0`;
}

function isCompatible(skill, appInfo = null) {
  const meta = skill?.compatibilityMetadata || {};
  if (!appInfo || !appInfo.version) {
    return { compatible: true, reason: "no_app_version_constraint" };
  }
  if (meta.minAppVersion && compareVersions(appInfo.version, meta.minAppVersion) < 0) {
    return {
      compatible: false,
      reason: `app_version_too_low: ${appInfo.version} < ${meta.minAppVersion}`,
    };
  }
  if (meta.maxAppVersion && compareVersions(appInfo.version, meta.maxAppVersion) > 0) {
    return {
      compatible: false,
      reason: `app_version_too_high: ${appInfo.version} > ${meta.maxAppVersion}`,
    };
  }
  if (meta.excludedAppVersions && meta.excludedAppVersions.includes(appInfo.version)) {
    return {
      compatible: false,
      reason: `app_version_excluded: ${appInfo.version}`,
    };
  }
  if (meta.platform && appInfo.platform && meta.platform !== appInfo.platform) {
    return {
      compatible: false,
      reason: `platform_mismatch: ${appInfo.platform} !== ${meta.platform}`,
    };
  }
  return { compatible: true, reason: "ok" };
}

module.exports = {
  parseVersion,
  compareVersions,
  bumpPatch,
  bumpMinor,
  isCompatible,
};
