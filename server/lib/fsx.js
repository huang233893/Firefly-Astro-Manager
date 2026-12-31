import fs from "node:fs/promises";
import path from "node:path";
import { t } from "./i18n.js";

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
    throw new HttpError(400, t("server.fsx.missingPathParam"));
  }
  const abs = path.resolve(root, relPath);
  const normalizedRoot = path.resolve(root);
  if (abs !== normalizedRoot && !abs.startsWith(normalizedRoot + path.sep)) {
    throw new HttpError(400, t("server.fsx.pathOutOfBounds", { path: relPath }));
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

/** rename 的降级触发码：Windows 跨磁盘返回 EXDEV，另有文件被占用/权限等情形 */
const MOVE_FALLBACK_CODES = new Set(["EXDEV", "EPERM", "EACCES", "ENOTSUP", "EBUSY", "EINVAL"]);

/**
 * 移动文件。fs.rename 在 Windows 上无法跨磁盘（D: → C: 会报 EXDEV），
 * 因此失败时自动降级为「复制 + 删除源文件」，保证博客与数据目录不在同一磁盘时也能移动。
 */
export async function moveFile(src, dest) {
  await ensureDir(path.dirname(dest));
  try {
    await fs.rename(src, dest);
    return;
  } catch (error) {
    if (!MOVE_FALLBACK_CODES.has(error.code)) {
      throw new HttpError(500, t("server.fsx.moveFailed", { detail: error.message }), error.message);
    }
  }
  try {
    await fs.copyFile(src, dest);
    try {
      // 复制会丢失时间信息，尽量沿用源文件的修改时间
      const stat = await fs.stat(src);
      await fs.utimes(dest, stat.atime, stat.mtime);
    } catch {
      /* 时间戳保留失败不影响移动结果 */
    }
    await fs.rm(src, { force: true });
  } catch (error) {
    await fs.rm(dest, { force: true }).catch(() => {});
    throw new HttpError(500, t("server.fsx.crossDiskMoveFailed", { detail: error.message }), error.message);
  }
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
