import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { APP_ROOT, THEME_ID_RE, THEMES_DIR } from "../settings.js";
import { HttpError } from "./fsx.js";
import { t } from "./i18n.js";

export const BUILTIN_THEMES_DIR = path.join(APP_ROOT, "themes");
export const BUILTIN_THEME_IDS = ["dark", "light"];
const DEFAULT_PREVIEW = { bg: "#0a0c11", panel: "#11141b", accent: "#5aa9ff", text: "#e6e9f0" };

function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function safeReadJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function pickLocaleText(value) {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    return value["zh-CN"] || value["en-US"] || value["zh-TW"] || Object.values(value).find(Boolean) || "";
  }
  return "";
}

function normalizeI18nMap(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const out = {};
  for (const [key, text] of Object.entries(value)) {
    if (typeof text === "string" && text.trim()) out[key] = text.trim().slice(0, 200);
  }
  return Object.keys(out).length ? out : undefined;
}

/** 校验并归一化主题清单；目录名必须与 id 一致 */
function normalizeManifest(raw, folderName) {
  if (!raw || typeof raw !== "object") throw new Error(t("server.themes.manifestFormat"));
  const id = String(raw.id || "");
  if (!THEME_ID_RE.test(id)) throw new Error(t("server.themes.invalidId"));
  if (folderName && id !== folderName) {
    throw new Error(t("server.themes.folderMismatch", { id, folder: folderName }));
  }
  if (raw.colorScheme !== "dark" && raw.colorScheme !== "light") {
    throw new Error(t("server.themes.badColorScheme"));
  }
  const name = pickLocaleText(raw.name).trim().slice(0, 80) || id;
  const previewRaw = raw.preview && typeof raw.preview === "object" ? raw.preview : {};
  const preview = {};
  for (const key of ["bg", "panel", "accent", "text"]) {
    preview[key] = typeof previewRaw[key] === "string" && previewRaw[key].trim() ? previewRaw[key].trim() : DEFAULT_PREVIEW[key];
  }
  return {
    id,
    name,
    nameI18n: normalizeI18nMap(raw.nameI18n),
    author: String(raw.author || "Unknown").slice(0, 80),
    version: String(raw.version || "1.0.0").slice(0, 32),
    colorScheme: raw.colorScheme,
    description: pickLocaleText(raw.description).slice(0, 400),
    descriptionI18n: normalizeI18nMap(raw.descriptionI18n),
    preview,
  };
}

function readThemeDir(dir, source) {
  const folderName = path.basename(dir);
  const manifestFile = path.join(dir, "theme.json");
  const cssFile = path.join(dir, "theme.css");
  if (!fs.existsSync(manifestFile) || !fs.existsSync(cssFile)) {
    throw new Error(t("server.themes.missingFiles"));
  }
  const manifest = normalizeManifest(safeReadJson(manifestFile), folderName);
  let mtime = 0;
  for (const file of [manifestFile, cssFile]) {
    try {
      mtime = Math.max(mtime, fs.statSync(file).mtimeMs);
    } catch {
      /* ignore */
    }
  }
  return {
    ...manifest,
    source,
    cssUrl: `/theme-assets/${manifest.id}/theme.css`,
    mtime: Math.round(mtime),
  };
}

