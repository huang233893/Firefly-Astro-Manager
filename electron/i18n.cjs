// Electron 主进程多语言：读取 public/locales/*.json，按面板外观设置或系统语言提供 t()
const fs = require("node:fs");
const path = require("node:path");

const LOCALES_DIR = path.join(__dirname, "..", "public", "locales");
const DEFAULT_LOCALE = "zh-CN";
const SUPPORTED = ["zh-CN", "zh-TW", "en-US"];

let current = DEFAULT_LOCALE;
let catalog = {};
let fallback = {};
const cache = new Map();

function normalizeLocale(tag) {
  if (!tag) return null;
  const value = String(tag).trim().toLowerCase().replace(/_/g, "-");
  if (!value) return null;
  if (value === "zh-tw" || value === "zh-hk" || value === "zh-mo" || value.includes("hant")) return "zh-TW";
  if (value.startsWith("zh")) return "zh-CN";
  if (value.startsWith("en")) return "en-US";
  return null;
}

function loadCatalog(locale) {
  if (cache.has(locale)) return cache.get(locale);
  let data = {};
  try {
    const file = path.join(LOCALES_DIR, `${locale}.json`);
    if (fs.existsSync(file)) {
      const raw = JSON.parse(fs.readFileSync(file, "utf8"));
      if (raw && typeof raw === "object" && !Array.isArray(raw)) data = raw;
    }
  } catch {
    data = {};
  }
  cache.set(locale, data);
  return data;
}

function resolveLocale(setting, systemLocale) {
  if (setting && SUPPORTED.includes(setting)) return setting;
  return normalizeLocale(systemLocale) || DEFAULT_LOCALE;
}

function setLocaleSetting(setting, systemLocale) {
  current = resolveLocale(setting, systemLocale);
  catalog = loadCatalog(current);
  fallback = current === DEFAULT_LOCALE ? catalog : loadCatalog(DEFAULT_LOCALE);
  return current;
}

function interpolate(text, params) {
  if (!params) return text;
  return String(text).replace(/\{(\w+)\}/g, (match, name) => {
    const value = params[name];
    return value === undefined || value === null ? match : String(value);
  });
}

function t(key, params) {
  let value;
  if (params && typeof params.count === "number") {
    let category = "other";
    try {
      category = new Intl.PluralRules(current).select(params.count);
    } catch {
      category = params.count === 1 ? "one" : "other";
    }
    value = catalog[`${key}.${category}`] ?? fallback[`${key}.${category}`] ?? catalog[`${key}.other`] ?? fallback[`${key}.other`];
  }
  if (value === undefined) value = catalog[key];
  if (value === undefined) value = fallback[key];
  if (value === undefined) return String(key);
  return interpolate(value, params);
}

function getLocale() {
  return current;
}

module.exports = { t, setLocaleSetting, getLocale, normalizeLocale, SUPPORTED };
