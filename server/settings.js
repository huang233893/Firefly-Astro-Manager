import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { t } from "./lib/i18n.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const APP_ROOT = path.resolve(__dirname, "..");
/** 数据目录支持注入：开发模式在项目 data/，Electron 打包后指向 userData/data */
export let DATA_DIR = path.join(APP_ROOT, "data");
export let SETTINGS_FILE = path.join(DATA_DIR, "settings.json");
export let HISTORY_DIR = path.join(DATA_DIR, "history");
export let TRASH_DIR = path.join(DATA_DIR, "trash");
export let BACKUP_DIR = path.join(DATA_DIR, "backups");
export let THEMES_DIR = path.join(DATA_DIR, "themes");

export const SUPPORTED_LANGUAGES = ["auto", "zh-CN", "zh-TW", "en-US"];
export const THEME_MODES = ["manual", "system"];
export const THEME_ID_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;

const ASTRO_CONFIG_NAMES = [
  "astro.config.mjs",
  "astro.config.ts",
  "astro.config.js",
  "astro.config.mts",
];

const DEFAULT_SETTINGS = {
  blogRoot: "",
  port: 4322,
  managePort: 4322,
  previewPort: 4321,
  timezoneOffset: "+08:00",
  editorFontSize: 14,
  autoBackupOnEdit: true,
  historyLimit: 30,
  recentBlogs: [],
  // 面板外观：语言与主题（独立于被管理的博客）
  appearance: {
    language: "auto",
    mode: "manual",
    theme: "dark",
    systemDarkTheme: "dark",
    systemLightTheme: "light",
  },
  git: {
    remote: "origin",
    branch: "main",
    commitTemplate: "content: {summary}",
  },
  // Web 远程访问（默认关闭；开启前必须设置访问密码）
  web: {
    enabled: false,
    host: "0.0.0.0",
    port: 4322,
    passwordHash: "",
    passwordSalt: "",
    sessionDays: 7,
    sessionVersion: 1,
    requireAuthLocal: false,
    readOnly: false,
    // 无操作自动退出（分钟），0 表示关闭
    idleMinutes: 30,
  },
};

function merge(base, patch) {
  const out = { ...base };
  for (const [key, value] of Object.entries(patch || {})) {
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      base[key] &&
      typeof base[key] === "object"
    ) {
      out[key] = merge(base[key], value);
    } else if (value !== undefined) {
      out[key] = value;
    }
  }
  return out;
}

/** 注入数据目录（Electron 打包后由主进程调用，指向 userData/data） */
export function setDataDir(dir) {
  if (!dir) return;
  DATA_DIR = path.resolve(dir);
  SETTINGS_FILE = path.join(DATA_DIR, "settings.json");
  HISTORY_DIR = path.join(DATA_DIR, "history");
  TRASH_DIR = path.join(DATA_DIR, "trash");
  BACKUP_DIR = path.join(DATA_DIR, "backups");
  THEMES_DIR = path.join(DATA_DIR, "themes");
  ensureDataDirs();
}

