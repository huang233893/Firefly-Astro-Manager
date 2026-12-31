import { api } from "../api.js";
import { t } from "../i18n.js";
import {
  el,
  clear,
  badge,
  toast,
  modal,
  confirmDialog,
  loadingState,
  emptyState,
  field,
  fmtDate,
} from "../ui.js";

const state = {
  status: null,
  log: [],
  ssh: null,
  selected: new Set(),
  message: "",
};

function defaultMessage(files) {
  const posts = files.filter((file) => file.path.startsWith("src/content/posts/"));
  if (posts.length === 1 && files.length === 1) {
    const name = posts[0].path.split("/").pop().replace(/\.(md|mdx)$/i, "");
    return `content: 更新文章 ${name}`;
  }
  if (files.length && files.every((file) => file.path.startsWith("src/config/"))) {
    return "chore: 调整站点配置";
  }
  return `content: 更新 ${files.length || 0} 个文件`;
}

async function refresh(view, ctx, silent = false) {
  const [status, log, ssh] = await Promise.all([
    api("/git/status"),
    api("/git/log", { query: { limit: 12 } }),
    api("/git/ssh").catch(() => null),
  ]);
  state.status = status;
  state.log = log.items;
  state.ssh = ssh;
  state.selected = new Set([...state.selected].filter((path) => status.files.some((file) => file.path === path)));
  if (!state.message) state.message = defaultMessage(status.files);
  render(view, ctx);
  if (!silent) await ctx.refreshShell();
}

function renderInit(view, ctx) {
  const branchInput = el("input", { type: "text", value: "main" });
  const remoteInput = el("input", { type: "text", placeholder: t("git.remotePlaceholder") });
  const nameInput = el("input", { type: "text", placeholder: t("git.commitAuthorPlaceholder") });
  const emailInput = el("input", { type: "text", placeholder: t("git.commitEmailLabel") });

  view.appendChild(
    el(
      "div",
      { class: "card", style: { maxWidth: "720px" } },
      el("div", { class: "card-title" }, el("h2", {}, t("git.initTitle"))),
      el(
        "div",
        { class: "warn-box", style: { marginBottom: "14px" } },
        t("git.initWarn"),
      ),
      el(
        "div",
        { class: "form-grid" },
        el("div", { class: "form-row" }, field(t("git.mainBranchLabel"), branchInput), field(t("git.remoteUrlOptional"), remoteInput)),
        el("div", { class: "form-row" }, field(t("git.commitUserLabel"), nameInput, { hint: "git config user.name" }), field(t("git.commitEmailLabel"), emailInput, { hint: "git config user.email" })),
        el(
          "div",
          { class: "hint-box" },
          t("git.initHint"),
        ),
        el(
          "div",
          { class: "row" },
          el(
            "button",
            {
              class: "btn primary",
              onclick: async (event) => {
                event.currentTarget.disabled = true;
                try {
                  await api("/git/init", {
                    method: "POST",
                    body: {
                      branch: branchInput.value.trim() || "main",
                      remoteUrl: remoteInput.value.trim(),
                      userName: nameInput.value.trim(),
                      userEmail: emailInput.value.trim(),
                    },
                  });
                  toast(t("git.initSuccess"), "success");
                  await refresh(view, ctx);
                } catch (error) {
                  toast(error.message, "error", 6000);
                } finally {
                  event.currentTarget.disabled = false;
                }
              },
            },
            t("git.initSubmit"),
          ),
          el("button", { class: "btn ghost", onclick: () => refresh(view, ctx) }, t("git.recheck")),
        ),
      ),
    ),
  );
}

function renderDiff(diffText, title) {
  const box = el("div", { class: "diff" });
  for (const line of diffText.split(/\r?\n/)) {
    let cls = "";
    if (line.startsWith("+") && !line.startsWith("+++")) cls = "add";
    else if (line.startsWith("-") && !line.startsWith("---")) cls = "del";
    else if (line.startsWith("@@") || line.startsWith("diff ") || line.startsWith("index ")) cls = "meta";
    box.appendChild(el("div", { class: cls }, line || " "));
  }
  modal({ title: title || t("git.diffTitle"), wide: true, content: box });
}

