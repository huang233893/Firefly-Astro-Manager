import fsp from "node:fs/promises";
import path from "node:path";
import { blogPaths, getBlogRoot } from "../settings.js";
import { parsePostText } from "./frontmatter.js";
import { exists, relativePosix, walk } from "./fsx.js";
import { getPostStats, listPosts } from "./posts.js";
import { isRepo } from "./git.js";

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
      add("error", "frontmatter", rel, `frontmatter 解析失败：${post.broken}`);
      continue;
    }
    const raw = await fsp.readFile(abs, "utf8");
    const { data, content } = parsePostText(raw);

    if (!data.title) add("error", "title", rel, "缺少 title 字段");
    if (!data.published) add("error", "published", rel, "缺少 published 字段");
    if (data.published) {
      const date = new Date(data.published);
      if (Number.isNaN(date.getTime())) {
        add("error", "published", rel, `published 不是合法日期：${data.published}`);
      } else {
        if (date.getTime() > Date.now() + 86400000) {
          add("info", "published", rel, `发布时间在未来：${date.toISOString().slice(0, 10)}`);
        }
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/.test(String(data.published instanceof Date ? "" : data.published))) {
          if (!(data.published instanceof Date)) {
            add("info", "published", rel, "published 建议使用带时区的完整时间格式（YYYY-MM-DDTHH:mm:ss+08:00）");
          }
        }
      }
    }
    if (!data.description) add("warn", "description", rel, "缺少 description，列表页简介会为空");
    if (!data.image) add("warn", "image", rel, "缺少封面 image");
    else if (isLocalImageRef(String(data.image))) {
      const ref = String(data.image).replace(/^\//, "");
      const found = [...publicFiles].some((file) => file.endsWith(ref));
      if (!found) add("warn", "image", rel, `本地封面图不存在：${data.image}`);
    }
    if (!Array.isArray(data.tags) || data.tags.length === 0) {
      add("info", "tags", rel, "没有标签，不利于相关推荐与归档");
    } else {
      const dup = data.tags.filter((tag, index) => data.tags.indexOf(tag) !== index);
      if (dup.length) add("warn", "tags", rel, `标签重复：${[...new Set(dup)].join("、")}`);
    }
    if (!data.category) add("info", "category", rel, "未设置分类");
    if (data.password && !data.passwordHint) {
      add("info", "password", rel, "加密文章建议填写 passwordHint 提示文案");
    }
    if (content.trim().length === 0) add("warn", "content", rel, "正文为空");
    if (post.size === 0) add("error", "content", rel, "文件大小为 0");
    if (/\s/.test(path.basename(post.relPath))) {
      add("info", "filename", rel, "文件名包含空格，生成的 URL 需要转义，建议用短横线");
    }
    if (post.draft) add("info", "draft", rel, "当前为草稿，生产构建不会输出");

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
      for (const file of files) add("warn", "duplicate-title", file, `标题重复：${title}`);
    }
  }
  for (const [slug, files] of slugMap) {
    if (files.length > 1) {
      for (const file of files) add("warn", "duplicate-slug", file, `slug 重复：${slug}`);
    }
  }

  // 项目级检查
  if (!(await exists(paths.astroConfig))) add("error", "project", "astro.config.mjs", "缺少 Astro 配置文件");
  if (!(await exists(paths.contentConfig))) add("error", "project", "src/content.config.ts", "缺少内容集合定义");
  if (!(await exists(path.join(root, "node_modules")))) {
    add("warn", "project", "node_modules", "尚未安装依赖，本地预览/构建前需要先执行 pnpm install");
  }
  if (!(await exists(path.join(root, ".gitignore")))) {
    add("warn", "project", ".gitignore", "缺少 .gitignore，容易把 dist/node_modules 提交进仓库");
  } else {
    const gitignore = await fsp.readFile(path.join(root, ".gitignore"), "utf8");
    for (const rule of ["node_modules", "dist"]) {
      if (!gitignore.includes(rule)) add("warn", "project", ".gitignore", `.gitignore 未忽略 ${rule}`);
    }
  }
  if (!(await isRepo())) {
    add("info", "git", ".git", "博客目录尚未初始化 git 仓库，可在「Git 上传」中一键初始化");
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