export function ensureDataDirs() {
  for (const dir of [DATA_DIR, HISTORY_DIR, TRASH_DIR, BACKUP_DIR, THEMES_DIR]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function getSettings() {
  ensureDataDirs();
  if (!fs.existsSync(SETTINGS_FILE)) {
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(DEFAULT_SETTINGS, null, 2));
    return { ...DEFAULT_SETTINGS };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8"));
    const merged = merge(DEFAULT_SETTINGS, raw);
    // 旧版本把 blogRoot 硬编码成 D:\Astroblogtest，这里保留其值但做存在性检查
    if (merged.blogRoot && !isBlogRoot(merged.blogRoot)) merged.blogRoot = "";
    if (!Array.isArray(merged.recentBlogs)) merged.recentBlogs = [];
    if (!merged.web || typeof merged.web !== "object") merged.web = { ...DEFAULT_SETTINGS.web };
    if (!merged.appearance || typeof merged.appearance !== "object") {
      merged.appearance = { ...DEFAULT_SETTINGS.appearance };
    }
    return merged;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function isBlogRoot(dir) {
  if (!dir) return false;
  const abs = path.resolve(dir);
  const hasConfig = ASTRO_CONFIG_NAMES.some((name) => fs.existsSync(path.join(abs, name)));
  const hasContent =
    fs.existsSync(path.join(abs, "src", "content")) ||
    fs.existsSync(path.join(abs, "src", "content.config.ts")) ||
    fs.existsSync(path.join(abs, "src", "content.config.mjs"));
  return hasConfig && hasContent;
}

export function isFireflyBlog(dir) {
  return (
    fs.existsSync(path.join(dir, "src", "config", "siteConfig.ts")) ||
    fs.existsSync(path.join(dir, "src", "config", "siteConfig.js"))
  );
}

export async function saveSettings(patch) {
  const current = getSettings();
  const next = merge(current, patch);
  if (patch.blogRoot !== undefined) {
    const raw = String(patch.blogRoot || "").trim();
    if (raw === "") {
      next.blogRoot = "";
    } else {
      const resolved = path.resolve(raw);
      if (!isBlogRoot(resolved)) {
        const err = new Error(t("server.settings.invalidBlogRoot"));
        err.status = 400;
        throw err;
      }
      next.blogRoot = resolved;
    }
  }
  if (next.web && typeof next.web === "object") {
    if (next.web.enabled && !next.web.passwordHash) {
      const err = new Error(t("server.settings.remoteNeedsPassword"));
      err.status = 400;
      throw err;
    }
    const webPort = Number(next.web.port);
    if (!Number.isInteger(webPort) || webPort < 1024 || webPort > 65535) {
      const err = new Error(t("server.settings.invalidPort"));
      err.status = 400;
      throw err;
    }
    next.web.port = webPort;
  }
  // 外观设置校验：语言/主题 id 只接受合法值，避免写入损坏配置
  if (next.appearance && typeof next.appearance === "object") {
    const appearance = { ...DEFAULT_SETTINGS.appearance, ...next.appearance };
    if (!SUPPORTED_LANGUAGES.includes(appearance.language)) appearance.language = "auto";
    if (!THEME_MODES.includes(appearance.mode)) appearance.mode = "manual";
    for (const key of ["theme", "systemDarkTheme", "systemLightTheme"]) {
      if (!THEME_ID_RE.test(String(appearance[key] || ""))) {
        appearance[key] = DEFAULT_SETTINGS.appearance[key];
      }
    }
    next.appearance = appearance;
  }
  // 最近使用的博客（最多 5 个）
  const recent = [];
  const push = (dir) => {
    if (!dir) return;
    const abs = path.resolve(dir);
    if (!recent.includes(abs)) recent.push(abs);
  };
  push(next.blogRoot);
  push(current.blogRoot);
  for (const item of current.recentBlogs || []) push(item);
  next.recentBlogs = recent.filter((dir) => isBlogRoot(dir)).slice(0, 5);
  ensureDataDirs();
  await fsp.writeFile(SETTINGS_FILE, JSON.stringify(next, null, 2), "utf8");
  return next;
}

/** 对外返回的设置：去掉密码哈希等敏感字段 */
export function getPublicSettings() {
  const settings = getSettings();
  const web = { ...(settings.web || {}) };
  delete web.passwordHash;
  delete web.passwordSalt;
  web.hasPassword = Boolean(settings.web?.passwordHash);
  return { ...settings, web };
}

/** 解析服务监听参数：开启远程访问时监听 web.host:web.port，否则只监听本机回环 */
export function resolveListenOptions() {
  const settings = getSettings();
  const web = settings.web || {};
  if (web.enabled) {
    return {
      host: web.host || "0.0.0.0",
      port: Number(web.port) || 4322,
      remote: true,
    };
  }
  return {
    host: "127.0.0.1",
    port: Number(process.env.PORT || settings.port || 4322),
    remote: false,
  };
}

export function getBlogRoot() {
  const { blogRoot } = getSettings();
  return blogRoot ? path.resolve(blogRoot) : "";
}

export function blogPaths(root = getBlogRoot()) {
  return {
    root,
    content: path.join(root, "src", "content"),
    posts: path.join(root, "src", "content", "posts"),
    dynamic: path.join(root, "src", "content", "dynamic"),
    changelog: path.join(root, "src", "content", "changelog"),
    spec: path.join(root, "src", "content", "spec"),
    config: path.join(root, "src", "config"),
    public: path.join(root, "public"),
    assets: path.join(root, "src", "assets"),
    scripts: path.join(root, "scripts"),
    astroConfig: path.join(root, "astro.config.mjs"),
    contentConfig: path.join(root, "src", "content.config.ts"),
    packageJson: path.join(root, "package.json"),
  };
}

/* ---------------- 自动发现博客目录 ---------------- */

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".astro",
  ".vscode",
  ".idea",
  "dist",
  "build",
  "out",
  "release",
  ".next",
  ".nuxt",
  ".cache",
  ".pnpm-store",
  "public",
  "src",
  "assets",
  "images",
  "vendor",
  "tmp",
  "temp",
  "logs",
  "AppData",
  "Windows",
  "Program Files",
  "Program Files (x86)",
  "ProgramData",
  "$Recycle.Bin",
  "System Volume Information",
  "Recovery",
  "PerfLogs",
  "Users",
  "MSOCache",
  "Config.Msi",
  "nodejs",
  "Python*",
]);

function shouldSkipDir(name) {
  if (!name) return true;
  if (name.startsWith(".") || name.startsWith("$")) return true;
  return SKIP_DIRS.has(name);
}

function listSubDirs(dir) {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !shouldSkipDir(entry.name))
      .map((entry) => path.join(dir, entry.name));
  } catch {
    return [];
  }
}

