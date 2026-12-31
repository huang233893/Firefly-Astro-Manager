import { api } from "../api.js";
import { el, statTile, fmtDate, badge, fmtBytes, emptyState } from "../ui.js";

function barList(items, max) {
  const top = items.slice(0, 6);
  const maxCount = max || Math.max(1, ...top.map((item) => item.count));
  return el(
    "div",
    {},
    top.map((item) =>
      el(
        "div",
        { class: "bar-row" },
        el("span", { class: "truncate", title: item.name }, item.name),
        el("span", { class: "bar" }, el("i", { style: { width: `${Math.round((item.count / maxCount) * 100)}%` } })),
        el("span", { class: "num" }, String(item.count)),
      ),
    ),
  );
}

export async function mount(view, ctx) {
  const data = await ctx.refreshShell();
  const { stats, env, git, recent, backups, collections } = data;

  const openPost = (relPath) => ctx.navigate("posts", { edit: relPath });

  view.appendChild(
    el(
      "div",
      { class: "grid cols-4 stats-grid" },
      statTile("文章总数", stats.total, `共 ${stats.words.toLocaleString()} 字`, "accent"),
      statTile("草稿", stats.drafts, "draft: true，仅开发预览可见", stats.drafts ? "warn" : ""),
      statTile("置顶 / 加密", `${stats.pinned} / ${stats.encrypted}`, "pinned 与 password 字段", ""),
      statTile("说说 · 日志", `${collections.dynamic} · ${collections.changelog}`, "dynamic / changelog 集合", "green"),
    ),
  );

  view.appendChild(
    el(
      "div",
      { class: "grid cols-4 stats-grid" },
      statTile("待提交改动", git.initialized ? git.files.length : "—", git.initialized ? "git status 变更文件数" : "仓库未初始化", git.initialized && git.files.length ? "warn" : ""),
      statTile("本地备份", backups.count, backups.latest ? `最近 ${fmtDate(backups.latest.createdAt)}` : "尚无备份", ""),
      statTile("缺封面文章", stats.missingCover, "image 字段为空", stats.missingCover ? "warn" : ""),
      statTile("解析异常", stats.broken, "frontmatter 无法解析", stats.broken ? "red" : ""),
    ),
  );

  const quick = el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, "快捷操作")),
    el(
      "div",
      { class: "row wrap" },
      el("button", { class: "btn primary", onclick: () => ctx.navigate("posts", { create: "1" }) }, "＋ 新建文章"),
      el("button", { class: "btn", onclick: () => ctx.navigate("validate") }, "内容体检"),
      el("button", { class: "btn", onclick: () => ctx.navigate("git") }, "提交并推送"),
      el("button", { class: "btn", onclick: () => ctx.navigate("run") }, "本地预览"),
      el(
        "button",
        {
          class: "btn ghost",
          onclick: async () => {
            try {
              await api("/open-folder", { method: "POST", body: {} });
              ctx.toast("已在资源管理器中打开博客目录", "success");
            } catch (error) {
              ctx.toast(error.message, "error");
            }
          },
        },
        "打开博客目录",
      ),
    ),
    el(
      "div",
      { class: "hint-box", style: { marginTop: "12px" } },
      `当前博客：${env.blogRoot} · Astro ${String(env.astroVersion).replace("^", "")} · ${env.dependenciesInstalled ? "依赖已安装" : "尚未安装依赖"} · 部署配置：${
        [env.deploy.vercel ? "Vercel" : null, env.deploy.cloudflare ? "Cloudflare" : null].filter(Boolean).join(" / ") || "未检测到"
      }`,
    ),
  );

  const recentCard = el(
    "div",
    { class: "card" },
    el(
      "div",
      { class: "card-title" },
      el("h2", {}, "最近更新的文章"),
      el("button", { class: "btn xs ghost", onclick: () => ctx.navigate("posts") }, "查看全部"),
    ),
    recent.length
      ? el(
          "div",
          {},
          recent.map((post) =>
            el(
              "div",
              { class: "list-row", style: { cursor: "pointer" }, onclick: () => openPost(post.relPath) },
              el("div", { class: "grow", style: { minWidth: "0" } },
                el("div", { class: "truncate", style: { fontWeight: "600" } }, post.title),
                el(
                  "div",
                  { class: "tiny faint truncate" },
                  `${post.category || "未分类"} · ${post.tags.join(" / ") || "无标签"} · ${fmtDate(post.published)}`,
                ),
              ),
              post.draft ? badge("草稿", "warn") : null,
              badge(`${post.words} 字`, "gray"),
            ),
          ),
        )
      : emptyState("还没有文章"),
  );

  const statsCard = el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, "分类分布")),
    stats.categories.length ? barList(stats.categories) : emptyState("暂无分类"),
    el("div", { class: "card-title", style: { marginTop: "14px" } }, el("h2", {}, "标签 Top")),
    el(
      "div",
      { class: "taglist" },
      stats.tags.slice(0, 14).map((tag) => badge(`${tag.name} ${tag.count}`, "blue")),
      stats.tags.length === 0 ? emptyState("暂无标签") : null,
    ),
  );

  const gitCard = el(
    "div",
    { class: "card" },
    el(
      "div",
      { class: "card-title" },
      el("h2", {}, "Git 状态"),
      el("button", { class: "btn xs ghost", onclick: () => ctx.navigate("git") }, "前往上传"),
    ),
    git.initialized
      ? el(
          "div",
          {},
          el(
            "div",
            { class: "row wrap", style: { marginBottom: "10px" } },
            badge(`分支 ${git.branch || "?"}`, "blue"),
            badge(git.files.length ? `${git.files.length} 项未提交` : "工作区干净", git.files.length ? "warn" : "green"),
            git.ahead ? badge(`领先 ${git.ahead}`, "warn") : null,
            git.behind ? badge(`落后 ${git.behind}`, "red") : null,
          ),
          git.lastCommit
            ? el(
                "div",
                { class: "small muted" },
                `${git.lastCommit.hash} · ${git.lastCommit.author} · ${git.lastCommit.date}`,
                el("div", { style: { color: "var(--text)", marginTop: "3px" } }, git.lastCommit.subject),
              )
            : el("div", { class: "small faint" }, "还没有提交记录"),
          el(
            "div",
            { style: { marginTop: "10px" } },
            git.files.slice(0, 6).map((file) =>
              el(
                "div",
                { class: "list-row tiny" },
                badge(file.label, file.untracked ? "green" : "blue"),
                el("span", { class: "mono truncate" }, file.path),
              ),
            ),
          ),
        )
      : el(
          "div",
          {},
          el("div", { class: "warn-box" }, "当前博客目录还不是 Git 仓库。初始化后即可用面板完成暂存、提交与推送。"),
          el(
            "button",
            { class: "btn primary sm", style: { marginTop: "10px" }, onclick: () => ctx.navigate("git") },
            "去初始化仓库",
          ),
        ),
  );

  const envCard = el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, "运行环境")),
    el(
      "dl",
      { class: "kv" },
      el("dt", {}, "博客路径"), el("dd", { class: "mono" }, env.blogRoot),
      el("dt", {}, "Astro 版本"), el("dd", {}, String(env.astroVersion)),
      el("dt", {}, "Node"), el("dd", {}, env.node),
      el("dt", {}, "包管理器"), el("dd", {}, env.packageManager),
      el("dt", {}, "依赖状态"), el("dd", {}, env.dependenciesInstalled ? "node_modules 已存在" : "缺少 node_modules"),
      el("dt", {}, "内容集合"),
      el(
        "dd",
        {},
        el(
          "div",
          { class: "kv-chips" },
          Object.entries(env.collections).map(([key, value]) =>
            el("span", { class: "kv-chip" }, `${key}${value ? "✓" : "✕"}`),
          ),
        ),
      ),
      el("dt", {}, "备份体积"), el("dd", {}, fmtBytes(backups.totalSize)),
    ),
  );

  view.appendChild(
    el(
      "div",
      { class: "grid cols-2", style: { marginBottom: "14px" } },
      el("div", { class: "col" }, quick, recentCard),
      el("div", { class: "col" }, statsCard, gitCard, envCard),
    ),
  );
}
