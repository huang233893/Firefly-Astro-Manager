// 软件更新界面：顶栏更新徽标、更新弹窗、设置页「软件更新」卡片
// 仅桌面版（window.desktop.update 存在）可用；网页版只展示版本号与提示
import { api } from "./api.js";
import { el, clear, toast, modal, badge, field } from "./ui.js";

let state = null;
let initialized = false;
let availableModalShownFor = "";
let downloadedModalShownFor = "";
const listeners = new Set();

const INTERVAL_LABELS = {
  startup: "仅启动时检查",
  "6h": "每 6 小时",
  daily: "每天",
  weekly: "每周",
};

function fmtBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

function fmtDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("zh-CN", { hour12: false });
}

function publish(next) {
  if (!next) return;
  state = next;
  for (const listener of [...listeners]) {
    try {
      listener(state);
    } catch {
      /* 忽略单个订阅者异常 */
    }
  }
  paintBadge();
  handleStateEvents();
}

/** 订阅更新状态，返回取消函数 */
export function subscribeUpdate(listener) {
  listeners.add(listener);
  if (state) {
    try {
      listener(state);
    } catch {
      /* 忽略 */
    }
  }
  return () => listeners.delete(listener);
}

function notesNode(text) {
  return el("pre", { class: "update-notes" }, String(text || "（该版本没有填写更新说明）"));
}

function showAvailableModal() {
  if (!state) return;
  const { version, currentVersion, releaseDate, releaseNotes, mandatory } = state;
  const actions = [];
  if (!mandatory) {
    actions.push({
      label: "跳过此版本",
      class: "ghost",
      onClick: async () => {
        await window.desktop.update.skip(version);
        toast(`已跳过 v${version}，下次有新版本时会再提醒`, "info");
      },
    });
    actions.push({ label: "稍后提醒", class: "ghost", onClick: () => {} });
  }
  actions.push({
    label: "立即下载",
    class: "primary",
    onClick: () => {
      toast("开始下载更新…", "info", 1800);
      window.desktop.update.download().catch((error) => {
        toast(error.message || "下载失败", "error", 6000);
      });
    },
  });
  modal({
    title: `发现新版本 v${version}`,
    wide: true,
    content: el(
      "div",
      { class: "col", style: { gap: "10px" } },
      el(
        "div",
        { class: "row wrap", style: { gap: "8px", alignItems: "center" } },
        badge(`当前 v${currentVersion}`, "gray"),
        el("span", { class: "faint" }, "→"),
        badge(`最新 v${version}`, "blue"),
        mandatory ? badge("重要更新", "red") : null,
        releaseDate ? el("span", { class: "tiny faint" }, `发布于 ${fmtDate(releaseDate)}`) : null,
      ),
      mandatory
        ? el("div", { class: "hint-box tiny" }, "该版本标记为重要更新，建议尽快升级。")
        : null,
      notesNode(releaseNotes),
      state.isPortable
        ? el("div", { class: "tiny faint" }, "便携版：下载完成后会保存新版程序，由你手动替换当前程序。")
        : el("div", { class: "tiny faint" }, "下载完成后可一键重启并安装，更新过程不会影响博客文件。"),
    ),
    actions,
  });
}

function showDownloadedModal() {
  if (!state) return;
  const { version, manualReplace, filePath } = state;
  if (manualReplace) {
    modal({
      title: `新版本 v${version} 已下载`,
      wide: true,
      content: el(
        "div",
        { class: "col", style: { gap: "10px" } },
        el("div", { class: "small" }, "便携版无法自动覆盖正在运行的程序，请手动替换："),
        el("pre", { class: "update-notes" }, filePath || ""),
        el(
          "div",
          { class: "tiny faint", style: { lineHeight: "1.8" } },
          "替换方法：点击「立即运行新版并退出」，新版启动后关闭旧程序；或点「打开所在文件夹」，自行把新程序复制到原来的位置覆盖。",
        ),
      ),
      actions: [
        {
          label: "打开所在文件夹",
          class: "ghost",
          onClick: async () => {
            await window.desktop.update.openFolder();
            return false;
          },
        },
        { label: "稍后", class: "ghost", onClick: () => {} },
        {
          label: "立即运行新版并退出",
          class: "primary",
          onClick: async () => {
            await window.desktop.update.install();
          },
        },
      ],
    });
    return;
  }
  modal({
    title: `新版本 v${version} 已下载完成`,
    wide: true,
    content: el(
      "div",
      { class: "col", style: { gap: "10px" } },
      el("div", { class: "small" }, "点击「立即重启并安装」后，软件会自动退出、安装新版本并重新启动。"),
      el("div", { class: "tiny faint" }, "正在运行的 astro dev / build 进程会在退出时自动停止，博客内容不会受影响。"),
    ),
    actions: [
      { label: "稍后", class: "ghost", onClick: () => {} },
      {
        label: "立即重启并安装",
        class: "primary",
        onClick: async () => {
          await window.desktop.update.install();
        },
      },
    ],
  });
}