function listDirs(root) {
  try {
    return fs
      .readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

function sortThemes(list) {
  const order = { dark: 0, light: 1 };
  return list.sort((a, b) => {
    if (a.source !== b.source) return a.source === "builtin" ? -1 : 1;
    if (a.source === "builtin") {
      const diff = (order[a.id] ?? 99) - (order[b.id] ?? 99);
      if (diff) return diff;
    }
    return a.id.localeCompare(b.id);
  });
}

/** 列出所有合法主题（官方内置 + 用户自定义） */
export function listThemes() {
  const out = [];
  const seen = new Set();
  for (const id of BUILTIN_THEME_IDS) {
    const dir = path.join(BUILTIN_THEMES_DIR, id);
    if (!isDir(dir)) continue;
    try {
      const theme = readThemeDir(dir, "builtin");
      out.push(theme);
      seen.add(theme.id);
    } catch (error) {
      console.error(`[theme] 官方主题 ${id} 无效：${error.message}`);
    }
  }
  for (const name of listDirs(THEMES_DIR)) {
    if (seen.has(name)) continue;
    const dir = path.join(THEMES_DIR, name);
    try {
      out.push(readThemeDir(dir, "custom"));
    } catch {
      /* 用户目录下的损坏主题直接忽略，不影响面板启动 */
    }
  }
  return sortThemes(out);
}

/** 查找主题所在目录与清单；找不到返回 null */
export function findTheme(id) {
  if (!THEME_ID_RE.test(String(id || ""))) return null;
  const builtinDir = BUILTIN_THEMES_DIR && BUILTIN_THEME_IDS.includes(id) ? path.join(BUILTIN_THEMES_DIR, id) : null;
  if (builtinDir && isDir(builtinDir)) {
    try {
      const theme = readThemeDir(builtinDir, "builtin");
      return { dir: builtinDir, theme };
    } catch {
      return null;
    }
  }
  const customDir = path.join(THEMES_DIR, id);
  if (isDir(customDir)) {
    try {
      const theme = readThemeDir(customDir, "custom");
      return { dir: customDir, theme };
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * 解析主题静态资源（仅允许 theme.css 与 assets/ 下的文件，阻止目录穿越）。
 * 返回绝对路径；非法或不存在时返回 null。
 */
export function resolveThemeAsset(id, relPath) {
  const found = findTheme(id);
  if (!found) return null;
  const clean = String(relPath || "").replace(/\\/g, "/").replace(/^\/+/, "");
  const allowed = clean === "theme.css" || clean.startsWith("assets/");
  if (!allowed) return null;
  const abs = path.resolve(found.dir, clean);
  const root = path.resolve(found.dir) + path.sep;
  if (!abs.startsWith(root)) return null;
  try {
    if (!fs.statSync(abs).isFile()) return null;
  } catch {
    return null;
  }
  return abs;
}

/** 从官方主题（或任意已安装主题）复制一份自定义主题到 data/themes */
export async function duplicateTheme({ from = "dark", id, name } = {}) {
  const sourceId = String(from || "dark");
  if (!THEME_ID_RE.test(sourceId)) throw new HttpError(400, t("server.themes.invalidSource"), undefined);
  const nextId = String(id || "").trim().toLowerCase();
  if (!THEME_ID_RE.test(nextId)) {
    throw new HttpError(400, t("server.themes.invalidId"), undefined);
  }
  const found = findTheme(sourceId);
  if (!found) throw new HttpError(404, t("server.themes.sourceNotFound"), undefined);
  const builtinTaken = BUILTIN_THEME_IDS.includes(nextId);
  const dest = path.join(THEMES_DIR, nextId);
  if (builtinTaken || fs.existsSync(dest)) {
    throw new HttpError(409, t("server.themes.idExists"), undefined);
  }
  await fsp.mkdir(THEMES_DIR, { recursive: true });
  await fsp.cp(found.dir, dest, { recursive: true });
  const manifestFile = path.join(dest, "theme.json");
  const raw = safeReadJson(manifestFile) || {};
  const displayName = String(name || "").trim().slice(0, 80) || t("server.themes.defaultCopyName", { name: found.theme.name });
  const manifest = {
    ...raw,
    id: nextId,
    name: displayName,
    author: raw.author || "Unknown",
    version: "1.0.0",
  };
  delete manifest.nameI18n;
  delete manifest.descriptionI18n;
  await fsp.writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  const created = readThemeDir(dest, "custom");
  return { ...created, cssUrl: `/theme-assets/${created.id}/theme.css?v=${created.mtime}` };
}

/** 将本地主题文件夹复制到 data/themes */
export async function importThemeFolder(dir) {
  const source = String(dir || "").trim();
  if (!source) throw new HttpError(400, t("server.themes.importMissingDir"), undefined);
  const srcDir = path.resolve(source);
  if (!isDir(srcDir)) throw new HttpError(400, t("server.themes.importNotFolder"), undefined);
  let raw;
  try {
    raw = JSON.parse(await fsp.readFile(path.join(srcDir, "theme.json"), "utf8"));
  } catch {
    throw new HttpError(400, t("server.themes.importBadManifest"), undefined);
  }
  let manifest;
  try {
    manifest = normalizeManifest(raw, null);
  } catch (error) {
    throw new HttpError(400, error.message, undefined);
  }
  if (!fs.existsSync(path.join(srcDir, "theme.css"))) {
    throw new HttpError(400, t("server.themes.importMissingCss"), undefined);
  }
  if (BUILTIN_THEME_IDS.includes(manifest.id)) {
    throw new HttpError(409, t("server.themes.importConflictBuiltin"), undefined);
  }
  const dest = path.join(THEMES_DIR, manifest.id);
  if (fs.existsSync(dest)) throw new HttpError(409, t("server.themes.importConflictCustom"), undefined);
  await fsp.mkdir(THEMES_DIR, { recursive: true });
  await fsp.cp(srcDir, dest, { recursive: true });
  const manifestFile = path.join(dest, "theme.json");
  await fsp.writeFile(manifestFile, `${JSON.stringify({ ...raw, id: manifest.id }, null, 2)}\n`, "utf8");
  const created = readThemeDir(dest, "custom");
  return { ...created, cssUrl: `/theme-assets/${created.id}/theme.css?v=${created.mtime}` };
}

/** 在系统文件管理器中打开主题目录 */
export async function openThemeFolder(id) {
  const found = findTheme(id);
  if (!found) throw new HttpError(404, t("server.themes.deleteNotFound"), undefined);
  const { spawn } = await import("node:child_process");
  if (process.platform === "win32") spawn("explorer.exe", [found.dir], { detached: true }).unref();
  else if (process.platform === "darwin") spawn("open", [found.dir], { detached: true }).unref();
  else spawn("xdg-open", [found.dir], { detached: true }).unref();
  return { opened: found.dir };
}

/** 删除自定义主题（官方内置主题不可删） */
export async function deleteCustomTheme(id) {
  const themeId = String(id || "");
  if (!THEME_ID_RE.test(themeId)) throw new HttpError(400, t("server.themes.invalidId"), undefined);
  if (BUILTIN_THEME_IDS.includes(themeId)) {
    throw new HttpError(400, t("server.themes.deleteBuiltin"), undefined);
  }
  const dir = path.join(THEMES_DIR, themeId);
  if (!isDir(dir)) throw new HttpError(404, t("server.themes.deleteNotFound"), undefined);
  await fsp.rm(dir, { recursive: true, force: true });
  return { ok: true, id: themeId };
}
