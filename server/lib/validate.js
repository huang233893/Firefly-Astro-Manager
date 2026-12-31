import fsp from "node:fs/promises";
import path from "node:path";
import { blogPaths, getBlogRoot } from "../settings.js";
import { parsePostText } from "./frontmatter.js";
import { exists, relativePosix, walk } from "./fsx.js";
import { getPostStats, listPosts } from "./posts.js";
import { isRepo } from "./git.js";
import { t } from "./i18n.js";

const MARKDOWN_EXT = /\.(md|mdx|markdown)$/i;

async function collectPublicFiles(root) {
  const publicDir = path.join(root, "public");
  const assetsDir = path.join(root, "src", "assets");
  const set = new Set();
  for (const dir of [publicDir, assetsDir]) {
    if (!(await exists(dir))) continue;
    for (const abs of await walk(dir)) {
      set.add(relativePosix(root, abs));
    }
  }
  return set;
}

function isLocalImageRef(src) {
  return Boolean(src) && !/^https?:\/\//i.test(src) && !src.startsWith("//") && !src.startsWith("data:");
}

export async function validateBlog() {
  const root = getBlogRoot();
  const paths = blogPaths();
  const issues = [];
  const add = (level, rule, file, message, extra = {}) =>
    issues.push({ level, rule, file, message, ...extra });

  const posts = await listPosts({});
  const publicFiles = await collectPublicFiles(root);
  const titleMap = new Map();
  const slugMap = new Map();

  for (const post of posts) {
    const abs = path.join(root, post.relPath);
    const rel = post.relPath;
    if (post.broken) {
      add("error", "frontmatter", rel, t("server.validate.frontmatterParseFailed", { detail: post.broken }));
      continue;
    }
    const raw = await fsp.readFile(abs, "utf8");
    const { data, content } = parsePostText(raw);

    if (!data.title) add("error", "title", rel, t("server.validate.missingTitle"));
    if (!data.published) add("error", "published", rel, t("server.validate.missingPublished"));
    if (data.published) {
      const date = new Date(data.published);
      if (Number.isNaN(date.getTime())) {
        add("error", "published", rel, t("server.validate.invalidPublishedDate", { value: data.published }));
      } else {
        if (date.getTime() > Date.now() + 86400000) {
          add("info", "published", rel, t("server.validate.publishedInFuture", { date: date.toISOString().slice(0, 10) }));
        }
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/.test(String(data.published instanceof Date ? "" : data.published))) {
          if (!(data.published instanceof Date)) {
            add("info", "published", rel, t("server.validate.publishedFormatHint"));
          }
        }
      }
    }
    if (!data.description) add("warn", "description", rel, t("server.validate.missingDescription"));
    if (!data.image) add("warn", "image", rel, t("server.validate.missingImage"));
    else if (isLocalImageRef(String(data.image))) {
      const ref = String(data.image).replace(/^\//, "");
      const found = [...publicFiles].some((file) => file.endsWith(ref));
      if (!found) add("warn", "image", rel, t("server.validate.localImageMissing", { image: data.image }));
    }
    if (!Array.isArray(data.tags) || data.tags.length === 0) {
      add("info", "tags", rel, t("server.validate.noTags"));
    } else {
      const dup = data.tags.filter((tag, index) => data.tags.indexOf(tag) !== index);
      if (dup.length) add("warn", "tags", rel, t("server.validate.duplicateTags", { tags: [...new Set(dup)].join("、") }));
    }
    if (!data.category) add("info", "category", rel, t("server.validate.missingCategory"));
    if (data.password && !data.passwordHint) {
      add("info", "password", rel, t("server.validate.missingPasswordHint"));
    }
    if (content.trim().length === 0) add("warn", "content", rel, t("server.validate.emptyContent"));
    if (post.size === 0) add("error", "content", rel, t("server.validate.zeroSize"));
    if (/\s/.test(path.basename(post.relPath))) {
      add("info", "filename", rel, t("server.validate.filenameHasSpace"));
    }
    if (post.draft) add("info", "draft", rel, t("server.validate.draftPost"));

    const key = String(data.title || "").trim();
    if (key) {
      if (!titleMap.has(key)) titleMap.set(key, []);
      titleMap.get(key).push(rel);
    }
    if (data.slug) {
      const slug = String(data.slug);
      if (!slugMap.has(slug)) slugMap.set(slug, []);
      slugMap.get(slug).push(rel);
    }
  }

  for (const [title, files] of titleMap) {
    if (files.length > 1) {
      for (const file of files) add("warn", "duplicate-title", file, t("server.validate.duplicateTitle", { title }));
    }
  }
  for (const [slug, files] of slugMap) {
    if (files.length > 1) {
      for (const file of files) add("warn", "duplicate-slug", file, t("server.validate.duplicateSlug", { slug }));
    }
  }

  // 项目级检查
  if (!(await exists(paths.astroConfig))) add("error", "project", "astro.config.mjs", t("server.validate.missingAstroConfig"));
  if (!(await exists(paths.contentConfig))) add("error", "project", "src/content.config.ts", t("server.validate.missingContentConfig"));
  if (!(await exists(path.join(root, "node_modules")))) {
    add("warn", "project", "node_modules", t("server.validate.missingNodeModules"));
  }
  if (!(await exists(path.join(root, ".gitignore")))) {
    add("warn", "project", ".gitignore", t("server.validate.missingGitignore"));
  } else {
    const gitignore = await fsp.readFile(path.join(root, ".gitignore"), "utf8");
    for (const rule of ["node_modules", "dist"]) {
      if (!gitignore.includes(rule)) add("warn", "project", ".gitignore", t("server.validate.gitignoreMissingRule", { rule }));
    }
  }
  if (!(await isRepo())) {
    add("info", "git", ".git", t("server.validate.gitNotInitialized"));
  }

  const stats = await getPostStats();
  const summary = {
    errors: issues.filter((item) => item.level === "error").length,
    warnings: issues.filter((item) => item.level === "warn").length,
    infos: issues.filter((item) => item.level === "info").length,
    total: issues.length,
    posts: stats.total,
  };
  return { summary, issues, stats, checkedAt: new Date().toISOString() };
}
