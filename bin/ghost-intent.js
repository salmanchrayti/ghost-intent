#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { createStandaloneEngine } = require("../runtime/standalone");
const { validateDAG } = require("../core/schemas");
const { getDataDirectory } = require("../runtime/paths");

function print(value, output = process.stdout) {
  output.write(`${JSON.stringify(value, null, 2)}\n`);
}

function usage() {
  return [
    "Ghost Intent V — local intent execution engine",
    "",
    "Usage:",
    "  ghost-intent init",
    "  ghost-intent doctor",
    "  ghost-intent skills list",
    "  ghost-intent skills add <skill.json>",
    "  ghost-intent skills validate <skill.json>",
    "  ghost-intent windows list",
    "  ghost-intent windows inspect <application>",
    "  ghost-intent interpret <natural-language-intent>",
    "  ghost-intent metrics",
    "",
    "Environment:",
    "  GHOST_INTENT_HOME   Override the local data directory",
  ].join("\n");
}

async function runCli(argv = process.argv.slice(2), io = {}) {
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  const command = argv[0];
  if (!command || command === "--help" || command === "help") {
    stdout.write(`${usage()}\n`);
    return 0;
  }

  let engine;
  try {
    engine = createStandaloneEngine();
    if (command === "init") {
      print({ status: "initialized", database: engine.store.dbPath || getDataDirectory() }, stdout);
      return 0;
    }
    if (command === "doctor") {
      const adapters = engine.adapterRegistry.list();
      print({
        product: "Ghost Intent V",
        version: require("../package.json").version,
        node: process.version,
        platform: process.platform,
        architecture: process.arch,
        database: "available",
        databasePath: engine.store.dbPath,
        schemaVersion: engine.store.getSchemaVersion(),
        adapters,
        desktopAdaptersConfigured: adapters.some((item) => ["windows_uia", "win32"].includes(item.name) && item.configured),
        desktopAdaptersVerified: adapters.some((item) => ["windows_uia", "win32"].includes(item.name) && item.verified),
        inputInjectionEnabled: Boolean(engine.adapterRegistry.adapters.find((entry) => entry.adapter.name === "win32")?.adapter.driver?.allowInputInjection),
        networkProviderConfigured: Boolean(engine.options.localSlmProvider || engine.options.cloudProvider),
      }, stdout);
      return 0;
    }
    if (command === "skills" && argv[1] === "list") {
      print(engine.skills.list(), stdout);
      return 0;
    }
    if (command === "skills" && (argv[1] === "add" || argv[1] === "validate")) {
      const file = argv[2];
      if (!file) throw new Error(`A JSON skill file is required.\n${usage()}`);
      const absolute = path.resolve(file);
      const definition = JSON.parse(fs.readFileSync(absolute, "utf8"));
      validateDAG(definition.dagDefinition);
      if (argv[1] === "validate") {
        print({ valid: true, skillId: definition.skillId || null, name: definition.name }, stdout);
      } else {
        const saved = engine.skills.register(definition);
        print({ status: "registered", skillId: saved.skillId, version: saved.version }, stdout);
      }
      return 0;
    }
    if (command === "windows" && argv[1] === "list") {
      const adapter = engine.adapterRegistry.adapters.find((entry) => entry.adapter.name === "windows_uia")?.adapter;
      if (!adapter?.access?.inspectWindows) throw new Error("Windows UI Automation is not available on this host.");
      print(await adapter.access.inspectWindows(), stdout);
      return 0;
    }
    if (command === "windows" && argv[1] === "inspect") {
      const application = argv[2];
      if (!application) throw new Error("Provide an application name, for example: windows inspect paint");
      const adapter = engine.adapterRegistry.adapters.find((entry) => entry.adapter.name === "windows_uia")?.adapter;
      if (!adapter?.access?.inspectTree) throw new Error("Windows UI Automation is not available on this host.");
      print(await adapter.access.inspectTree({ application, limit: 300 }), stdout);
      return 0;
    }
    if (command === "interpret") {
      const text = argv.slice(1).join(" ");
      if (!text) throw new Error("Provide an intent to interpret.");
      print(engine.interpretIntent(text), stdout);
      return 0;
    }
    if (command === "metrics") {
      print(engine.getMetrics(), stdout);
      return 0;
    }
    stderr.write(`${usage()}\n`);
    return 2;
  } catch (error) {
    stderr.write(`${error.code || "ERROR"}: ${error.message}\n`);
    return 1;
  } finally {
    engine?.close();
  }
}

if (require.main === module) {
  runCli().then((code) => { process.exitCode = code; });
}

module.exports = { runCli, usage };
