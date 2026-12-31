// 接口自测脚本：覆盖文章读写、历史恢复、配置数组导出、内容集合、媒体限制、git 状态等
// 用法：node scripts/selftest.mjs   （需要先启动服务，默认 http://127.0.0.1:4322）
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const BASE = process.env.BASE || "http://127.0.0.1:4322/api";
const ORIGIN = BASE.replace(/\/api\/?$/, "");
const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BLOG = "D:\\Astroblogtest";
const TMP_GIT = "D:\\Astro-Ai-Manager\\.trae\\tmpgit";

let pass = 0;
let fail = 0;
const failures = [];

function check(name, condition, extra = "") {
  if (condition) {
    pass += 1;
    console.log(`  PASS  ${name}`);
  } else {
    fail += 1;
    failures.push(name);
    console.log(`  FAIL  ${name} ${extra}`);
  }
}

async function call(route, { method = "GET", body } = {}) {
  const res = await fetch(`${BASE}${route}`, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

async function section(title, fn) {
  console.log(`\n== ${title} ==`);
  try {
    await fn();
  } catch (error) {
    fail += 1;
    failures.push(`${title}: ${error.message}`);
    console.log(`  ERROR ${error.message}`);
  }
}

await section("健康检查与仪表盘", async () => {
  const health = await call("/health");
  check("GET /health", health.status === 200 && health.data.ok === true);
  const dash = await call("/dashboard");
  check("GET /dashboard", dash.status === 200 && dash.data.stats.total === 84, `total=${dash.data?.stats?.total}`);
  const validate = await call("/validate");
  check("GET /validate", validate.status === 200);
  const media = await call("/media");
  check("GET /media", media.status === 200 && Array.isArray(media.data.items));
  const backups = await call("/backups");
  check("GET /backups", backups.status === 200);
  const runStatus = await call("/run/status");
  check("GET /run/status", runStatus.status === 200 && runStatus.data.status !== "running");
});

await section("自动发现博客目录", async () => {
  const t0 = Date.now();
  const res = await call("/discover");
  const ms = Date.now() - t0;
  const items = res.data?.items || [];
  const found = items.find((item) => path.resolve(item.path).toLowerCase() === path.resolve(BLOG).toLowerCase());
  check(`GET /discover 返回 200（${ms}ms）`, res.status === 200);
  check("自动发现包含 D:\\Astroblogtest", Boolean(found), JSON.stringify(items.map((i) => i.path)));
  check("Firefly 特征识别", Boolean(found?.features?.includes("Firefly")), JSON.stringify(found?.features));
  check("统计到文章数量", (found?.postCount || 0) > 0, `postCount=${found?.postCount}`);
});

const relDir = "src/content/posts/__selftest__";
const relPath = `${relDir}/selftest-post.md`;
const absPost = path.join(BLOG, "src", "content", "posts", "__selftest__", "selftest-post.md");

await section("文章新建 / 保存（修复 #1、#3）", async () => {
  const created = await call("/posts", {
    method: "POST",
    body: {
      title: "自测文章",
      fileName: "selftest-post.md",
      dir: "__selftest__",
      published: "2026-12-30T10:00",
      description: "第一行描述\n第二行描述",
      tags: ["自测", "回归"],
      category: "测试",
      content: "原始正文内容\n\n第二段。",
    },
  });
  check("POST /posts 新建成功", created.status === 201, JSON.stringify(created.data));
  const one = await call(`/posts/one?path=${encodeURIComponent(relPath)}`);
  check("读取新建文章", one.status === 200 && one.data.data.title === "自测文章");
  check("published 带 +08:00 时区", String(one.data.data.published).includes("+08:00"), String(one.data.data.published));
  check("多行 description 往返不丢换行（#3）", one.data.data.description === "第一行描述\n第二行描述", JSON.stringify(one.data.data.description));

  // 模拟前端编辑器保存：datetime-local 字符串，updated 留空
  const saved = await call("/posts", {
    method: "PUT",
    body: {
      relPath,
      data: {
        title: "自测文章（已修改）",
        published: "2026-12-30T19:40",
        updated: "",
        description: "第一行描述\n第二行描述",
        image: "",
        tags: ["自测", "回归"],
        category: "测试",
        slug: "selftest-post",
        draft: false,
      },
      content: "修改后的正文内容\n\n新增段落。",
    },
  });
  check("PUT /posts 编辑器保存不再 500（#1）", saved.status === 200, JSON.stringify(saved.data));
  const after = await call(`/posts/one?path=${encodeURIComponent(relPath)}`);
  check("修改已生效", after.data?.data?.title === "自测文章（已修改）");
  check("published 更新为 19:40+08:00", String(after.data?.data?.published).includes("T19:40:00+08:00"), String(after.data?.data?.published));
  check("updated 留空时不写入该字段", !("updated" in (after.data?.data || {})));
  check("多行 description 保存后仍保留换行", after.data?.data?.description === "第一行描述\n第二行描述", JSON.stringify(after.data?.data?.description));
  const raw = fs.readFileSync(absPost, "utf8");
  check("frontmatter 字段顺序符合主题惯例", raw.indexOf("title:") < raw.indexOf("published:") && raw.indexOf("published:") < raw.indexOf("description:"));
});

await section("历史版本整体恢复（修复 #2）", async () => {
  const history = await call(`/posts/history?path=${encodeURIComponent(relPath)}`);
  const items = history.data?.items || [];
  check("生成历史版本", items.length >= 1, `count=${items.length}`);
  const first = await call(`/posts/history/one?path=${encodeURIComponent(relPath)}&id=${encodeURIComponent(items[0].id)}`);
  const rawHistory = first.data?.raw || "";
  const restored = await call("/posts/history/restore", {
    method: "POST",
    body: { path: relPath, id: items[0].id },
  });
  check("POST /posts/history/restore 成功", restored.status === 200, JSON.stringify(restored.data));
  const rawNow = fs.readFileSync(absPost, "utf8");
  check("恢复后文件与历史原文完全一致", rawNow === rawHistory);
  const one = await call(`/posts/one?path=${encodeURIComponent(relPath)}`);
  check("恢复后正文回到初始版本", one.data?.content?.includes("原始正文内容"), JSON.stringify(one.data?.content));
  check("恢复后日期字段未乱码", String(one.data?.data?.published || "").includes("2026-12-30"), String(one.data?.data?.published));
});

await section("删除测试文章", async () => {
  const removed = await call("/posts", { method: "DELETE", body: { relPath, mode: "permanent" } });
  check("DELETE /posts 永久删除", removed.status === 200, JSON.stringify(removed.data));
  await fsp.rm(path.join(BLOG, "src", "content", "posts", "__selftest__"), { recursive: true, force: true });
  check("清理测试目录", !fs.existsSync(path.join(BLOG, "src", "content", "posts", "__selftest__")));
});

await section("配置中心：顶层数组导出（修复 #4）", async () => {
  const list = await call("/configs");
  const modules = list.data?.modules || [];
  const expect = [
    ["friendsConfig.ts", "friendsConfig"],
    ["devicesConfig.ts", "devicesConfig"],
    ["booknavConfig.ts", "booknavConfig"],
    ["fontConfig.ts", "fontsList"],
  ];
  for (const [file, exportName] of expect) {
    const hit = modules.find((m) => m.file === file && m.exportName === exportName);
    check(`配置列表包含 ${file} › ${exportName}`, Boolean(hit), hit ? `fieldCount=${hit.fieldCount}` : "缺失");
  }
  const friends = await call("/configs/one?file=friendsConfig.ts&export=friendsConfig");
  check("读取 friendsConfig 数组导出", friends.status === 200 && friends.data.tree?.type === "array", friends.status === 200 ? friends.data.tree?.type : JSON.stringify(friends.data));
  check("数组导出可结构化编辑", friends.data?.tree?.editable === true);
  check("数组导出含条目", (friends.data?.tree?.items?.length || 0) > 0, `items=${friends.data?.tree?.items?.length}`);
  const site = await call("/configs/one?file=siteConfig.ts");
  check("对象导出仍正常", site.status === 200 && site.data.tree?.type === "object" && site.data.tree.children.length > 0);
});

await section("内容集合：固定页支持 .mdx（修复 #10）", async () => {
  const created = await call("/collections/spec", {
    method: "POST",
    body: { fileName: "__selftest__.mdx", data: { title: "临时页" }, content: "临时内容" },
  });
  check("POST /collections/spec 允许 .mdx", created.status === 201, JSON.stringify(created.data));
  const rel = created.data?.relPath;
  if (rel) {
    const removed = await call(`/collections/spec?path=${encodeURIComponent(rel)}`, { method: "DELETE" });
    check("删除临时 .mdx 固定页", removed.status === 200, JSON.stringify(removed.data));
  }
});

await section("图片上传大小限制（修复 #8）", async () => {
  const big = Buffer.alloc(15 * 1024 * 1024 + 1024, 7).toString("base64");
  const res = await call("/media/upload", {
    method: "POST",
    body: { fileName: "too-big.png", dataUrl: `data:image/png;base64,${big}` },
  });
  check("超过 15MB 返回 400 且非 413", res.status === 400, `status=${res.status}`);
  check("错误提示为超过 15MB", String(res.data?.error || "").includes("15MB"), String(res.data?.error));
});

await section("Git 空仓库分支回退（修复 #7）", async () => {
  await fsp.rm(TMP_GIT, { recursive: true, force: true });
  await fsp.mkdir(path.join(TMP_GIT, "src", "content"), { recursive: true });
  await fsp.writeFile(path.join(TMP_GIT, "astro.config.mjs"), "export default {};\n", "utf8");
  execFileSync("git", ["init", "-b", "main"], { cwd: TMP_GIT, stdio: "ignore" });
  const switched = await call("/settings", { method: "PUT", body: { blogRoot: TMP_GIT } });
  check("切换到临时博客目录", switched.status === 200, JSON.stringify(switched.data));
  const status = await call("/git/status");
  check("空仓库返回 initialized=true", status.data?.initialized === true);
  check("空仓库分支显示为 main（#7）", status.data?.branch === "main", `branch=${status.data?.branch}`);
  await fsp.rm(TMP_GIT, { recursive: true, force: true });
  const back = await call("/settings", { method: "PUT", body: { blogRoot: BLOG } });
  check("切回 D:\\Astroblogtest", back.status === 200 && back.data?.blogRoot === BLOG);
  const recent = back.data?.recentBlogs || [];
  check("最近博客已清理临时目录", !recent.some((dir) => dir.includes("tmpgit")), JSON.stringify(recent));
});

await section("多语言与自定义主题", async () => {
  const localesDir = path.join(PROJECT_ROOT, "public", "locales");
  const codes = ["zh-CN", "zh-TW", "en-US"];
  const catalogs = {};
  for (const code of codes) {
    const file = path.join(localesDir, `${code}.json`);
    check(`语言包存在：${code}`, fs.existsSync(file));
    catalogs[code] = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  }
  const baseKeys = Object.keys(catalogs["zh-CN"]).sort();
  check("语言包 key 数量一致", baseKeys.length > 0 && codes.every((code) => Object.keys(catalogs[code]).length === baseKeys.length), `${baseKeys.length}`);
  const sameKeys = codes.every((code) => JSON.stringify(Object.keys(catalogs[code]).sort()) === JSON.stringify(baseKeys));
  check("三份语言包 key 完全对齐", sameKeys);

  const appearance0 = await call("/appearance");
  check("GET /appearance", appearance0.status === 200 && appearance0.data?.theme === "dark" && appearance0.data?.mode === "manual", JSON.stringify(appearance0.data));
  const originalAppearance = appearance0.data;

  const themes = await call("/themes");
  const ids = (themes.data?.themes || []).map((item) => item.id);
  check("官方主题 dark / light 存在", ids.includes("dark") && ids.includes("light"), ids.join(","));
  const cssRes = await fetch(`${ORIGIN}/theme-assets/dark/theme.css`);
  const cssText = await cssRes.text();
  check("主题样式可公开访问", cssRes.status === 200 && cssText.includes("--accent"));

  const htmlRes = await fetch(`${ORIGIN}/`);
  const htmlText = await htmlRes.text();
  check("首页注入首屏主题样式", htmlText.includes("/theme-assets/dark/theme.css"));

  const invalidLang = await call("/appearance", { method: "PUT", body: { language: "xx-YY" } });
  check("拒绝不支持的语言", invalidLang.status === 400, String(invalidLang.status));
  const invalidTheme = await call("/appearance", { method: "PUT", body: { theme: "no-such-theme" } });
  check("拒绝不存在的主题", invalidTheme.status === 400, String(invalidTheme.status));

  const systemMode = await call("/appearance", { method: "PUT", body: { mode: "system" } });
  check("可切换为跟随系统", systemMode.status === 200 && systemMode.data?.mode === "system");
  const systemHtml = await (await fetch(`${ORIGIN}/`)).text();
  check("跟随系统注入双主题媒体查询", systemHtml.includes("prefers-color-scheme: dark") && systemHtml.includes("prefers-color-scheme: light"));

  const duplicated = await call("/themes/duplicate", { method: "POST", body: { from: "light", id: "selftest-theme", name: "Selftest Theme" } });
  check("复制官方主题为自定义", duplicated.status === 201 && duplicated.data?.id === "selftest-theme", JSON.stringify(duplicated.data).slice(0, 120));
  check("自定义主题样式可访问", (await fetch(`${ORIGIN}/theme-assets/selftest-theme/theme.css`)).status === 200);
  const removeBuiltin = await call("/themes/dark", { method: "DELETE" });
  check("官方主题不可删除", removeBuiltin.status === 400, String(removeBuiltin.status));
  const removed = await call("/themes/selftest-theme", { method: "DELETE" });
  check("删除自定义主题", removed.status === 200);
  check("删除后主题资源失效", (await fetch(`${ORIGIN}/theme-assets/selftest-theme/theme.css`)).status === 404);

  const restore = await call("/appearance", { method: "PUT", body: originalAppearance });
  check("恢复原始外观设置", restore.status === 200 && restore.data?.mode === originalAppearance.mode && restore.data?.theme === originalAppearance.theme);

  const notFoundEn = await fetch(`${ORIGIN}/api/__no_such_api__`, { headers: { "X-AAM-Lang": "en-US" } });
  const notFoundEnBody = await notFoundEn.json();
  check("接口错误按请求语言本地化（en-US）", notFoundEn.status === 404 && /not found/i.test(notFoundEnBody.error || ""), notFoundEnBody.error);
  const configsZh = await (await fetch(`${ORIGIN}/api/configs`, { headers: { "X-AAM-Lang": "zh-CN" } })).json();
  const configsEn = await (await fetch(`${ORIGIN}/api/configs`, { headers: { "X-AAM-Lang": "en-US" } })).json();
  const firstZh = configsZh.modules?.[0];
  const firstEn = configsEn.modules?.[0];
  check("配置中心字段标签跟随请求语言", firstZh && firstEn && firstZh.label !== firstEn.label, `${firstZh?.label} / ${firstEn?.label}`);
});

await section("博客保持原样", async () => {
  const dash = await call("/dashboard");
  check("文章总数仍为 84", dash.data?.stats?.total === 84, `total=${dash.data?.stats?.total}`);
  check("博客无 .git 目录", !fs.existsSync(path.join(BLOG, ".git")));
  check("无残留测试目录", !fs.existsSync(path.join(BLOG, "src", "content", "posts", "__selftest__")));
  check("无 public/uploads", !fs.existsSync(path.join(BLOG, "public", "uploads")));
});

console.log(`\n===== 自测结果：${pass} 通过 / ${fail} 失败 =====`);
if (failures.length) console.log("失败项：\n - " + failures.join("\n - "));
process.exit(fail > 0 ? 1 : 0);