function handleStateEvents() {
  if (!state) return;
  if (state.status === "available") {
    const shouldShow = !state.skipped || state.mandatory;
    const key = `${state.version}`;
    if (shouldShow && availableModalShownFor !== key) {
      availableModalShownFor = key;
      showAvailableModal();
    } else if (state.manualCheck && state.skipped && !state.mandatory) {
      toast(`v${state.version} 已被跳过，可在设置中重新下载`, "info", 3200);
    }
  } else if (state.status === "not-available" && state.manualCheck) {
    toast(`已是最新版本 v${state.currentVersion}`, "success", 2400);
  } else if (state.status === "dev" && state.manualCheck) {
    toast("开发模式不检查更新（打包后的程序才可用）", "info", 2600);
  } else if (state.status === "error" && state.manualCheck) {
    toast(`检查更新失败：${state.error || "未知错误"}`, "error", 6000);
  } else if (state.status === "downloaded") {
    const key = `${state.version}-${state.manualReplace ? "portable" : "installer"}`;
    if (downloadedModalShownFor !== key) {
      downloadedModalShownFor = key;
      showDownloadedModal();
    }
  } else if (state.status === "available" && !state.manualCheck && state.skipped) {
    // 自动检查遇到已跳过版本：静默忽略
  }
}

/* ---------------- 顶栏徽标 ---------------- */

let badgeNode = null;

function paintBadge() {
  const host = document.querySelector(".topbar-right");
  if (!host || !state) return;
  if (!badgeNode) {
    badgeNode = el("button", {
      id: "updateBadge",
      class: "chip",
      style: { cursor: "pointer", display: "none" },
      onclick: () => {
        if (state?.status === "available") showAvailableModal();
        else if (state?.status === "downloaded") showDownloadedModal();
        else location.hash = "#/settings";
      },
    });
    host.insertBefore(badgeNode, host.firstChild);
  }
  const { status, version, percent, skipped, mandatory } = state;
  if (status === "available" && (!skipped || mandatory)) {
    badgeNode.textContent = `新版本 v${version}`;
    badgeNode.style.display = "";
    badgeNode.title = "发现新版本，点击查看";
    badgeNode.style.color = "var(--accent)";
    badgeNode.style.borderColor = "rgba(90, 169, 255, .45)";
  } else if (status === "downloading") {
    badgeNode.textContent = `更新下载中 ${Math.round(percent || 0)}%`;
    badgeNode.style.display = "";
    badgeNode.title = "点击查看更新设置";
    badgeNode.style.color = "var(--warn, #ffb454)";
    badgeNode.style.borderColor = "rgba(255, 180, 84, .4)";
  } else if (status === "downloaded") {
    badgeNode.textContent = "更新已就绪";
    badgeNode.style.display = "";
    badgeNode.title = "点击安装更新";
    badgeNode.style.color = "var(--ok, #7ee2b8)";
    badgeNode.style.borderColor = "rgba(126, 226, 184, .4)";
  } else {
    badgeNode.style.display = "none";
  }
}

/* ---------------- 设置页「软件更新」卡片 ---------------- */