async function scoreBlogDir(dir) {
  const hasConfig = ASTRO_CONFIG_NAMES.some((name) => fs.existsSync(path.join(dir, name)));
  if (!hasConfig) return null;
  const paths = blogPaths(dir);
  const hasContent =
    fs.existsSync(paths.content) ||
    fs.existsSync(path.join(dir, "src", "content.config.ts")) ||
    fs.existsSync(path.join(dir, "src", "content.config.mjs"));
  if (!hasContent) return null;

  let score = 10;
  const features = [];
  if (isFireflyBlog(dir)) {
    score += 30;
    features.push("Firefly");
  }
  if (fs.existsSync(paths.posts)) {
    score += 10;
    features.push("posts");
  }
  if (fs.existsSync(paths.config)) score += 5;
  if (fs.existsSync(path.join(dir, "node_modules"))) {
    score += 5;
    features.push(t("server.settings.featureDepsInstalled"));
  }
  if (fs.existsSync(path.join(dir, ".git"))) {
    score += 3;
    features.push("git");
  }

  let pkg = {};
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  } catch {
    pkg = {};
  }
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  if (String(deps.astro || "").length) features.push(`astro ${String(deps.astro).replace("^", "")}`);
  if (/firefly/i.test(`${pkg.name || ""} ${pkg.description || ""}`)) score += 10;
  if (deps["astro"] || deps["astro"] === undefined) {
    // 有 astro 依赖加一点分
    if (deps["astro"]) score += 2;
  }

  // 统计文章数量（最多数 500 个文件，避免大目录拖慢）
  let postCount = 0;
  if (fs.existsSync(paths.posts)) {
    const stack = [paths.posts];
    while (stack.length && postCount < 500) {
      const current = stack.pop();
      let entries = [];
      try {
        entries = fs.readdirSync(current, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (entry.isDirectory()) stack.push(path.join(current, entry.name));
        else if (/\.(md|mdx)$/i.test(entry.name)) postCount += 1;
      }
    }
    features.push(t("server.settings.featurePosts", { count: postCount }));
  }

  let mtime = null;
  try {
    mtime = fs.statSync(dir).mtime.toISOString();
  } catch {
    mtime = null;
  }

  return {
    path: dir,
    name: path.basename(dir),
    score,
    postCount,
    features,
    mtime,
  };
}

function scanRoots() {
  const roots = [];
  const home = os.homedir();
  const homeSubs = [
    "",
    "Desktop",
    "Documents",
    "Projects",
    "Code",
    "code",
    "workspace",
    "dev",
    "blog",
    "source",
    "repos",
  ];
  for (const sub of homeSubs) {
    const dir = sub ? path.join(home, sub) : home;
    if (fs.existsSync(dir)) roots.push(dir);
  }
  if (process.platform === "win32") {
    for (let code = 65; code <= 90; code += 1) {
      const drive = `${String.fromCharCode(code)}:\\`;
      try {
        if (fs.existsSync(drive)) roots.push(drive);
      } catch {
        /* 光驱等不可访问的盘符直接跳过 */
      }
    }
  } else {
    roots.push("/");
    roots.push(path.join(home, "projects"), path.join(home, "sites"));
  }
  return [...new Set(roots)];
}

/**
 * 自动寻找本机的 Astro 博客目录。
 * 扫描范围：各磁盘一级目录 + 用户目录（桌面/文档/项目等）下探最多 3 层，带时间预算。
 */
export async function discoverBlogs({ extraDirs = [], maxDepth = 3, budgetMs = 9000 } = {}) {
  const startedAt = Date.now();
  const visited = new Set();
  const candidates = [];
  const roots = [...extraDirs.filter(Boolean), ...scanRoots()];

  const queue = roots.map((dir) => ({ dir, depth: 0 }));
  while (queue.length > 0) {
    if (Date.now() - startedAt > budgetMs) break;
    const { dir, depth } = queue.shift();
    const key = path.resolve(dir).toLowerCase();
    if (visited.has(key)) continue;
    visited.add(key);

    const info = await scoreBlogDir(dir);
    if (info) {
      candidates.push(info);
      // 找到博客后不再深入它的子目录
      continue;
    }
    if (depth >= maxDepth) continue;
    for (const child of listSubDirs(dir)) {
      const childKey = path.resolve(child).toLowerCase();
      if (visited.has(childKey)) continue;
      queue.push({ dir: child, depth: depth + 1 });
    }
  }

  candidates.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return { items: candidates, scannedAt: new Date().toISOString(), elapsedMs: Date.now() - startedAt };
}
