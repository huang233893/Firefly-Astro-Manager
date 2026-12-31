import fsp from "node:fs/promises";
import path from "node:path";
import { blogPaths, getBlogRoot, getSettings } from "../settings.js";
import { fromDateTimeInput, parsePostText, stringifyPost } from "./frontmatter.js";
import {
  HttpError,
  ensureDir,
  exists,
  relativePosix,
  resolveInside,
  timestamp,
  walk,
} from "./fsx.js";
import { countWords, jsonSafe, sanitizeRelative } from "./posts.js";

const COLLECTIONS = {
  dynamic: {
    label: "说说（动态）",
    dirKey: "dynamic",
    ext: ".md",
    order: ["published", "pinned", "location"],
    required: ["published"],
    titleOf: (item) => {
      const text = String(item.content || "").replace(/\s+/g, " ").trim();
      return text.slice(0, 40) || "（空说说）";
    },
  },
  changelog: {
    label: "更新日志",
    dirKey: "changelog",
    ext: ".md",
    order: ["version", "date", "type", "description", "time"],
    required: ["version", "date", "type", "description"],
    titleOf: (item) =>
      `${item.data.version || "?"} · ${item.data.description || "未填写描述"}`,
  },
  spec: {
    label: "固定页面",
    dirKey: "spec",
    ext: ".md",
    order: [],
    required: [],
    titleOf: (item) => path.posix.basename(item.shortPath),
  },
};

export function collectionNames() {
  return Object.entries(COLLECTIONS).map(([key, value]) => ({ key, label: value.label }));
}

function getCollection(name) {
  const config = COLLECTIONS[name];
  if (!config) throw new HttpError(400, `未知内容集合：${name}`);
  return config;
}

function collectionDir(name) {
  const paths = blogPaths();
  return paths[getCollection(name).dirKey];
}

export async function listCollection(name) {
  const config = getCollection(name);
  const root = getBlogRoot();
  const dir = collectionDir(name);
  if (!(await exists(dir))) return [];
  const files = await walk(dir, { filter: (abs) => /\.(md|mdx|markdown)$/i.test(abs) });
  const items = [];
  for (const abs of files) {
    const relPath = relativePosix(root, abs);
    const raw = await fsp.readFile(abs, "utf8");
    let data = {};
    let content = "";
    let broken = null;
    try {
      const parsed = parsePostText(raw);
      data = parsed.data;
      content = parsed.content;
    } catch (error) {
      broken = error.message;
    }
    const stat = await fsp.stat(abs);
    const item = {
      relPath,
      shortPath: relPath.replace(new RegExp(`^src/content/${config.dirKey}/`), ""),
      data: jsonSafe(data),
      content,
      preview: String(content || "").replace(/[#>*`]/g, "").replace(/\s+/g, " ").trim().slice(0, 80),
      title: config.titleOf({ data: jsonSafe(data), content, shortPath: relPath }),
      words: countWords(content),
      size: stat.size,
      mtime: stat.mtime.toISOString(),
      broken,
    };
    items.push(item);
  }
  items.sort((a, b) => {
    const dateA = a.data.published || a.data.date || a.mtime;
    const dateB = b.data.published || b.data.date || b.mtime;
    return String(dateB).localeCompare(String(dateA));
  });
  return items;
}

export async function readCollectionItem(name, relPathInput) {
  const config = getCollection(name);
  const root = getBlogRoot();
  const relPath = sanitizeRelative(relPathInput);
  const abs = resolveInside(root, relPath);
  if (!(await exists(abs))) throw new HttpError(404, "内容不存在");
  const raw = await fsp.readFile(abs, "utf8");
  const parsed = parsePostText(raw);
  return {
    relPath,
    shortPath: relPath.replace(new RegExp(`^src/content/${config.dirKey}/`), ""),
    data: jsonSafe(parsed.data),
    keyOrder: Object.keys(parsed.data),
    content: parsed.content,
    order: config.order,
    required: config.required,
  };
}

function normalizeData(name, input, existing = {}) {
  const config = getCollection(name);
  const offset = getSettings().timezoneOffset;
  const merged = { ...existing };
  for (const [key, value] of Object.entries(input || {})) {
    if (value === undefined) continue;
    if (["published", "date"].includes(key)) {
      if (!value) {
        delete merged[key];
        continue;
      }
      merged[key] = fromDateTimeInput(value, offset);
      continue;
    }
    merged[key] = value;
  }
  for (const field of config.required) {
    if (merged[field] === undefined || merged[field] === "") {
      throw new HttpError(400, `字段 ${field} 为必填项`);
    }
  }
  if (name === "changelog" && merged.type && !["feature", "improvement", "fix", "removal"].includes(merged.type)) {
    throw new HttpError(400, "更新日志类型只能是 feature / improvement / fix / removal");
  }
  return merged;
}

function defaultFileName(name, data) {
  const config = getCollection(name);
  if (name === "dynamic") {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const day = data.published ? String(data.published).slice(0, 10) : `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const clock = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    return `${day}-${clock}${config.ext}`;
  }
  if (name === "changelog") {
    return `v${String(data.version || "0").replace(/^v/i, "")}${config.ext}`;
  }
  return `page-${timestamp()}${config.ext}`;
}

export async function createCollectionItem(name, payload) {
  const config = getCollection(name);
  const root = getBlogRoot();
  const dir = collectionDir(name);
  await ensureDir(dir);
  const data = normalizeData(name, payload.data || {});
  const fileName = String(payload.fileName || defaultFileName(name, data)).replace(/[\\/:*?"<>|]/g, "-");
  // 允许固定页直接使用 .mdx / .markdown 扩展名
  const finalName = /\.(md|mdx|markdown)$/i.test(fileName) ? fileName : `${fileName}${config.ext}`;
  const abs = resolveInside(dir, finalName);
  if (await exists(abs)) throw new HttpError(400, `文件已存在：${finalName}`);
  const text = stringifyPost(data, payload.content || "", {
    timezoneOffset: getSettings().timezoneOffset,
  });
  await fsp.writeFile(abs, text, "utf8");
  return { relPath: relativePosix(root, abs) };
}

export async function updateCollectionItem(name, payload) {
  const config = getCollection(name);
  const root = getBlogRoot();
  const relPath = sanitizeRelative(payload.relPath);
  const abs = resolveInside(root, relPath);
  if (!(await exists(abs))) throw new HttpError(404, "内容不存在");
  const parsed = parsePostText(await fsp.readFile(abs, "utf8"));
  const data = normalizeData(name, payload.data || {}, parsed.data);
  const text = stringifyPost(data, payload.content === undefined ? parsed.content : payload.content, {
    timezoneOffset: getSettings().timezoneOffset,
    existingKeys: Object.keys(parsed.data),
  });
  parsePostText(text);
  await fsp.writeFile(abs, text, "utf8");
  return { relPath, label: config.label };
}

export async function deleteCollectionItem(name, relPathInput) {
  const root = getBlogRoot();
  const relPath = sanitizeRelative(relPathInput);
  const abs = resolveInside(root, relPath);
  if (!(await exists(abs))) throw new HttpError(404, "内容不存在");
  await fsp.rm(abs, { force: true });
  return { relPath };
}
