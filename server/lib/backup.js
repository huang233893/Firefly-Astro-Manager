import fs from "node:fs/promises";
import path from "node:path";
import { BACKUP_DIR, blogPaths, getBlogRoot } from "../settings.js";
import { HttpError, ensureDir, exists, timestamp, walk } from "./fsx.js";
import { t } from "./i18n.js";

const BACKUP_ITEMS = [
  "src/content/posts",
  "src/content/dynamic",
  "src/content/changelog",
  "src/content/spec",
  "src/config",
  "astro.config.mjs",
  "package.json",
  "_frontmatter.json",
];

async function dirSize(dir) {
  const files = await walk(dir);
  let total = 0;
  for (const file of files) {
    const stat = await fs.stat(file).catch(() => null);
    if (stat) total += stat.size;
  }
  return total;
}

export async function createBackup(label = t("server.backup.manualLabel")) {
  const root = getBlogRoot();
  await ensureDir(BACKUP_DIR);
  const id = timestamp();
  const target = path.join(BACKUP_DIR, id);
  await ensureDir(target);
  const copied = [];
  for (const rel of BACKUP_ITEMS) {
    const src = path.join(root, rel);
    if (!(await exists(src))) continue;
    const dest = path.join(target, rel);
    await ensureDir(path.dirname(dest));
    await fs.cp(src, dest, { recursive: true, force: true });
    copied.push(rel);
  }
  const size = await dirSize(target);
  const manifest = {
    id,
    label,
    createdAt: new Date().toISOString(),
    blogRoot: root,
    items: copied,
    size,
  };
  await fs.writeFile(path.join(target, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
  return manifest;
}

export async function listBackups() {
  if (!(await exists(BACKUP_DIR))) return [];
  const entries = await fs.readdir(BACKUP_DIR, { withFileTypes: true });
  const items = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const manifestFile = path.join(BACKUP_DIR, entry.name, "manifest.json");
    if (!(await exists(manifestFile))) continue;
    try {
      items.push(JSON.parse(await fs.readFile(manifestFile, "utf8")));
    } catch {
      /* 跳过损坏的备份 */
    }
  }
  items.sort((a, b) => String(b.id).localeCompare(String(a.id)));
  return items;
}

export async function restoreBackup(id) {
  const target = path.join(BACKUP_DIR, String(id || ""));
  if (!(await exists(target))) throw new HttpError(404, t("server.backup.notFound"));
  const manifestFile = path.join(target, "manifest.json");
  if (!(await exists(manifestFile))) throw new HttpError(422, t("server.backup.missingManifest"));
  const manifest = JSON.parse(await fs.readFile(manifestFile, "utf8"));
  const root = getBlogRoot();
  const preRestore = await createBackup(t("server.backup.preRestoreLabel", { id }));
  const restored = [];
  for (const rel of manifest.items) {
    const src = path.join(target, rel);
    if (!(await exists(src))) continue;
    const dest = path.join(root, rel);
    await fs.rm(dest, { recursive: true, force: true });
    await ensureDir(path.dirname(dest));
    await fs.cp(src, dest, { recursive: true, force: true });
    restored.push(rel);
  }
  return { restored, preRestore };
}

export async function deleteBackup(id) {
  const target = path.join(BACKUP_DIR, String(id || ""));
  if (!(await exists(target))) throw new HttpError(404, t("server.backup.notFound"));
  await fs.rm(target, { recursive: true, force: true });
  return { id };
}

export async function backupSummary() {
  const items = await listBackups();
  return {
    count: items.length,
    latest: items[0] || null,
    totalSize: items.reduce((sum, item) => sum + (item.size || 0), 0),
  };
}

export function blogBackupRoot() {
  return blogPaths().root;
}
