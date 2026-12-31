import fsp from "node:fs/promises";
import path from "node:path";
import { blogPaths, getBlogRoot } from "../settings.js";
import { HttpError, ensureDir, exists, relativePosix, resolveInside, walk } from "./fsx.js";
import { t } from "./i18n.js";

const IMAGE_EXT = /\.(png|jpe?g|webp|avif|gif|svg|ico|bmp)$/i;
const MARKDOWN_EXT = /\.(md|mdx|markdown)$/i;
const MAX_UPLOAD = 15 * 1024 * 1024;

async function allPostText() {
  const root = getBlogRoot();
  const dirs = [blogPaths().posts, blogPaths().dynamic, blogPaths().spec];
  let text = "";
  for (const dir of dirs) {
    if (!(await exists(dir))) continue;
    for (const abs of await walk(dir, { filter: (p) => MARKDOWN_EXT.test(p) })) {
      text += await fsp.readFile(abs, "utf8");
    }
  }
  return text;
}

export async function listMedia({ scope = "all" } = {}) {
  const root = getBlogRoot();
  const targets = [];
  if (scope === "all" || scope === "public") targets.push({ key: "public", dir: blogPaths().public });
  if (scope === "all" || scope === "assets") targets.push({ key: "assets", dir: blogPaths().assets });
  const postsText = await allPostText();
  const items = [];
  for (const target of targets) {
    if (!(await exists(target.dir))) continue;
    for (const abs of await walk(target.dir, { filter: (p) => IMAGE_EXT.test(p) })) {
      const stat = await fsp.stat(abs);
      const relPath = relativePosix(root, abs);
      const base = path.basename(abs);
      const usages = postsText.split(base).length - 1;
      items.push({
        relPath,
        name: base,
        scope: target.key,
        url: target.key === "public" ? `/${relativePosix(target.dir, abs)}` : `src/assets/${relativePosix(target.dir, abs)}`,
        size: stat.size,
        mtime: stat.mtime.toISOString(),
        usages,
      });
    }
  }
  items.sort((a, b) => b.mtime.localeCompare(a.mtime));
  return items;
}

function sanitizeName(name) {
  const base = path.basename(String(name || "image.png").replace(/\\/g, "/"));
  const cleaned = base.replace(/[^\w.\-\u4e00-\u9fff]/g, "-").replace(/-+/g, "-");
  return cleaned || "image.png";
}

export async function uploadMedia({ fileName, dataUrl, dir }) {
  if (!dataUrl) throw new HttpError(400, t("server.media.missingContent"));
  const match = /^data:([^;]+);base64,(.*)$/s.exec(String(dataUrl));
  if (!match) throw new HttpError(400, t("server.media.invalidDataUrl"));
  const buffer = Buffer.from(match[2], "base64");
  if (buffer.length > MAX_UPLOAD) throw new HttpError(400, t("server.media.fileTooLarge"));
  const name = sanitizeName(fileName);
  if (!IMAGE_EXT.test(name)) throw new HttpError(400, t("server.media.imagesOnly"));
  const now = new Date();
  const relativeDir = String(dir || `uploads/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}`)
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/\/+$/, "");
  const publicDir = blogPaths().public;
  let target = resolveInside(publicDir, `${relativeDir}/${name}`);
  let counter = 1;
  while (await exists(target)) {
    const ext = path.extname(name);
    target = resolveInside(publicDir, `${relativeDir}/${path.basename(name, ext)}-${counter}${ext}`);
    counter += 1;
  }
  await ensureDir(path.dirname(target));
  await fsp.writeFile(target, buffer);
  const relFromPublic = relativePosix(publicDir, target);
  return {
    relPath: relativePosix(getBlogRoot(), target),
    url: `/${relFromPublic}`,
    markdown: `![](${`/${relFromPublic}`})`,
    size: buffer.length,
  };
}

export async function deleteMedia({ relPath, force = false }) {
  const root = getBlogRoot();
  const publicDir = blogPaths().public;
  const assetsDir = blogPaths().assets;
  const abs = resolveInside(root, relPath);
  if (!(await exists(abs))) throw new HttpError(404, t("server.media.fileNotFound"));
  const allowed =
    abs.startsWith(publicDir + path.sep) || abs.startsWith(assetsDir + path.sep);
  if (!allowed) throw new HttpError(400, t("server.media.deleteNotAllowed"));
  const postsText = await allPostText();
  const base = path.basename(abs);
  const usages = postsText.split(base).length - 1;
  if (usages > 0 && !force) {
    throw new HttpError(409, t("server.media.imageInUse", { count: usages }));
  }
  await fsp.rm(abs, { force: true });
  return { relPath, usages };
}
