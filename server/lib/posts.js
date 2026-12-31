import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { pinyin } from "pinyin-pro";
import {
  HISTORY_DIR,
  TRASH_DIR,
  blogPaths,
  getBlogRoot,
  getSettings,
} from "../settings.js";
import {
  formatDateTime,
  fromDateTimeInput,
  parsePostText,
  stringifyPost,
} from "./frontmatter.js";
import {
  HttpError,
  ensureDir,
  exists,
  moveFile,
  relativePosix,
  resolveInside,
  timestamp,
  walk,
} from "./fsx.js";
import { t } from "./i18n.js";

const MARKDOWN_EXT = /\.(md|mdx|markdown)$/i;
const ILLEGAL_NAME = /[\\/:*?"<>|]/g;

export function countWords(text) {
  const withoutCode = String(text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/<[^>]+>/g, " ");
  const cjk = (withoutCode.match(/[\u3400-\u4dbf\u4e00-\u9fff]/g) || []).length;
  const latin = (withoutCode.match(/[A-Za-z0-9_'-]+/g) || []).length;
  return cjk + latin;
}

const DATE_STRING =
  /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/;

function normalizeForCompare(value) {
  if (value instanceof Date) return `#date:${value.getTime()}`;
  if (Array.isArray(value)) return value.map(normalizeForCompare);
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = normalizeForCompare(value[key]);
    }
    return out;
  }
  if (typeof value === "string") {
    const trimmed = value.replace(/\s+$/, "");
    // 日期字符串与 gray-matter 解析出的 Date 统一按时间戳比较
    if (DATE_STRING.test(trimmed)) {
      const time = new Date(trimmed).getTime();
      if (!Number.isNaN(time)) return `#date:${time}`;
    }
    return trimmed;
  }
  return value;
}

function jsonSafe(value) {
  if (value instanceof Date) return formatDateTime(value, getSettings().timezoneOffset);
  if (Array.isArray(value)) return value.map(jsonSafe);
  if (value && typeof value === "object") {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = jsonSafe(item);
    return out;
  }
  return value;
}

export function slugifyName(name) {
  return String(name)
    .replace(MARKDOWN_EXT, "")
    .split("/")
    .map((segment) =>
      segment
        .trim()
        .replace(/[\u4e00-\u9fff]+/g, (chunk) =>
          ` ${pinyin(chunk, { toneType: "none", type: "array" }).join(" ")} `,
        )
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, ""),
    )
    .filter(Boolean)
    .join("/");
}

function sanitizeRelative(relPath, { allowEmpty = false } = {}) {
  if (!relPath || typeof relPath !== "string") {
    throw new HttpError(400, t("server.posts.missingFilePath"));
  }
  const normalized = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (normalized.split("/").some((part) => part === ".." || part === ".")) {
    throw new HttpError(400, t("server.posts.illegalPath"));
  }
  if (!allowEmpty && normalized.trim() === "") throw new HttpError(400, t("server.posts.emptyPath"));
  return normalized;
}

export function postsDir() {
  return blogPaths().posts;
}

async function ensurePostsDir() {
  const dir = postsDir();
  if (!(await exists(dir))) {
    throw new HttpError(
      400,
      t("server.posts.postsDirNotFound"),
    );
  }
  return dir;
}

export async function listPosts(query = {}) {
  const root = getBlogRoot();
  const dir = await ensurePostsDir();
  const files = await walk(dir, { filter: (abs) => MARKDOWN_EXT.test(abs) });
  const keywords = String(query.q || "").trim().toLowerCase();
  const items = [];

  for (const abs of files) {
    const relPath = relativePosix(root, abs);
    const stat = await fsp.stat(abs);
    let data = {};
    let content = "";
    let broken = null;
    try {
      const raw = await fsp.readFile(abs, "utf8");
      const parsed = parsePostText(raw);
      data = parsed.data;
      content = parsed.content;
    } catch (error) {
      broken = error.message;
    }
    const title = String(data.title || path.basename(relPath, path.extname(relPath)));
    const published = data.published ? new Date(data.published).toISOString() : null;
    const tags = Array.isArray(data.tags) ? data.tags.map(String) : [];
    const item = {
      relPath,
      shortPath: relPath.replace(/^src\/content\/posts\//, ""),
      dir: path.posix.dirname(relPath.replace(/^src\/content\/posts\//, "")),
      fileName: path.basename(relPath),
      title,
      description: String(data.description || ""),
      published,
      updated: data.updated ? new Date(data.updated).toISOString() : null,
      tags,
      category: data.category ? String(data.category) : "",
      slug: data.slug ? String(data.slug) : "",
      draft: data.draft === true,
      pinned: data.pinned === true,
      encrypted: Boolean(data.password),
      image: String(data.image || ""),
      words: countWords(content),
      size: stat.size,
      mtime: stat.mtime.toISOString(),
      broken,
    };
    if (query.category && item.category !== query.category) continue;
    if (query.tag && !item.tags.includes(query.tag)) continue;
    if (query.draft === "true" && !item.draft) continue;
    if (query.draft === "false" && item.draft) continue;
    if (keywords) {
      const haystack = `${item.title} ${item.description} ${item.tags.join(" ")} ${item.category} ${item.relPath}`.toLowerCase();
      if (!haystack.includes(keywords)) continue;
    }
    items.push(item);
  }

  const sort = query.sort || "published-desc";
  items.sort((a, b) => {
    if (sort === "published-asc") return (a.published || "").localeCompare(b.published || "");
    if (sort === "title") return a.title.localeCompare(b.title, "zh-CN");
    if (sort === "updated") return (b.mtime || "").localeCompare(a.mtime || "");
    return (b.published || "").localeCompare(a.published || "");
  });
  return items;
}

export async function getPostStats() {
  const list = await listPosts({});
  const categories = new Map();
  const tags = new Map();
  let words = 0;
  let drafts = 0;
  let pinned = 0;
  let encrypted = 0;
  let missingCover = 0;
  let broken = 0;
  let latest = null;
  for (const post of list) {
    words += post.words;
    if (post.draft) drafts += 1;
    if (post.pinned) pinned += 1;
    if (post.encrypted) encrypted += 1;
    if (!post.image) missingCover += 1;
    if (post.broken) broken += 1;
    const category = post.category || t("server.posts.uncategorized");
    categories.set(category, (categories.get(category) || 0) + 1);
    for (const tag of post.tags) tags.set(tag, (tags.get(tag) || 0) + 1);
    if (post.published && (!latest || post.published > latest.published)) latest = post;
  }
  return {
    total: list.length,
    drafts,
    pinned,
    encrypted,
    missingCover,
    broken,
    words,
    categories: [...categories.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
    tags: [...tags.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
    latest,
  };
}

export async function readPost(relPathInput) {
  const root = getBlogRoot();
  const relPath = sanitizeRelative(relPathInput);
  const abs = resolveInside(root, relPath);
  if (!(await exists(abs))) throw new HttpError(404, t("server.posts.postNotFound", { path: relPath }));
  const raw = await fsp.readFile(abs, "utf8");
  const stat = await fsp.stat(abs);
  let parsed;
  try {
    parsed = parsePostText(raw);
  } catch (error) {
    throw new HttpError(422, t("server.posts.frontmatterParseFailed", { detail: error.message }));
  }
  const shortPath = relPath.replace(/^src\/content\/posts\//, "");
  const dir = path.posix.dirname(shortPath);
  return {
    relPath,
    shortPath,
    dir: dir === "." ? "" : dir,
    fileName: path.basename(relPath),
    data: jsonSafe(parsed.data),
    keyOrder: Object.keys(parsed.data),
    content: parsed.content,
    raw,
    stat: { size: stat.size, mtime: stat.mtime.toISOString() },
    urls: {
      path: `/posts/${shortPath.replace(MARKDOWN_EXT, "")}/`,
      slug: parsed.data.slug ? `/posts/${String(parsed.data.slug)}/` : null,
    },
  };
}

async function writeHistory(relPath, raw) {
  const { historyLimit } = getSettings();
  const hash = crypto.createHash("sha1").update(relPath).digest("hex").slice(0, 16);
  const dir = path.join(HISTORY_DIR, hash);
  await ensureDir(dir);
  await fsp.writeFile(path.join(dir, `${timestamp()}.md`), raw, "utf8");
  await fsp.writeFile(path.join(dir, "path.txt"), relPath, "utf8");
  const files = (await fsp.readdir(dir))
    .filter((name) => name.endsWith(".md"))
    .sort()
    .reverse();
  for (const stale of files.slice(historyLimit)) {
    await fsp.rm(path.join(dir, stale), { force: true });
  }
}

export async function listHistory(relPath) {
  const hash = crypto.createHash("sha1").update(relPath).digest("hex").slice(0, 16);
  const dir = path.join(HISTORY_DIR, hash);
  if (!(await exists(dir))) return [];
  const files = (await fsp.readdir(dir)).filter((name) => name.endsWith(".md")).sort().reverse();
  return files.map((name) => ({
    id: name.replace(/\.md$/, ""),
    createdAt: name.replace(/\.md$/, ""),
  }));
}

export async function readHistory(relPath, id) {
  const hash = crypto.createHash("sha1").update(relPath).digest("hex").slice(0, 16);
  const file = path.join(HISTORY_DIR, hash, `${sanitizeRelative(id)}.md`);
  if (!(await exists(file))) throw new HttpError(404, t("server.posts.historyNotFound"));
  return fsp.readFile(file, "utf8");
}

/** 整体恢复历史版本：直接用历史文件原文覆盖当前文章，不合并字段 */
export async function restoreHistory({ relPath: relPathInput, id }) {
  const root = getBlogRoot();
  const relPath = sanitizeRelative(relPathInput);
  const abs = resolveInside(root, relPath);
  if (!(await exists(abs))) throw new HttpError(404, t("server.posts.postNotFound", { path: relPath }));
  const rawHistory = await readHistory(relPath, String(id || ""));
  parsePostText(rawHistory);
  const rawOld = await fsp.readFile(abs, "utf8");
  if (getSettings().autoBackupOnEdit) await writeHistory(relPath, rawOld);
  await fsp.writeFile(abs, rawHistory, "utf8");
  return { relPath, restored: String(id) };
}

function buildData(input, existing = {}, timezoneOffset) {
  const merged = { ...existing };
  for (const [key, value] of Object.entries(input || {})) {
    if (value === undefined) continue;
    if (["published", "updated"].includes(key)) {
      if (value === "" || value === null) {
        if (key === "published") continue;
        delete merged[key];
        continue;
      }
      merged[key] = fromDateTimeInput(value, timezoneOffset);
      continue;
    }
    if (key === "tags") {
      merged.tags = Array.isArray(value)
        ? value.map((tag) => String(tag).trim()).filter(Boolean)
        : String(value)
            .split(/[,，]/)
            .map((tag) => tag.trim())
            .filter(Boolean);
      continue;
    }
    merged[key] = value;
  }
  if (merged.tags === undefined) merged.tags = [];
  return merged;
}

export async function updatePost({ relPath: relPathInput, data, content }) {
  const root = getBlogRoot();
  const settings = getSettings();
  const relPath = sanitizeRelative(relPathInput);
  const abs = resolveInside(root, relPath);
  if (!(await exists(abs))) throw new HttpError(404, t("server.posts.postNotFound", { path: relPath }));
  const rawOld = await fsp.readFile(abs, "utf8");
  const parsed = parsePostText(rawOld);
  const nextData = buildData(data, parsed.data, settings.timezoneOffset);
  const nextContent = content === undefined ? parsed.content : String(content);

  const text = stringifyPost(nextData, nextContent, {
    timezoneOffset: settings.timezoneOffset,
    existingKeys: Object.keys(parsed.data),
  });

  const verify = parsePostText(text).data;
  const same =
    JSON.stringify(normalizeForCompare(verify)) === JSON.stringify(normalizeForCompare(nextData));
  if (!same) {
    throw new HttpError(
      500,
      t("server.posts.yamlSelfCheckFailed"),
      { expected: normalizeForCompare(nextData), actual: normalizeForCompare(verify) },
    );
  }

  if (settings.autoBackupOnEdit) await writeHistory(relPath, rawOld);
  await fsp.writeFile(abs, text, "utf8");
  return { relPath, bytes: Buffer.byteLength(text, "utf8") };
}

export async function createPost(payload) {
  const root = getBlogRoot();
  const settings = getSettings();
  const postsRoot = await ensurePostsDir();
  const title = String(payload.title || "").trim();
  if (!title) throw new HttpError(400, t("server.posts.titleRequired"));

  const rawDir = sanitizeRelative(payload.dir || "", { allowEmpty: true });
  const baseName = `${String(payload.fileName || title)
    .replace(MARKDOWN_EXT, "")
    .replace(ILLEGAL_NAME, "-")
    .trim() || "untitled"}.md`;
  const dirRel = `${rawDir ? rawDir.replace(/\/+$/, "") + "/" : ""}`;
  const shortPath = `${dirRel}${baseName}`;
  const abs = resolveInside(postsRoot, shortPath);
  if (await exists(abs)) {
    throw new HttpError(400, t("server.posts.fileExists", { name: baseName }));
  }

  const published =
    fromDateTimeInput(payload.published, settings.timezoneOffset) ||
    formatDateTime(new Date(), settings.timezoneOffset);
  const data = buildData(
    {
      title,
      published,
      description: payload.description || "",
      image: payload.image || "",
      tags: payload.tags || [],
      category: payload.category || "",
      slug: payload.slug || slugifyName(shortPath),
      draft: payload.draft === true,
      ...(payload.lang ? { lang: payload.lang } : {}),
      ...(payload.pinned ? { pinned: true } : {}),
      ...(payload.author ? { author: payload.author } : {}),
    },
    {},
    settings.timezoneOffset,
  );

  const text = stringifyPost(data, payload.content || "", {
    timezoneOffset: settings.timezoneOffset,
  });
  await ensureDir(path.dirname(abs));
  await fsp.writeFile(abs, text, "utf8");
  return {
    relPath: relativePosix(root, abs),
    shortPath,
    slug: data.slug,
    bytes: Buffer.byteLength(text, "utf8"),
  };
}

export async function deletePost({ relPath: relPathInput, mode = "trash" }) {
  const root = getBlogRoot();
  const relPath = sanitizeRelative(relPathInput);
  const abs = resolveInside(root, relPath);
  if (!(await exists(abs))) throw new HttpError(404, t("server.posts.postNotFound", { path: relPath }));
  const shortPath = relPath.replace(/^src\/content\/posts\//, "");
  if (mode === "permanent") {
    await fsp.rm(abs, { force: true });
    return { relPath, mode };
  }
  const targetDir = path.join(TRASH_DIR, timestamp());
  const target = path.join(targetDir, shortPath);
  try {
    await moveFile(abs, target);
  } catch (error) {
    // 移动失败时清掉刚创建的空目录，避免回收站残留空壳
    await fsp.rm(targetDir, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
  const manifestFile = path.join(TRASH_DIR, "index.json");
  let manifest = [];
  if (await exists(manifestFile)) {
    try {
      manifest = JSON.parse(await fsp.readFile(manifestFile, "utf8"));
    } catch {
      manifest = [];
    }
  }
  manifest.unshift({ relPath, shortPath, trashedAt: new Date().toISOString(), target });
  await fsp.writeFile(manifestFile, JSON.stringify(manifest.slice(0, 200), null, 2), "utf8");
  return { relPath, mode, trashedTo: target };
}

export async function renamePost({ relPath: relPathInput, newPath, keepSlug = false }) {
  const root = getBlogRoot();
  const postsRoot = await ensurePostsDir();
  const relPath = sanitizeRelative(relPathInput);
  const abs = resolveInside(root, relPath);
  if (!(await exists(abs))) throw new HttpError(404, t("server.posts.postNotFound", { path: relPath }));
  let nextRel = sanitizeRelative(newPath).replace(/\/+$/, "");
  if (!MARKDOWN_EXT.test(nextRel)) nextRel += path.extname(relPath) || ".md";
  const nextAbs = resolveInside(postsRoot, nextRel.replace(/^src\/content\/posts\//, ""));
  if (nextAbs === abs) return { relPath, newRelPath: relPath };
  if (await exists(nextAbs)) throw new HttpError(400, t("server.posts.targetExists"));

  const raw = await fsp.readFile(abs, "utf8");
  const parsed = parsePostText(raw);
  await moveFile(abs, nextAbs);

  let result = { relPath, newRelPath: relativePosix(root, nextAbs) };
  if (!keepSlug) {
    const nextShort = nextAbs.replace(postsRoot + path.sep, "").replace(/\\/g, "/");
    const data = { ...jsonSafe(parsed.data) };
    data.slug = slugifyName(nextShort);
    const text = stringifyPost(data, parsed.content, {
      timezoneOffset: getSettings().timezoneOffset,
      existingKeys: Object.keys(parsed.data),
    });
    await fsp.writeFile(nextAbs, text, "utf8");
    result.slug = data.slug;
  }
  return result;
}

export async function duplicatePost({ relPath: relPathInput, newPath }) {
  const root = getBlogRoot();
  const postsRoot = await ensurePostsDir();
  const relPath = sanitizeRelative(relPathInput);
  const abs = resolveInside(root, relPath);
  if (!(await exists(abs))) throw new HttpError(404, t("server.posts.postNotFound", { path: relPath }));
  const ext = path.extname(relPath) || ".md";
  const short = relPath.replace(/^src\/content\/posts\//, "");
  const suggested = newPath
    ? sanitizeRelative(newPath)
    : short.replace(new RegExp(`${ext}$`), `-copy${ext}`);
  const nextAbs = resolveInside(postsRoot, suggested.replace(/^src\/content\/posts\//, ""));
  if (await exists(nextAbs)) throw new HttpError(400, t("server.posts.targetExists"));
  const parsed = parsePostText(await fsp.readFile(abs, "utf8"));
  const data = { ...jsonSafe(parsed.data) };
  data.title = `${data.title || "未命名"}（副本）`;
  data.draft = true;
  data.published = formatDateTime(new Date(), getSettings().timezoneOffset);
  data.slug = slugifyName(suggested);
  const text = stringifyPost(data, parsed.content, {
    timezoneOffset: getSettings().timezoneOffset,
    existingKeys: Object.keys(parsed.data),
  });
  await ensureDir(path.dirname(nextAbs));
  await fsp.writeFile(nextAbs, text, "utf8");
  return { relPath: relativePosix(root, nextAbs) };
}

async function countFiles(dir) {
  let total = 0;
  const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (entry.isDirectory()) total += await countFiles(path.join(dir, entry.name));
    else total += 1;
  }
  return total;
}

/** 清理回收站里没有任何文件的空目录（移动失败、手动删除记录后会留下空壳） */
export async function cleanupTrashDirs() {
  const entries = await fsp.readdir(TRASH_DIR, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const abs = path.join(TRASH_DIR, entry.name);
    if ((await countFiles(abs)) > 0) continue;
    await fsp.rm(abs, { recursive: true, force: true }).catch(() => {});
  }
}

function trashManifestFile() {
  return path.join(TRASH_DIR, "index.json");
}

async function readTrashManifest() {
  const file = trashManifestFile();
  if (!(await exists(file))) return [];
  try {
    const list = JSON.parse(await fsp.readFile(file, "utf8"));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function writeTrashManifest(list) {
  await fsp.writeFile(trashManifestFile(), JSON.stringify(list, null, 2), "utf8");
}

/** 校验回收站内的绝对路径，阻止目录穿越 */
function resolveTrashPath(target) {
  const raw = String(target || "").trim();
  if (!raw) throw new HttpError(400, t("server.posts.trashEntryPathRequired"));
  const abs = path.resolve(raw);
  const root = path.resolve(TRASH_DIR);
  if (abs === root || !abs.startsWith(root + path.sep)) {
    throw new HttpError(400, t("server.posts.illegalTrashPath"));
  }
  return abs;
}

export async function listTrash() {
  await cleanupTrashDirs();
  return await readTrashManifest();
}

/** 永久删除回收站中的单个条目 */
export async function deleteTrashItem({ target }) {
  const abs = resolveTrashPath(target);
  const manifest = await readTrashManifest();
  const next = manifest.filter((item) => path.resolve(String(item.target || "")) !== abs);
  const hadFile = await exists(abs);
  if (!hadFile && next.length === manifest.length) {
    throw new HttpError(404, t("server.posts.trashEntryNotFound"));
  }
  await fsp.rm(abs, { force: true });
  await cleanupTrashDirs();
  await writeTrashManifest(next);
  return { target: abs, removed: manifest.length - next.length };
}

/** 清空回收站：只清 data/trash，不影响博客目录 */
export async function clearTrash() {
  const manifest = await readTrashManifest();
  const entries = await fsp.readdir(TRASH_DIR, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (entry.name === "index.json") continue;
    await fsp.rm(path.join(TRASH_DIR, entry.name), { recursive: true, force: true }).catch(() => {});
  }
  await writeTrashManifest([]);
  return { removed: manifest.length };
}

export async function restoreTrash({ target, relPath: relPathInput }) {
  const root = getBlogRoot();
  const absTarget = resolveTrashPath(target);
  if (!(await exists(absTarget))) throw new HttpError(404, t("server.posts.trashFileMissing"));
  const relPath = sanitizeRelative(relPathInput);
  const absInside = resolveInside(root, relPath);
  await ensureDir(path.dirname(absInside));
  if (await exists(absInside)) throw new HttpError(400, t("server.posts.blogFileExists"));
  await fsp.copyFile(absTarget, absInside);
  await fsp.rm(absTarget, { force: true });
  const manifest = await readTrashManifest();
  const next = manifest.filter((item) => path.resolve(String(item.target || "")) !== absTarget);
  if (next.length !== manifest.length) await writeTrashManifest(next);
  return { relPath };
}

export { sanitizeRelative, jsonSafe };
