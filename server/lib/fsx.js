import fs from "node:fs/promises";
import path from "node:path";

export class HttpError extends Error {
  constructor(status, message, detail) {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

/**
 * 将「相对博客根目录」的路径解析为绝对路径，并阻止目录穿越。
 */
export function resolveInside(root, relPath) {
  if (typeof relPath !== "string" || relPath.length === 0) {
    throw new HttpError(400, "缺少路径参数");
  }
  const abs = path.resolve(root, relPath);
  const normalizedRoot = path.resolve(root);
  if (abs !== normalizedRoot && !abs.startsWith(normalizedRoot + path.sep)) {
    throw new HttpError(400, `路径越界：${relPath}`);
  }
  return abs;
}

export function toPosix(p) {
  return p.split(path.sep).join("/");
}

export function relativePosix(root, abs) {
  return toPosix(path.relative(root, abs));
}

export async function exists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

export async function ensureDir(p) {
  await fs.mkdir(p, { recursive: true });
}

export async function walk(dir, options = {}) {
  const { filter = () => true, depth = 20 } = options;
  const out = [];
  async function walkInner(current, level) {
    if (level > depth) return;
    let entries;
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") && entry.name !== ".well-known") continue;
      const abs = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await walkInner(abs, level + 1);
      } else if (entry.isFile() && filter(abs, entry.name)) {
        out.push(abs);
      }
    }
  }
  await walkInner(dir, 0);
  return out;
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function timestamp(date = new Date()) {
  const pad = (n, len = 2) => String(n).padStart(len, "0");
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}` +
    `-${pad(date.getMilliseconds(), 3)}`
  );
}