export function updateCard(ctx) {
  if (!window.desktop?.update) return null;
  const statusBox = el("div", { class: "col", style: { gap: "8px" } });
  const form = el("div", { class: "form-grid" });

  const autoCheckInput = el("input", { type: "checkbox" });
  const intervalSelect = el(
    "select",
    {},
    Object.entries(INTERVAL_LABELS).map(([value, label]) => el("option", { value }, label)),
  );
  const channelSelect = el(
    "select",
    {},
    el("option", { value: "stable" }, "稳定版（仅正式 Release）"),
    el("option", { value: "beta" }, "包含预发布版（Beta）"),
  );
  const ownerInput = el("input", { type: "text", placeholder: "GitHub 用户名 / 组织" });
  const repoInput = el("input", { type: "text", placeholder: "仓库名" });
  const tokenInput = el("input", { type: "password", placeholder: "可选：提高限额 / 私有仓库" });
  const proxyInput = el("input", { type: "text", placeholder: "如 http://127.0.0.1:7890，留空跟随系统" });

  const fillConfig = (config) => {
    if (!config) return;
    autoCheckInput.checked = config.autoCheck !== false;
    intervalSelect.value = INTERVAL_LABELS[config.interval] ? config.interval : "6h";
    channelSelect.value = config.channel === "beta" ? "beta" : "stable";
    ownerInput.value = config.owner || "";
    repoInput.value = config.repo || "";
    tokenInput.value = config.token || "";
    proxyInput.value = config.proxy || "";
  };

  const saveConfig = async (button, patch) => {
    button.disabled = true;
    try {
      const next = await window.desktop.update.setConfig(patch);
      if (next) publish(next);
      toast("更新设置已保存", "success", 1500);
    } catch (error) {
      toast(error.message, "error", 5000);
    } finally {
      button.disabled = false;
    }
  };

  const actionButton = (label, cls, handler) =>
    el(
      "button",
      {
        class: `btn ${cls || ""}`,
        onclick: async (event) => {
          const button = event.currentTarget;
          button.disabled = true;
          try {
            await handler();
          } catch (error) {
            toast(error.message || "操作失败", "error", 6000);
          } finally {
            if (button.isConnected) button.disabled = false;
          }
        },
      },
      label,
    );

  const paintStatus = (current) => {
    clear(statusBox);
    const s = current || state;
    if (!s) {
      statusBox.appendChild(el("div", { class: "tiny faint" }, "读取更新状态…"));
      return;
    }
    const { status, version, currentVersion, error, percent, transferred, total, bytesPerSecond, manualReplace, filePath } = s;

    let statusText = "尚未检查更新";
    let statusColor = "var(--text-faint)";
    if (status === "checking") {
      statusText = "正在检查更新…";
      statusColor = "var(--text-dim)";
    } else if (status === "available") {
      statusText = `发现新版本 v${version}（当前 v${currentVersion}）${s.mandatory ? " · 重要更新" : ""}`;
      statusColor = "var(--accent)";
    } else if (status === "not-available") {
      statusText = `已是最新版本 v${currentVersion}`;
      statusColor = "var(--ok, #7ee2b8)";
    } else if (status === "downloading") {
      const p = Math.round(percent || 0);
      statusText = `正在下载 v${version}：${p}%（${fmtBytes(transferred)} / ${fmtBytes(total)}${bytesPerSecond ? ` · ${fmtBytes(bytesPerSecond)}/s` : ""}）`;
      statusColor = "var(--warn, #ffb454)";
    } else if (status === "downloaded") {
      statusText = manualReplace ? `新版本 v${version} 已下载（便携版，需手动替换）` : `新版本 v${version} 已下载，等待安装`;
      statusColor = "var(--ok, #7ee2b8)";
    } else if (status === "error") {
      statusText = `更新失败：${error || "未知错误"}`;
      statusColor = "var(--danger)";
    } else if (status === "dev") {
      statusText = "开发模式不检查更新（打包后可用）";
    }

    statusBox.appendChild(el("div", { class: "small", style: { color: statusColor } }, statusText));

    if (status === "downloading") {
      statusBox.appendChild(
        el(
          "div",
          { class: "update-progress" },
          el("div", { style: { width: `${Math.max(0, Math.min(100, percent || 0))}%` } }),
        ),
      );
    }
    if ((status === "available" || status === "downloaded") && s.releaseNotes) {
      statusBox.appendChild(
        el(
          "details",
          { class: "cfg-source" },
          el("summary", { class: "tiny faint", style: { cursor: "pointer" } }, "查看更新日志"),
          notesNode(s.releaseNotes),
        ),
      );
    }
    if (status === "downloaded" && filePath) {
      statusBox.appendChild(el("div", { class: "tiny faint mono", style: { wordBreak: "break-all" } }, filePath));
    }

    const row = el("div", { class: "row wrap", style: { gap: "8px" } });
    row.appendChild(
      actionButton(status === "checking" ? "检查中…" : "立即检查更新", "primary", async () => {
        await window.desktop.update.check();
      }),
    );
    if (status === "available") {
      row.appendChild(
        actionButton("下载更新", "primary", async () => {
          toast("开始下载更新…", "info", 1800);
          await window.desktop.update.download();
        }),
      );
      if (!s.mandatory) {
        row.appendChild(
          actionButton("跳过此版本", "ghost", async () => {
            const next = await window.desktop.update.skip(version);
            if (next) publish(next);
            toast(`已跳过 v${version}`, "info", 1800);
          }),
        );
      }
    }
    if (status === "downloaded") {
      if (manualReplace) {
        row.appendChild(
          actionButton("打开所在文件夹", "ghost", async () => {
            await window.desktop.update.openFolder();
          }),
        );
        row.appendChild(
          actionButton("立即运行新版并退出", "primary", async () => {
            await window.desktop.update.install();
          }),
        );
      } else {
        row.appendChild(
          actionButton("立即重启并安装", "primary", async () => {
            await window.desktop.update.install();
          }),
        );
      }
    }
    statusBox.appendChild(row);

    if (s.lastCheckAt) {
      statusBox.appendChild(
        el("div", { class: "tiny faint" }, `上次检查：${fmtDate(s.lastCheckAt)}${s.lastResult ? ` · ${s.lastResult}` : ""}`),
      );
    }
  };

  form.appendChild(
    el("label", { class: "chk-row" }, autoCheckInput, "自动检查更新（启动 15 秒后检查一次）"),
  );
  form.appendChild(
    el(
      "div",
      { class: "form-row" },
      field("检查频率", intervalSelect),
      field("更新通道", channelSelect),
    ),
  );
  form.appendChild(
    el(
      "details",
      { class: "cfg-source" },
      el("summary", { class: "tiny faint", style: { cursor: "pointer", padding: "4px 0" } }, "高级：更新源、GitHub Token、代理"),
      el(
        "div",
        { class: "form-grid", style: { marginTop: "8px" } },
        el(
          "div",
          { class: "form-row" },
          field("GitHub 用户名 / 组织", ownerInput),
          field("仓库名", repoInput),
        ),
        el(
          "div",
          { class: "form-row" },
          field("GitHub Token（可选）", tokenInput, { hint: "用于提高 API 限额或访问私有仓库，仅保存在本机" }),
          field("代理地址（可选）", proxyInput, { hint: "留空跟随系统代理；例 http://127.0.0.1:7890" }),
        ),
      ),
    ),
  );
  form.appendChild(
    el(
      "div",
      { class: "col", style: { gap: "6px" } },
      el(
        "div",
        { class: "row wrap" },
        el(
          "button",
          {
            class: "btn",
            onclick: (event) =>
              saveConfig(event.currentTarget, {
                autoCheck: autoCheckInput.checked,
                interval: intervalSelect.value,
                channel: channelSelect.value,
                owner: ownerInput.value,
                repo: repoInput.value,
                token: tokenInput.value,
                proxy: proxyInput.value,
              }),
          },
          "保存更新设置",
        ),
      ),
      el("span", { class: "tiny faint" }, "更新源默认指向 GitHub Release：huang233893/Firefly-Astro-Manager"),
    ),
  );

  const unsubscribe = subscribeUpdate((next) => {
    paintStatus(next);
    if (!form.dataset.filled) {
      form.dataset.filled = "1";
      fillConfig(next.config);
    }
  });
  ctx?.onCleanup?.(() => unsubscribe());

  window.desktop.update.getState().then((initial) => {
    if (initial) publish(initial);
  }).catch(() => {});

  paintStatus(state);

  return el(
    "div",
    { class: "card" },
    el(
      "div",
      { class: "card-title" },
      el("h2", {}, "软件更新"),
      el("span", { class: "tiny faint" }, state ? `当前版本 v${state.currentVersion}` : "GitHub Release"),
    ),
    el(
      "div",
      { class: "col", style: { gap: "12px" } },
      statusBox,
      el("div", { class: "divider" }),
      form,
      el(
        "div",
        { class: "tiny faint", style: { lineHeight: "1.7" } },
        "更新从 GitHub Release 获取：安装版会自动下载并静默安装；便携版会下载新版程序到临时目录，由你手动替换。",
      ),
    ),
  );
}

/** 网页版：只显示版本与说明 */
export function webUpdateCard() {
  const versionNode = el("span", { class: "tiny faint" }, "读取版本…");
  api("/app/version")
    .then((info) => {
      versionNode.textContent = info.version ? `当前版本 v${info.version}` : "";
    })
    .catch(() => {
      versionNode.textContent = "";
    });
  return el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, "软件更新"), versionNode),
    el(
      "div",
      { class: "tiny faint", style: { lineHeight: "1.7" } },
      "当前是网页版（通过浏览器访问）。软件更新由桌面程序负责：请在运行本软件的电脑上打开桌面版的「设置 → 软件更新」检查并安装新版本；更新后网页版刷新即可使用新功能。",
    ),
  );
}

/** 初始化：订阅主进程推送并监听启动时的状态 */
export function initUpdateUI() {
  if (initialized || !window.desktop?.update) return;
  initialized = true;
  window.desktop.update.onState((next) => publish(next));
  window.desktop.update
    .getState()
    .then((initial) => {
      if (initial) publish(initial);
    })
    .catch(() => {});
}
