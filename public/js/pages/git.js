import { api } from "../api.js";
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
  const remoteInput = el("input", { type: "text", placeholder: "https://github.com/用户名/仓库.git" });
  const nameInput = el("input", { type: "text", placeholder: "提交作者名" });
  const emailInput = el("input", { type: "text", placeholder: "提交邮箱" });

  view.appendChild(
    el(
      "div",
      { class: "card", style: { maxWidth: "720px" } },
      el("div", { class: "card-title" }, el("h2", {}, "初始化 Git 仓库")),
      el(
        "div",
        { class: "warn-box", style: { marginBottom: "14px" } },
        "当前博客目录 D:\\Astroblogtest 还不是 Git 仓库，检测不到任何远端或分支。初始化后即可在面板里完成「提交 + 推送」，由 Vercel / Cloudflare 自动构建部署。",
      ),
      el(
        "div",
        { class: "form-grid" },
        el("div", { class: "form-row" }, field("主分支名", branchInput), field("远端地址（可留空）", remoteInput)),
        el("div", { class: "form-row" }, field("提交用户名", nameInput, { hint: "git config user.name" }), field("提交邮箱", emailInput, { hint: "git config user.email" })),
        el(
          "div",
          { class: "hint-box" },
          "如果远端仓库已有内容（例如从 Firefly 模板 Fork 而来），建议先初始化并添加远端，再执行一次「拉取」合并远程历史，避免强推覆盖。",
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
                  toast("Git 仓库已初始化", "success");
                  await refresh(view, ctx);
                } catch (error) {
                  toast(error.message, "error", 6000);
                } finally {
                  event.currentTarget.disabled = false;
                }
              },
            },
            "初始化仓库",
          ),
          el("button", { class: "btn ghost", onclick: () => refresh(view, ctx) }, "重新检测"),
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
  modal({ title: title || "文件差异", wide: true, content: box });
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
      toast("推送成功", "success");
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
            `本地提交已成功${localCommit.hash ? `（${localCommit.hash}）` : ""}，改动已安全保存在本地仓库，只是推送到远端失败。修复下面的问题后点击「重试推送」即可，内容不会丢失。`,
          ),
        );
      } else if (ahead > 0) {
        blocks.push(
          el(
            "div",
            { class: "hint-box", style: { marginBottom: "10px" } },
            `工作区没有未提交的改动，但本地还有 ${ahead} 个提交尚未推送。`,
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
        title: "推送失败（改动未丢失）",
        wide: true,
        content: el("div", {}, blocks),
        actions: [
          { label: "关闭", class: "ghost", onClick: () => {} },
          {
            label: "重试推送",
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
        el("div", { class: "label" }, "当前分支"),
        el("div", { class: "value", style: { fontSize: "19px" } }, status.branch || "—"),
        el("div", { class: "hint" }, status.hasUpstream ? `远端 ${status.remotes[0]?.name || "origin"}` : "还没设置上游分支"),
      ),
      el(
        "div",
        { class: "stat warn" },
        el("div", { class: "label" }, "未提交改动"),
        el("div", { class: "value" }, String(dirtyCount)),
        el("div", { class: "hint" }, dirtyCount ? "需要提交后才会推送" : "工作区干净"),
      ),
      el(
        "div",
        { class: "stat" },
        el("div", { class: "label" }, "领先 / 落后"),
        el("div", { class: "value", style: { fontSize: "20px" } }, `↑${status.ahead} ↓${status.behind}`),
        el("div", { class: "hint" }, "相对上游分支"),
      ),
      el(
        "div",
        { class: "stat" },
        el("div", { class: "label" }, "最近提交"),
        el("div", { class: "value", style: { fontSize: "16px" } }, status.lastCommit?.hash || "—"),
        el("div", { class: "hint truncate", title: status.lastCommit?.subject || "" }, status.lastCommit?.subject || "暂无提交"),
      ),
    ),
  );

  if (status.ahead > 0) {
    view.appendChild(
      el(
        "div",
        { class: "warn-box", style: { marginBottom: "14px", display: "flex", alignItems: "center", gap: "10px" } },
        el("span", {}, `有 ${status.ahead} 个本地提交尚未推送到远端 ${status.remotes[0]?.name || "origin"}，改动已保存在本地，不会丢失。`),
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
          "立即推送",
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
            ? `没有未提交的改动，但有 ${status.ahead} 个本地提交尚未推送`
            : "没有未提交的改动",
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
          el("th", {}, "状态"),
          el("th", {}, "文件"),
          el("th", { class: "right" }, "操作"),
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
                      renderDiff(result.diff || "（新文件暂无差异内容）", file.path);
                    } catch (error) {
                      toast(error.message, "error");
                    }
                  },
                },
                "差异",
              ),
            ),
          );
        }),
      ),
    );
    filesBox.appendChild(el("div", { class: "table-wrap" }, table));
  };
  renderFiles();

  const messageArea = el("textarea", { rows: 2, placeholder: "提交信息，例如 content: 新增 ACL 笔记" });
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
        toast("已提交到本地", "success");
        state.message = "";
        state.selected.clear();
        await refresh(view, ctx);
      } else if (!andPush) {
        toast("没有需要提交的改动", "warn");
        return;
      } else if (!((result.status?.ahead ?? state.status?.ahead ?? 0) > 0)) {
        toast("没有需要提交或推送的改动", "warn");
        return;
      } else {
        // 没有新改动，但本地已有未推送提交：直接继续推送
        const ahead = result.status?.ahead ?? state.status?.ahead ?? 0;
        toast(`没有新改动，将推送已有的 ${ahead} 个本地提交`, "info");
      }
    } catch (error) {
      modal({
        title: "提交失败",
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
      toast("正在推送到远端…", "info");
      await pushNow({ localCommit });
    }
  };

  const changesCard = el(
    "div",
    { class: "card" },
    el(
      "div",
      { class: "card-title" },
      el("h2", {}, "改动与提交"),
      el(
        "div",
        { class: "row" },
        el(
          "button",
          {
            class: "btn xs ghost",
            onclick: async () => {
              await api("/git/stage", { method: "POST", body: {} });
              toast("已暂存全部改动", "success");
              await refresh(view, ctx);
            },
          },
          "全部暂存",
        ),
        el(
          "button",
          {
            class: "btn xs ghost",
            onclick: async () => {
              await api("/git/unstage", { method: "POST", body: { paths: [...state.selected] } });
              toast("已取消暂存", "success");
              await refresh(view, ctx);
            },
          },
          "取消暂存",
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
        el("span", { class: "tiny faint" }, "快捷模板："),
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
          "提交",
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
          "提交并推送",
        ),
        state.selected.size
          ? el("span", { class: "tiny faint" }, `仅提交勾选的 ${state.selected.size} 个文件`)
          : el("span", { class: "tiny faint" }, "未勾选文件时提交全部改动"),
        el("div", { class: "spacer" }),
        el(
          "button",
          {
            class: "btn ghost",
            onclick: async () => {
              const ok = await confirmDialog({
                title: "从远端拉取",
                message: `将执行 git pull --no-rebase origin ${status.branch}，本地有未提交改动时可能产生冲突。`,
                confirmText: "拉取",
              });
              if (!ok) return;
              try {
                const result = await api("/git/pull", { method: "POST", body: {} });
                toast("拉取完成", "success");
                modal({ title: "拉取输出", content: el("pre", { class: "codeblock" }, result.output || "已是最新") });
                await refresh(view, ctx);
              } catch (error) {
                toast(error.message, "error", 7000);
              }
            },
          },
          "拉取远端",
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
          "仅推送",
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
    el("div", { class: "card-title" }, el("h2", {}, "远端与提交身份")),
    el(
      "div",
      { class: "form-grid" },
      field("远端地址 origin", remoteInput),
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
                toast("已保存远端与身份", "success");
                await refresh(view, ctx);
              } catch (error) {
                toast(error.message, "error", 6000);
              }
            },
          },
          "保存设置",
        ),
        el("button", { class: "btn ghost", onclick: () => refresh(view, ctx) }, "重新读取"),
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
  const credUser = el("input", { type: "text", placeholder: "GitHub 用户名", value: status.user.name || "" });
  const credToken = el("input", { type: "password", placeholder: "ghp_... 或 github_pat_..." });
  const sshBlock = el(
    "div",
    { class: "tiny faint", style: { lineHeight: "1.8" } },
    sshInfo.hasKey
      ? `已检测到 SSH 公钥：${sshInfo.keys.map((key) => key.name).join("、")}。请确认对应公钥已添加到 GitHub → Settings → SSH and GPG keys。`
      : `尚未检测到 SSH 公钥。可在终端执行 ${sshInfo.suggestedCommand}，再把 ~/.ssh/id_ed25519.pub 内容添加到 GitHub → Settings → SSH and GPG keys。`,
  );
  const credCard = el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, "推送凭据（GitHub）")),
    el(
      "div",
      { class: "tiny faint", style: { marginBottom: "10px", lineHeight: "1.8" } },
      remoteIsSsh
        ? "当前远端使用 SSH 地址。"
        : remoteIsHttpsGithub
          ? "GitHub 已不再支持用账号密码通过 HTTPS 推送，需要使用 Personal Access Token（PAT）。"
          : "当前远端不是 GitHub HTTPS 地址；如推送需要登录，可在系统终端执行一次 git push 完成授权。",
    ),
    el(
      "div",
      { class: "col", style: { gap: "8px" } },
      remoteIsHttpsGithub
        ? el(
            "div",
            { class: "hint-box tiny" },
            "生成 Token：GitHub → Settings → Developer settings → Personal access tokens；classic 勾选 repo，fine-grained 给 Contents 读写权限。Token 只会保存到系统凭据管理器，不会写入本软件配置。",
          )
        : null,
      remoteIsHttpsGithub
        ? el("div", { class: "form-row" }, field("GitHub 用户名", credUser), field("Personal Access Token", credToken))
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
                    toast("Token 已保存到系统凭据管理器，现在可以点击「仅推送」", "success", 4000);
                  } catch (error) {
                    toast(error.message, "error", 6000);
                  } finally {
                    button.disabled = false;
                  }
                },
              },
              "保存 Token",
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
                    toast(result.changed ? `远端已改为 ${result.url}` : "远端已经是 SSH 地址", "success", 4000);
                    await refresh(view, ctx);
                  } catch (error) {
                    toast(error.message, "error", 6000);
                  } finally {
                    button.disabled = false;
                  }
                },
              },
              "改用 SSH",
            )
          : null,
        el("button", { class: "btn ghost", onclick: () => refresh(view, ctx) }, "重新检测"),
      ),
      remoteIsSsh || remoteIsHttpsGithub ? sshBlock : null,
    ),
  );

  const logCard = el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, "最近提交")),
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
      : emptyState("还没有提交记录"),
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
  view.appendChild(loadingState("读取 git 状态…"));
  await refresh(view, ctx, true);
}
