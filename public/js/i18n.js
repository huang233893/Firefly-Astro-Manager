/**
 * 前端多语言运行时：
 * - 语言包位于 /locales/<locale>.json（扁平点号 key）
 * - t(key, params) 支持 {name} 插值与英文单复数（key.one / key.other）
 * - 首屏通过 localStorage 缓存语言包，模块初始化前即可翻译静态外壳，避免闪烁
 */
export const SUPPORTED_LOCALES = ["zh-CN", "zh-TW", "en-US"];
export const DEFAULT_LOCALE = "zh-CN";

/** 语言下拉选项；native 是语言自称，不随界面语言变化 */
export const LANGUAGE_OPTIONS = [
  { code: "auto", labelKey: "appearance.languageAuto" },
  { code: "zh-CN", native: "简体中文" },
  { code: "zh-TW", native: "繁體中文" },
  { code: "en-US", native: "English" },
];

const CACHE_PREFIX = "aam.locale.";

let current = DEFAULT_LOCALE;
let catalog = {};
let fallback = {};
let setting = "auto";

export function normalizeLocale(tag) {
  if (!tag) return null;
  const value = String(tag).trim().toLowerCase().replace(/_/g, "-");
  if (!value) return null;
  if (value === "zh-tw" || value === "zh-hk" || value === "zh-mo" || value.includes("hant")) return "zh-TW";
  if (value.startsWith("zh")) return "zh-CN";
  if (value.startsWith("en")) return "en-US";
  return null;
}

export function detectBrowserLocale() {
  const list = [];
  try {
    if (navigator.languages?.length) list.push(...navigator.languages);
  } catch {
    /* ignore */
  }
  if (navigator.language) list.push(navigator.language);
  for (const tag of list) {
    const hit = normalizeLocale(tag);
    if (hit) return hit;
  }
  return DEFAULT_LOCALE;
}

export function resolveLocale(nextSetting) {
  if (nextSetting && nextSetting !== "auto" && SUPPORTED_LOCALES.includes(nextSetting)) return nextSetting;
  return detectBrowserLocale();
}

function readCache(locale) {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + locale);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function writeCache(locale, data) {
  try {
    localStorage.setItem(CACHE_PREFIX + locale, JSON.stringify(data));
  } catch {
    /* 存储空间不足时忽略，仅影响首屏缓存 */
  }
}

async function fetchCatalog(locale) {
  const res = await fetch(`/locales/${locale}.json`, { cache: "no-store" });
  if (!res.ok) throw new Error(`locale ${locale}: HTTP ${res.status}`);
  const data = await res.json();
  if (!data || typeof data !== "object") throw new Error(`locale ${locale}: invalid`);
  writeCache(locale, data);
  return data;
}

/**
 * 初始化多语言。先同步加载缓存保证立即能用，再异步拉取最新语言包。
 * @param {string} nextSetting auto | zh-CN | zh-TW | en-US
 */
export async function initI18n(nextSetting = "auto") {
  setting = nextSetting || "auto";
  current = resolveLocale(setting);
  document.documentElement.lang = current;

  // 同步缓存：让首屏静态文案立刻可翻译
  catalog = readCache(current) || {};
  fallback = current === DEFAULT_LOCALE ? catalog : readCache(DEFAULT_LOCALE) || {};

  const needFetch = [current];
  if (current !== DEFAULT_LOCALE) needFetch.push(DEFAULT_LOCALE);
  try {
    const results = await Promise.all(needFetch.map((loc) => fetchCatalog(loc)));
    const index = needFetch.indexOf(current);
    catalog = results[index] || catalog;
    if (current !== DEFAULT_LOCALE) fallback = results[needFetch.indexOf(DEFAULT_LOCALE)] || fallback;
    else fallback = catalog;
  } catch {
    /* 网络失败时继续使用缓存/默认值 */
  }
  return current;
}

/** 切换语言设置（仅更新运行时与缓存；页面重绘由调用方负责） */
export function setLocaleSetting(nextSetting) {
  setting = nextSetting || "auto";
  current = resolveLocale(setting);
  document.documentElement.lang = current;
  catalog = readCache(current) || catalog;
  if (current === DEFAULT_LOCALE) fallback = catalog;
  else fallback = readCache(DEFAULT_LOCALE) || fallback;
  return current;
}

export function getLocale() {
  return current;
}

export function getLanguageSetting() {
  return setting;
}

function interpolate(text, params) {
  if (!params) return text;
  return String(text).replace(/\{(\w+)\}/g, (match, name) => {
    const value = params[name];
    return value === undefined || value === null ? match : String(value);
  });
}

function lookup(key, params) {
  if (params && typeof params.count === "number") {
    let category = "other";
    try {
      category = new Intl.PluralRules(current).select(params.count);
    } catch {
      category = params.count === 1 ? "one" : "other";
    }
    const pluralKey = `${key}.${category}`;
    let value = catalog[pluralKey];
    if (value === undefined) value = catalog[`${key}.other`];
    if (value === undefined) value = fallback[pluralKey];
    if (value === undefined) value = fallback[`${key}.other`];
    if (value !== undefined) return value;
  }
  let value = catalog[key];
  if (value === undefined) value = fallback[key];
  return value;
}

/** 翻译函数：缺失时回退默认语言，再回退 key 本身 */
export function t(key, params) {
  const value = lookup(key, params);
  if (value === undefined) return String(key);
  return interpolate(value, params);
}

/** 翻译静态 HTML 中的 data-i18n 绑定 */
export function applyStaticI18n(root = document) {
  root.querySelectorAll("[data-i18n]").forEach((node) => {
    const key = node.getAttribute("data-i18n");
    if (!key) return;
    node.textContent = t(key);
  });
  root.querySelectorAll("[data-i18n-title]").forEach((node) => {
    node.setAttribute("title", t(node.getAttribute("data-i18n-title")));
  });
  root.querySelectorAll("[data-i18n-placeholder]").forEach((node) => {
    node.setAttribute("placeholder", t(node.getAttribute("data-i18n-placeholder")));
  });
  root.querySelectorAll("[data-i18n-aria-label]").forEach((node) => {
    node.setAttribute("aria-label", t(node.getAttribute("data-i18n-aria-label")));
  });
}

/** 供静态外壳内联脚本复用的极简翻译（不依赖模块加载） */
export function translateStaticWithCatalog(locale, data) {
  if (!data) return;
  document.documentElement.lang = locale || DEFAULT_LOCALE;
  document.querySelectorAll("[data-i18n]").forEach((node) => {
    const value = data[node.getAttribute("data-i18n")];
    if (typeof value === "string") node.textContent = value;
  });
  document.querySelectorAll("[data-i18n-title]").forEach((node) => {
    const value = data[node.getAttribute("data-i18n-title")];
    if (typeof value === "string") node.setAttribute("title", value);
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((node) => {
    const value = data[node.getAttribute("data-i18n-placeholder")];
    if (typeof value === "string") node.setAttribute("placeholder", value);
  });
}
