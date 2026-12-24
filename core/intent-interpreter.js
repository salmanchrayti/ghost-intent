"use strict";

/**
 * IntentInterpreter — Converts either a structured intent object or raw natural-language
 * command (Arabic or English) into a validated structured intent representation.
 * Purely local — zero network calls.
 */
const { isPlainObject, validateStructuredIntent } = require("./schemas");

const APP_ALIASES = Object.freeze({
  paint: "paint",
  mspaint: "paint",
  "الرسام": "paint",
  "رسام": "paint",
  notepad: "notepad",
  "المفكرة": "notepad",
  "مفكرة": "notepad",
  calculator: "calculator",
  calc: "calculator",
  "الآلة الحاسبة": "calculator",
  "الحاسبة": "calculator",
  explorer: "explorer",
  files: "explorer",
  "مستكشف الملفات": "explorer",
  "الملفات": "explorer",
  browser: "browser",
  chrome: "chrome",
  edge: "edge",
  "المتصفح": "browser",
  "متصفح": "browser",
  vscode: "vscode",
  "vs code": "vscode",
  settings: "settings",
  "الإعدادات": "settings",
  word: "word",
  excel: "excel",
});

const COLOR_ALIASES = Object.freeze({
  blue: "blue",
  "أزرق": "blue",
  "الأزرق": "blue",
  "باللون الأزرق": "blue",
  red: "red",
  "أحمر": "red",
  "الأحمر": "red",
  "باللون الأحمر": "red",
  green: "green",
  "أخضر": "green",
  "الأخضر": "green",
  "باللون الأخضر": "green",
  black: "black",
  "أسود": "black",
  "الأسود": "black",
  yellow: "yellow",
  "أصفر": "yellow",
  "الأصفر": "yellow",
});

const SHAPE_ALIASES = Object.freeze({
  rectangle: "rectangle",
  rect: "rectangle",
  "مستطيل": "rectangle",
  "مستطيلاً": "rectangle",
  circle: "circle",
  "دائرة": "circle",
  line: "line",
  "خط": "line",
  "خطاً": "line",
  square: "square",
  "مربع": "square",
  "مربعاً": "square",
});

class IntentInterpreter {
  interpret(input, context = {}) {
    if (isPlainObject(input)) {
      const normalized = validateStructuredIntent(input);
      if (normalized.application && APP_ALIASES[normalized.application]) {
        normalized.application = APP_ALIASES[normalized.application];
      }
      return {
        ...normalized,
        ambiguous: false,
        source: "structured",
      };
    }

    if (typeof input !== "string" || !input.trim()) {
      return {
        intent: "unknown",
        application: null,
        entities: {},
        params: {},
        rawText: typeof input === "string" ? input : "",
        confidence: 0,
        language: "auto",
        ambiguous: true,
        source: "empty",
      };
    }

    const raw = input.trim();
    const lower = raw.toLowerCase();
    const hasArabic = /[\u0600-\u06FF]/.test(raw);
    const language = hasArabic ? "ar" : "en";

    const application = this._extractAlias(raw, lower, APP_ALIASES) || context.activeApplication || null;
    const shape = this._extractAlias(raw, lower, SHAPE_ALIASES);
    const color = this._extractAlias(raw, lower, COLOR_ALIASES);
    const urlMatch = /https?:\/\/[^\s"'<>]+/i.exec(raw);

    const entities = {};
    const params = {};
    if (shape) {
      entities.shape = shape;
      params.shape = shape;
    }
    if (color) {
      entities.color = color;
      params.color = color;
    }
    if (urlMatch) {
      entities.url = urlMatch[0];
      params.url = urlMatch[0];
    }

    let intent = "unknown";
    let confidence = 0.25;

    if (shape && (/draw|ارسم|رسم|create|أنشئ/.test(lower))) {
      intent = "create_shape";
      confidence = application ? 0.92 : 0.72;
    } else if (urlMatch && (/open|go to|navigate|افتح|انتقل|اذهب/.test(lower))) {
      intent = "navigate_url";
      confidence = 0.92;
    } else if (/^(?:type|write|اكتب)\s+(.+)$/i.exec(raw)) {
      const m = /^(?:type|write|اكتب)\s+(.+)$/i.exec(raw);
      intent = "type_text";
      params.text = m[1].trim();
      entities.text = params.text;
      confidence = 0.9;
    } else if (/^(?:open|launch|start|افتح|شغل|شغّل)\s+(.+)$/i.test(raw)) {
      intent = "open_application";
      confidence = application ? 0.92 : 0.55;
    } else if (/^(?:save|احفظ|حفظ)/.test(lower)) {
      intent = "save_document";
      confidence = 0.85;
    } else if (/^(?:close|أغلق|اغلق)/.test(lower)) {
      intent = "close_window";
      confidence = 0.85;
    }

    return {
      intent,
      application,
      entities,
      params,
      rawText: raw,
      confidence,
      language,
      ambiguous: intent === "unknown" || confidence < 0.5,
      source: "local_rules",
    };
  }

  _extractAlias(raw, lower, table) {
    // Check longer keys first to prefer specific matches (e.g. "vs code" over "code").
    const entries = Object.entries(table).sort((a, b) => b[0].length - a[0].length);
    for (const [alias, canonical] of entries) {
      if (lower.includes(alias.toLowerCase()) || raw.includes(alias)) {
        return canonical;
      }
    }
    return null;
  }
}

module.exports = { IntentInterpreter, APP_ALIASES, COLOR_ALIASES, SHAPE_ALIASES };
