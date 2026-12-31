import fs from "node:fs";
import path from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { fileURLToPath } from "node:url";
import { getSettings } from "../settings.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCALES_DIR = path.resolve(__dirname, "..", "..", "public", "locales");

export const DEFAULT_LOCALE = "zh-CN";
export const SUPPORTED_LOCALES = ["zh-CN", "zh-TW", "en-US"];

const storage = new AsyncLocalStorage();
const cache = new Map();

/** 将任意语言标签归一化为受支持的语言码；无法识别时返回 null */
export function normalizeLocale(tag) {
  if (!tag) return null;
  const value = String(tag).trim().toLowerCase().replace(/_/g, "-");
  if (!value) return null;
  if (value === "zh-tw" || value === "zh-hk" || value === "zh-mo" || value.includes("hant")) return "zh-TW";
  if (value.startsWith("zh")) return "zh-CN";
  if (value.startsWith("en")) return "en-US";
  return null;
}

/** 解析 Accept-Language 头，取权重最高且受支持的语言 */
export function detectLocale(headerValue) {
  if (!headerValue) return null;
  const parts = String(headerValue)
    .split(",")
    .map((item) => {
      const [tag, ...rest] = item.trim().split(";");
      const qPart = rest.find((p) => p.trim().startsWith("q="));
      const q = qPart ? Number(qPart.trim().slice(2)) : 1;
      return { tag, q: Number.isFinite(q) ? q : 1 };
    })
    .filter((item) => item.tag)
    .sort((a, b) => b.q - a.q);
  for (const part of parts) {
    const locale = normalizeLocale(part.tag);
    if (locale) return locale;
  }
  return null;
}

function loadCatalog(locale) {
  if (cache.has(locale)) return cache.get(locale);
  let catalog = {};
  try {
    const file = path.join(LOCALES_DIR, `${locale}.json`);
    if (fs.existsSync(file)) {
      const raw = JSON.parse(fs.readFileSync(file, "utf8"));
      if (raw && typeof raw === "object" && !Array.isArray(raw)) catalog = raw;
    }
  } catch {
    catalog = {};
  }
  cache.set(locale, catalog);
  return catalog;
}

/** 语言包热更新（开发期/更新语言文件后可调用） */
export function clearLocaleCache() {
  cache.clear();
}

function interpolate(text, params) {
  if (!params) return text;
  return String(text).replace(/\{(\w+)\}/g, (match, name) => {
    const value = params[name];
    return value === undefined || value === null ? match : String(value);
  });
}

function lookup(locale, key, params) {
  const catalog = loadCatalog(locale);
  const fallback = loadCatalog(DEFAULT_LOCALE);
  let value;
  if (params && typeof params.count === "number") {
    let category = "other";
    try {
      category = new Intl.PluralRules(locale).select(params.count);
    } catch {
      category = params.count === 1 ? "one" : "other";
    }
    value = catalog[`${key}.${category}`] ?? fallback[`${key}.${category}`] ?? catalog[`${key}.other`] ?? fallback[`${key}.other`];
  }
  if (value === undefined) value = catalog[key];
  if (value === undefined) value = fallback[key];
  if (value === undefined) return undefined;
  return interpolate(value, params);
}

/** 按指定语言翻译；找不到时回退 zh-CN，再回退 key 本身 */
export function translate(locale, key, params) {
  const target = normalizeLocale(locale) || DEFAULT_LOCALE;
  const hit = lookup(target, key, params);
  if (hit !== undefined) return hit;
  // 未提供 zh-CN 时允许以 key 作为中文原文兜底（迁移期渐进生效）
  return key;
}

/** 在请求上下文中读取当前语言；无上下文时回退默认语言 */
export function currentLocale() {
  return storage.getStore()?.locale || DEFAULT_LOCALE;
}

export function currentLanguageSetting() {
  try {
    return getSettings().appearance?.language || "auto";
  } catch {
    return "auto";
  }
}

/** 按当前请求上下文翻译 */
export function t(key, params) {
  return translate(currentLocale(), key, params);
}

/**
 * Express 中间件：根据 X-AAM-Lang / Accept-Language / 设置默认语言确定请求语言，
 * 并写入 AsyncLocalStorage，供任何服务端模块调用 t() 使用。
 */
export function localeMiddleware(req, res, next) {
  const explicit = req.headers["x-aam-lang"];
  let locale = normalizeLocale(explicit);
  if (!locale) {
    const setting = currentLanguageSetting();
    if (setting && setting !== "auto") locale = normalizeLocale(setting);
  }
  if (!locale) locale = detectLocale(req.headers["accept-language"]);
  if (!locale) locale = DEFAULT_LOCALE;
  req.locale = locale;
  res.setHeader("Content-Language", locale);
  storage.run({ locale }, () => next());
}

/** 解析请求语言（不依赖中间件写入的字段） */
export function resolveRequestLocale(req) {
  if (req?.locale) return req.locale;
  const explicit = normalizeLocale(req?.headers?.["x-aam-lang"]);
  if (explicit) return explicit;
  const setting = currentLanguageSetting();
  if (setting && setting !== "auto") return normalizeLocale(setting) || DEFAULT_LOCALE;
  return detectLocale(req?.headers?.["accept-language"]) || DEFAULT_LOCALE;
}

export function runWithLocale(locale, fn) {
  return storage.run({ locale: normalizeLocale(locale) || DEFAULT_LOCALE }, fn);
}
