import { api } from "../api.js";
import { el, statTile, fmtDate, badge, fmtBytes, emptyState } from "../ui.js";
import { t } from "../i18n.js";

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
      statTile(t("dashboard.totalPosts"), stats.total, t("dashboard.totalWordsHint", { count: stats.words.toLocaleString() }), "accent"),
      statTile(t("dashboard.drafts"), stats.drafts, t("dashboard.draftsHint"), stats.drafts ? "warn" : ""),
      statTile(t("dashboard.pinnedEncrypted"), `${stats.pinned} / ${stats.encrypted}`, t("dashboard.pinnedEncryptedHint"), ""),
      statTile(t("dashboard.collections"), `${collections.dynamic} · ${collections.changelog}`, t("dashboard.collectionsHint"), "green"),
    ),
  );

  view.appendChild(
    el(
      "div",
      { class: "grid cols-4 stats-grid" },
      statTile(
        t("dashboard.pendingChanges"),
        git.initialized ? git.files.length : "—",
        git.initialized ? t("dashboard.pendingChangesHint") : t("dashboard.repoNotInitialized"),
        git.initialized && git.files.length ? "warn" : "",
      ),
      statTile(
        t("dashboard.localBackups"),
        backups.count,
        backups.latest ? t("dashboard.latestBackup", { date: fmtDate(backups.latest.createdAt) }) : t("dashboard.noBackups"),
        "",
      ),
      statTile(t("dashboard.missingCover"), stats.missingCover, t("dashboard.missingCoverHint"), stats.missingCover ? "warn" : ""),
      statTile(t("dashboard.broken"), stats.broken, t("dashboard.brokenHint"), stats.broken ? "red" : ""),
    ),
  );

  const depsLabel = env.dependenciesInstalled ? t("dashboard.depsInstalled") : t("dashboard.depsMissing");
  const deployLabel =
    [env.deploy.vercel ? "Vercel" : null, env.deploy.cloudflare ? "Cloudflare" : null].filter(Boolean).join(" / ") ||
    t("dashboard.deployNone");

  const quick = el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, t("dashboard.quickActions"))),
    el(
      "div",
      { class: "row wrap" },
      el("button", { class: "btn primary", onclick: () => ctx.navigate("posts", { create: "1" }) }, t("dashboard.newPost")),
      el("button", { class: "btn", onclick: () => ctx.navigate("validate") }, t("dashboard.contentCheck")),
      el("button", { class: "btn", onclick: () => ctx.navigate("git") }, t("dashboard.commitPush")),
      el("button", { class: "btn", onclick: () => ctx.navigate("run") }, t("dashboard.localPreview")),
      el(
        "button",
        {
          class: "btn ghost",
          onclick: async () => {
            try {
              await api("/open-folder", { method: "POST", body: {} });
              ctx.toast(t("dashboard.folderOpened"), "success");
            } catch (error) {
              ctx.toast(error.message, "error");
            }
          },
        },
        t("dashboard.openBlogFolder"),
      ),
    ),
    el(
      "div",
      { class: "hint-box", style: { marginTop: "12px" } },
      t("dashboard.blogSummary", {
        path: env.blogRoot,
        version: String(env.astroVersion).replace("^", ""),
        deps: depsLabel,
        deploy: deployLabel,
      }),
    ),
  );

  const recentCard = el(
    "div",
    { class: "card" },
    el(
      "div",
      { class: "card-title" },
      el("h2", {}, t("dashboard.recentPosts")),
      el("button", { class: "btn xs ghost", onclick: () => ctx.navigate("posts") }, t("dashboard.viewAll")),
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
                  t("dashboard.postMeta", {
                    category: post.category || t("dashboard.uncategorized"),
                    tags: post.tags.join(" / ") || t("dashboard.noTags"),
                    date: fmtDate(post.published),
                  }),
                ),
              ),
              post.draft ? badge(t("dashboard.draftBadge"), "warn") : null,
              badge(t("dashboard.wordsCount", { count: post.words }), "gray"),
            ),
          ),
        )
      : emptyState(t("dashboard.noPosts")),
  );

  const statsCard = el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, t("dashboard.categoryDistribution"))),
    stats.categories.length ? barList(stats.categories) : emptyState(t("dashboard.noCategories")),
    el("div", { class: "card-title", style: { marginTop: "14px" } }, el("h2", {}, t("dashboard.topTags"))),
    el(
      "div",
      { class: "taglist" },
      stats.tags.slice(0, 14).map((tag) => badge(`${tag.name} ${tag.count}`, "blue")),
      stats.tags.length === 0 ? emptyState(t("dashboard.noTagsEmpty")) : null,
    ),
  );

  const gitCard = el(
    "div",
    { class: "card" },
    el(
      "div",
      { class: "card-title" },
      el("h2", {}, t("dashboard.gitStatus")),
      el("button", { class: "btn xs ghost", onclick: () => ctx.navigate("git") }, t("dashboard.goToPublish")),
    ),
    git.initialized
      ? el(
          "div",
          {},
          el(
            "div",
            { class: "row wrap", style: { marginBottom: "10px" } },
            badge(t("dashboard.branch", { branch: git.branch || "?" }), "blue"),
            badge(
              git.files.length ? t("dashboard.uncommitted", { count: git.files.length }) : t("dashboard.cleanWorkspace"),
              git.files.length ? "warn" : "green",
            ),
            git.ahead ? badge(t("dashboard.ahead", { count: git.ahead }), "warn") : null,
            git.behind ? badge(t("dashboard.behind", { count: git.behind }), "red") : null,
          ),
          git.lastCommit
            ? el(
                "div",
                { class: "small muted" },
                `${git.lastCommit.hash} · ${git.lastCommit.author} · ${git.lastCommit.date}`,
                el("div", { style: { color: "var(--text)", marginTop: "3px" } }, git.lastCommit.subject),
              )
            : el("div", { class: "small faint" }, t("dashboard.noCommits")),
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
          el("div", { class: "warn-box" }, t("dashboard.notGitRepo")),
          el(
            "button",
            { class: "btn primary sm", style: { marginTop: "10px" }, onclick: () => ctx.navigate("git") },
            t("dashboard.initRepo"),
          ),
        ),
  );

  const envCard = el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, t("dashboard.runtime"))),
    el(
      "dl",
      { class: "kv" },
      el("dt", {}, t("dashboard.blogPath")), el("dd", { class: "mono" }, env.blogRoot),
      el("dt", {}, t("dashboard.astroVersion")), el("dd", {}, String(env.astroVersion)),
      el("dt", {}, "Node"), el("dd", {}, env.node),
      el("dt", {}, t("dashboard.packageManager")), el("dd", {}, env.packageManager),
      el("dt", {}, t("dashboard.depsStatus")), el("dd", {}, env.dependenciesInstalled ? t("dashboard.nodeModulesPresent") : t("dashboard.nodeModulesMissing")),
      el("dt", {}, t("dashboard.collectionsField")),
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
      el("dt", {}, t("dashboard.backupSize")), el("dd", {}, fmtBytes(backups.totalSize)),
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