function render(view, ctx) {
  const status = state.status;
  clear(view);
  if (!status.initialized) {
    renderInit(view, ctx);
    return;
  }

  const remoteUrl = status.remotes.find((item) => item.name === "origin")?.url || status.remotes[0]?.url || "";
  const dirtyCount = status.files.length;

  /** 推送；失败时说明本地提交仍然安全，并提供重试按钮 */
  const pushNow = async ({ localCommit = null } = {}) => {
    try {
      await api("/git/push", { method: "POST", body: {} });
      toast(t("git.pushSuccess"), "success");
      state.message = "";
      state.selected.clear();
      await refresh(view, ctx);
      return true;
    } catch (error) {
      await refresh(view, ctx);
      const ahead = state.status?.ahead || 0;
      const detail = error.payload?.detail || {};
      const blocks = [];
      if (localCommit) {
        blocks.push(
          el(
            "div",
            { class: "hint-box", style: { marginBottom: "10px" } },
            localCommit.hash
              ? t("git.localCommitSafeWithHash", { hash: localCommit.hash })
              : t("git.localCommitSafe"),
          ),
        );
      } else if (ahead > 0) {
        blocks.push(
          el(
            "div",
            { class: "hint-box", style: { marginBottom: "10px" } },
            t("git.aheadHint", { count: ahead }),
          ),
        );
      }
      blocks.push(el("div", { class: "err-box" }, error.message));
      const hint = error.payload?.hint || detail.hint;
      if (hint) blocks.push(el("div", { class: "hint-box", style: { marginTop: "10px" } }, hint));
      if (detail.command) {
        blocks.push(el("pre", { class: "codeblock", style: { marginTop: "10px" } }, detail.command));
      }
      modal({
        title: t("git.pushFailedTitle"),
        wide: true,
        content: el("div", {}, blocks),
        actions: [
          { label: t("git.closeBtn"), class: "ghost", onClick: () => {} },
          {
            label: t("git.retryPush"),
            class: "primary",
            onClick: async () => {
              await pushNow({});
            },
          },
        ],
      });
      return false;
    }
  };

  view.appendChild(
    el(
      "div",
      { class: "grid cols-4", style: { marginBottom: "14px" } },
      el(
        "div",
        { class: "stat" },
        el("div", { class: "label" }, t("git.currentBranch")),
        el("div", { class: "value", style: { fontSize: "19px" } }, status.branch || "—"),
        el("div", { class: "hint" }, status.hasUpstream ? t("git.remoteName", { name: status.remotes[0]?.name || "origin" }) : t("git.noUpstream")),
      ),
      el(
        "div",
        { class: "stat warn" },
        el("div", { class: "label" }, t("git.uncommittedChanges")),
        el("div", { class: "value" }, String(dirtyCount)),
        el("div", { class: "hint" }, dirtyCount ? t("git.commitFirstHint") : t("git.cleanHint")),
      ),
      el(
        "div",
        { class: "stat" },
        el("div", { class: "label" }, t("git.aheadBehind")),
        el("div", { class: "value", style: { fontSize: "20px" } }, `↑${status.ahead} ↓${status.behind}`),
        el("div", { class: "hint" }, t("git.relativeUpstream")),
      ),
      el(
        "div",
        { class: "stat" },
        el("div", { class: "label" }, t("git.recentCommits")),
        el("div", { class: "value", style: { fontSize: "16px" } }, status.lastCommit?.hash || "—"),
        el("div", { class: "hint truncate", title: status.lastCommit?.subject || "" }, status.lastCommit?.subject || t("git.noCommits")),
      ),
    ),
  );

  if (status.ahead > 0) {
    view.appendChild(
      el(
        "div",
        { class: "warn-box", style: { marginBottom: "14px", display: "flex", alignItems: "center", gap: "10px" } },
        el("span", {}, t("git.aheadWarn", { count: status.ahead, name: status.remotes[0]?.name || "origin" })),
        el("div", { class: "spacer" }),
        el(
          "button",
          {
            class: "btn sm primary",
            onclick: async (event) => {
              event.currentTarget.disabled = true;
              await pushNow({});
              event.currentTarget.disabled = false;
            },
          },
          t("git.pushNow"),
        ),
      ),
    );
  }

  /* 改动列表 */
  const filesBox = el("div", {});
  const renderFiles = () => {
    clear(filesBox);
    if (!status.files.length) {
      filesBox.appendChild(
        emptyState(
          status.ahead > 0
            ? t("git.cleanWithAhead", { count: status.ahead })
            : t("git.cleanEmpty"),
        ),
      );
      return;
    }
    const table = el(
      "table",
      { class: "data" },
      el(
        "thead",
        {},
        el(
          "tr",
          {},
          el("th", { style: { width: "30px" } }, ""),
          el("th", {}, t("git.colStatus")),
          el("th", {}, t("git.colFile")),
          el("th", { class: "right" }, t("git.colActions")),
        ),
      ),
      el(
        "tbody",
        {},
        status.files.map((file) => {
          const checkbox = el("input", {
            type: "checkbox",
            checked: state.selected.has(file.path),
            onchange: (event) => {
              if (event.target.checked) state.selected.add(file.path);
              else state.selected.delete(file.path);
            },
          });
          return el(
            "tr",
            {},
            el("td", {}, checkbox),
            el(
              "td",
              {},
              badge(
                file.label,
                file.untracked ? "green" : file.conflicted ? "red" : file.indexCode === "D" ? "red" : "blue",
              ),
            ),
            el("td", { class: "mono tiny truncate", title: file.path }, file.path),
            el(
              "td",
              { class: "actions" },
              el(
                "button",
                {
                  class: "btn xs ghost",
                  onclick: async () => {
                    try {
                      const result = await api("/git/diff", { query: { file: file.path } });
                      renderDiff(result.diff || t("git.newFileNoDiff"), file.path);
                    } catch (error) {
                      toast(error.message, "error");
                    }
                  },
                },
                t("git.diffBtn"),
              ),
            ),
          );
        }),
      ),
    );
    filesBox.appendChild(el("div", { class: "table-wrap" }, table));
  };
  renderFiles();

  const messageArea = el("textarea", { rows: 2, placeholder: t("git.messagePlaceholder") });
  messageArea.value = state.message;
  messageArea.addEventListener("input", () => {
    state.message = messageArea.value;
  });

  const doCommit = async (andPush) => {
    let localCommit = null;
    try {
      const result = await api("/git/commit", {
        method: "POST",
        body: {
          message: state.message.trim(),
          addAll: state.selected.size === 0,
          paths: [...state.selected],
        },
      });
      if (result.committed) {
        localCommit = {
          hash: result.status?.lastCommit?.hash || "",
          subject: result.status?.lastCommit?.subject || state.message.trim(),
        };
        toast(t("git.committedLocal"), "success");
        state.message = "";
        state.selected.clear();
        await refresh(view, ctx);
      } else if (!andPush) {
        toast(t("git.nothingToCommit"), "warn");
        return;
      } else if (!((result.status?.ahead ?? state.status?.ahead ?? 0) > 0)) {
        toast(t("git.nothingToCommitOrPush"), "warn");
        return;
      } else {
        // 没有新改动，但本地已有未推送提交：直接继续推送
        const ahead = result.status?.ahead ?? state.status?.ahead ?? 0;
        toast(t("git.noNewChangesPushAhead", { count: ahead }), "info");
      }
    } catch (error) {
      modal({
        title: t("git.commitFailedTitle"),
        content: el(
          "div",
          {},
          el("div", { class: "err-box" }, error.message),
          error.payload?.detail?.command ? el("pre", { class: "codeblock", style: { marginTop: "10px" } }, error.payload.detail.command) : null,
        ),
      });
      return;
    }
    if (andPush) {
      toast(t("git.pushing"), "info");
      await pushNow({ localCommit });
    }
  };

  const changesCard = el(
    "div",
    { class: "card" },
    el(
      "div",
      { class: "card-title" },
      el("h2", {}, t("git.changesTitle")),
      el(
        "div",
        { class: "row" },
        el(
          "button",
          {
            class: "btn xs ghost",
            onclick: async () => {
              await api("/git/stage", { method: "POST", body: {} });
              toast(t("git.stageAllSuccess"), "success");
              await refresh(view, ctx);
            },
          },
          t("git.stageAll"),
        ),
        el(
          "button",
          {
            class: "btn xs ghost",
            onclick: async () => {
              await api("/git/unstage", { method: "POST", body: { paths: [...state.selected] } });
              toast(t("git.unstageSuccess"), "success");
              await refresh(view, ctx);
            },
          },
          t("git.unstage"),
        ),
      ),
    ),
    filesBox,
    el(
      "div",
      { class: "col", style: { marginTop: "14px" } },
      el(
        "div",
        { class: "row wrap" },
        el("span", { class: "tiny faint" }, t("git.quickTemplates")),
        ["content: 新增文章", "content: 更新文章内容", "fix: 修正文章排版", "chore: 调整站点配置"].map((text) =>
          el(
            "button",
            {
              class: "btn xs ghost",
              onclick: () => {
                state.message = text;
                messageArea.value = text;
              },
            },
            text,
          ),
        ),
      ),
      messageArea,
      el(
        "div",
        { class: "row" },
        el(
          "button",
          {
            class: "btn primary",
            onclick: async (event) => {
              event.currentTarget.disabled = true;
              await doCommit(false);
              event.currentTarget.disabled = false;
            },
          },
          t("git.commitBtn"),
        ),
        el(
          "button",
          {
            class: "btn green",
            onclick: async (event) => {
              event.currentTarget.disabled = true;
              await doCommit(true);
              event.currentTarget.disabled = false;
            },
          },
          t("git.commitAndPush"),
        ),
        state.selected.size
          ? el("span", { class: "tiny faint" }, t("git.onlySelected", { count: state.selected.size }))
          : el("span", { class: "tiny faint" }, t("git.commitAllHint")),
        el("div", { class: "spacer" }),
        el(
          "button",
          {
            class: "btn ghost",
            onclick: async () => {
              const ok = await confirmDialog({
                title: t("git.pullTitle"),
                message: t("git.pullConfirmMessage", { branch: status.branch }),
                confirmText: t("git.pullConfirm"),
              });
              if (!ok) return;
              try {
                const result = await api("/git/pull", { method: "POST", body: {} });
                toast(t("git.pullDone"), "success");
                modal({ title: t("git.pullOutputTitle"), content: el("pre", { class: "codeblock" }, result.output || t("git.alreadyUpToDate")) });
                await refresh(view, ctx);
              } catch (error) {
                toast(error.message, "error", 7000);
              }
            },
          },
          t("git.pullBtn"),
        ),
        el(
          "button",
          {
            class: "btn",
            onclick: async (event) => {
              event.currentTarget.disabled = true;
              await pushNow({});
              event.currentTarget.disabled = false;
            },
          },
          t("git.pushOnly"),
        ),
      ),
    ),
  );

  /* 远端与身份 */
  const remoteInput = el("input", { type: "text", value: remoteUrl, placeholder: "git@github.com:user/repo.git" });
  const nameInput = el("input", { type: "text", value: status.user.name || "" });
  const emailInput = el("input", { type: "text", value: status.user.email || "" });
  const settingsCard = el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, t("git.remoteIdentityTitle"))),
    el(
      "div",
      { class: "form-grid" },
      field(t("git.remoteUrlOrigin"), remoteInput),
      el("div", { class: "form-row" }, field("user.name", nameInput), field("user.email", emailInput)),
      el(
        "div",
        { class: "row" },
        el(
          "button",
          {
            class: "btn",
            onclick: async () => {
              try {
                await api("/git/remote", { method: "POST", body: { name: "origin", url: remoteInput.value.trim() } });
                await api("/git/identity", {
                  method: "POST",
                  body: { userName: nameInput.value.trim(), userEmail: emailInput.value.trim() },
                });
                toast(t("git.savedRemoteIdentity"), "success");
                await refresh(view, ctx);
              } catch (error) {
                toast(error.message, "error", 6000);
              }
            },
          },
          t("git.saveSettings"),
        ),
        el("button", { class: "btn ghost", onclick: () => refresh(view, ctx) }, t("git.reload")),
      ),
    ),
  );

  /* 推送凭据 */
  const sshInfo = state.ssh || {
    keys: [],
    hasKey: false,
    suggestedCommand: 'ssh-keygen -t ed25519 -C "your_email@example.com"',
  };
  const remoteIsSsh = /^git@/i.test(remoteUrl) || /^ssh:\/\//i.test(remoteUrl);
  const remoteIsHttpsGithub = /^https?:\/\/(?:[^@/]+@)?github\.com\//i.test(remoteUrl);
  const credUser = el("input", { type: "text", placeholder: t("git.githubUsername"), value: status.user.name || "" });
  const credToken = el("input", { type: "password", placeholder: t("git.tokenPlaceholder") });
  const sshBlock = el(
    "div",
    { class: "tiny faint", style: { lineHeight: "1.8" } },
    sshInfo.hasKey
      ? t("git.sshKeyFound", { keys: sshInfo.keys.map((key) => key.name).join("、") })
      : t("git.sshKeyMissing", { command: sshInfo.suggestedCommand }),
  );
  const credCard = el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, t("git.credentialsTitle"))),
    el(
      "div",
      { class: "tiny faint", style: { marginBottom: "10px", lineHeight: "1.8" } },
      remoteIsSsh
        ? t("git.remoteIsSsh")
        : remoteIsHttpsGithub
          ? t("git.httpsPatRequired")
          : t("git.remoteNotGithubHttps"),
    ),
    el(
      "div",
      { class: "col", style: { gap: "8px" } },
      remoteIsHttpsGithub
        ? el(
            "div",
            { class: "hint-box tiny" },
            t("git.tokenHint"),
          )
        : null,
      remoteIsHttpsGithub
        ? el("div", { class: "form-row" }, field(t("git.githubUsername"), credUser), field(t("git.patLabel"), credToken))
        : null,
      el(
        "div",
        { class: "row wrap" },
        remoteIsHttpsGithub
          ? el(
              "button",
              {
                class: "btn primary",
                onclick: async (event) => {
                  const button = event.currentTarget;
                  button.disabled = true;
                  try {
                    await api("/git/credential", {
                      method: "POST",
                      body: { username: credUser.value.trim(), token: credToken.value.trim() },
                    });
                    credToken.value = "";
                    toast(t("git.tokenSaved"), "success", 4000);
                  } catch (error) {
                    toast(error.message, "error", 6000);
                  } finally {
                    button.disabled = false;
                  }
                },
              },
              t("git.saveToken"),
            )
          : null,
        remoteIsHttpsGithub
          ? el(
              "button",
              {
                class: "btn ghost",
                onclick: async (event) => {
                  const button = event.currentTarget;
                  button.disabled = true;
                  try {
                    const result = await api("/git/remote/ssh", { method: "POST", body: {} });
                    toast(result.changed ? t("git.remoteSwitchedToSsh", { url: result.url }) : t("git.remoteAlreadySsh"), "success", 4000);
                    await refresh(view, ctx);
                  } catch (error) {
                    toast(error.message, "error", 6000);
                  } finally {
                    button.disabled = false;
                  }
                },
              },
              t("git.switchToSsh"),
            )
          : null,
        el("button", { class: "btn ghost", onclick: () => refresh(view, ctx) }, t("git.recheck")),
      ),
      remoteIsSsh || remoteIsHttpsGithub ? sshBlock : null,
    ),
  );

  const logCard = el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, t("git.recentCommits"))),
    state.log.length
      ? el(
          "div",
          {},
          state.log.map((item) =>
            el(
              "div",
              { class: "list-row" },
              el("span", { class: "mono tiny", style: { color: "var(--accent)" } }, item.hash),
              el("div", { class: "grow truncate", title: item.subject }, item.subject),
              el("span", { class: "tiny faint" }, `${item.author} · ${fmtDate(item.date)}`),
            ),
          ),
        )
      : emptyState(t("git.noCommitHistory")),
  );

  view.appendChild(
    el(
      "div",
      { class: "grid cols-2" },
      el("div", { class: "col" }, changesCard, logCard),
      el("div", { class: "col" }, settingsCard, credCard),
    ),
  );
}

export async function mount(view, ctx) {
  view.appendChild(loadingState(t("git.loadingStatus")));
  await refresh(view, ctx, true);
}
