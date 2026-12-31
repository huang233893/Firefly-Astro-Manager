// 软件更新界面：顶栏更新徽标、更新弹窗、设置页「软件更新」卡片
// 仅桌面版（window.desktop.update 存在）可用；网页版只展示版本号与提示
import { api } from "./api.js";
import { t } from "./i18n.js";
import { el, clear, toast, modal, badge, field } from "./ui.js";

let state = null;
let initialized = false;
let availableModalShownFor = "";
let downloadedModalShownFor = "";
const listeners = new Set();

const INTERVAL_LABEL_KEYS = {
  startup: "update.intervalStartup",
  "6h": "update.interval6h",
  daily: "update.intervalDaily",
  weekly: "update.intervalWeekly",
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
  return el("pre", { class: "update-notes" }, String(text || t("update.noReleaseNotes")));
}

function showAvailableModal() {
  if (!state) return;
  const { version, currentVersion, releaseDate, releaseNotes, mandatory } = state;
  const actions = [];
  if (!mandatory) {
    actions.push({
      label: t("update.skipVersion"),
      class: "ghost",
      onClick: async () => {
        await window.desktop.update.skip(version);
        toast(t("update.skippedToast", { version }), "info");
      },
    });
    actions.push({ label: t("update.remindLater"), class: "ghost", onClick: () => {} });
  }
  actions.push({
    label: t("update.downloadNow"),
    class: "primary",
    onClick: () => {
      toast(t("update.downloadStarted"), "info", 1800);
      window.desktop.update.download().catch((error) => {
        toast(error.message || t("update.downloadFailed"), "error", 6000);
      });
    },
  });
  modal({
    title: t("update.newVersionTitle", { version }),
    wide: true,
    content: el(
      "div",
      { class: "col", style: { gap: "10px" } },
      el(
        "div",
        { class: "row wrap", style: { gap: "8px", alignItems: "center" } },
        badge(t("update.currentVersionBadge", { version: currentVersion }), "gray"),
        el("span", { class: "faint" }, "→"),
        badge(t("update.latestVersionBadge", { version }), "blue"),
        mandatory ? badge(t("update.mandatoryBadge"), "red") : null,
        releaseDate ? el("span", { class: "tiny faint" }, t("update.releasedAt", { date: fmtDate(releaseDate) })) : null,
      ),
      mandatory
        ? el("div", { class: "hint-box tiny" }, t("update.mandatoryHint"))
        : null,
      notesNode(releaseNotes),
      state.isPortable
        ? el("div", { class: "tiny faint" }, t("update.portableHint"))
        : el("div", { class: "tiny faint" }, t("update.installerHint")),
    ),
    actions,
  });
}

function showDownloadedModal() {
  if (!state) return;
  const { version, manualReplace, filePath } = state;
  if (manualReplace) {
    modal({
      title: t("update.downloadedPortableTitle", { version }),
      wide: true,
      content: el(
        "div",
        { class: "col", style: { gap: "10px" } },
        el("div", { class: "small" }, t("update.portableManualReplace")),
        el("pre", { class: "update-notes" }, filePath || ""),
        el(
          "div",
          { class: "tiny faint", style: { lineHeight: "1.8" } },
          t("update.portableReplaceHowto"),
        ),
      ),
      actions: [
        {
          label: t("update.openFolder"),
          class: "ghost",
          onClick: async () => {
            await window.desktop.update.openFolder();
            return false;
          },
        },
        { label: t("update.later"), class: "ghost", onClick: () => {} },
        {
          label: t("update.runNewAndExit"),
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
    title: t("update.downloadedTitle", { version }),
    wide: true,
    content: el(
      "div",
      { class: "col", style: { gap: "10px" } },
      el("div", { class: "small" }, t("update.installerReadyHint")),
      el("div", { class: "tiny faint" }, t("update.installerProcessHint")),
    ),
    actions: [
      { label: t("update.later"), class: "ghost", onClick: () => {} },
      {
        label: t("update.restartAndInstall"),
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
      toast(t("update.skippedInfo", { version: state.version }), "info", 3200);
    }
  } else if (state.status === "not-available" && state.manualCheck) {
    toast(t("update.upToDateToast", { version: state.currentVersion }), "success", 2400);
  } else if (state.status === "dev" && state.manualCheck) {
    toast(t("update.devModeToast"), "info", 2600);
  } else if (state.status === "error" && state.manualCheck) {
    toast(t("update.checkFailed", { error: state.error || t("update.unknownError") }), "error", 6000);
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
    badgeNode.textContent = t("update.badgeAvailable", { version });
    badgeNode.style.display = "";
    badgeNode.title = t("update.badgeAvailableTitle");
    badgeNode.style.color = "var(--accent)";
    badgeNode.style.borderColor = "color-mix(in srgb, var(--accent) 45%, transparent)";
  } else if (status === "downloading") {
    badgeNode.textContent = t("update.badgeDownloading", { percent: Math.round(percent || 0) });
    badgeNode.style.display = "";
    badgeNode.title = t("update.badgeDownloadingTitle");
    badgeNode.style.color = "var(--warn)";
    badgeNode.style.borderColor = "color-mix(in srgb, var(--warn) 40%, transparent)";
  } else if (status === "downloaded") {
    badgeNode.textContent = t("update.badgeReady");
    badgeNode.style.display = "";
    badgeNode.title = t("update.badgeReadyTitle");
    badgeNode.style.color = "var(--stat-green)";
    badgeNode.style.borderColor = "color-mix(in srgb, var(--stat-green) 40%, transparent)";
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
    Object.entries(INTERVAL_LABEL_KEYS).map(([value, key]) => el("option", { value }, t(key))),
  );
  const channelSelect = el(
    "select",
    {},
    el("option", { value: "stable" }, t("update.channelStable")),
    el("option", { value: "beta" }, t("update.channelBeta")),
  );
  const ownerInput = el("input", { type: "text", placeholder: t("update.ownerPlaceholder") });
  const repoInput = el("input", { type: "text", placeholder: t("update.repoPlaceholder") });
  const tokenInput = el("input", { type: "password", placeholder: t("update.tokenPlaceholder") });
  const proxyInput = el("input", { type: "text", placeholder: t("update.proxyPlaceholder") });

  const fillConfig = (config) => {
    if (!config) return;
    autoCheckInput.checked = config.autoCheck !== false;
    intervalSelect.value = INTERVAL_LABEL_KEYS[config.interval] ? config.interval : "6h";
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
      toast(t("update.configSaved"), "success", 1500);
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
            toast(error.message || t("common.operationFailed"), "error", 6000);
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
      statusBox.appendChild(el("div", { class: "tiny faint" }, t("update.loadingStatus")));
      return;
    }
    const { status, version, currentVersion, error, percent, transferred, total, bytesPerSecond, manualReplace, filePath } = s;

    let statusText = t("update.statusIdle");
    let statusColor = "var(--text-faint)";
    if (status === "checking") {
      statusText = t("update.statusChecking");
      statusColor = "var(--text-dim)";
    } else if (status === "available") {
      statusText = s.mandatory
        ? t("update.statusAvailableMandatory", { version, current: currentVersion })
        : t("update.statusAvailable", { version, current: currentVersion });
      statusColor = "var(--accent)";
    } else if (status === "not-available") {
      statusText = t("update.statusUpToDate", { version: currentVersion });
      statusColor = "var(--stat-green)";
    } else if (status === "downloading") {
      const p = Math.round(percent || 0);
      statusText = bytesPerSecond
        ? t("update.statusDownloadingSpeed", {
            version,
            percent: p,
            transferred: fmtBytes(transferred),
            total: fmtBytes(total),
            speed: fmtBytes(bytesPerSecond),
          })
        : t("update.statusDownloading", {
            version,
            percent: p,
            transferred: fmtBytes(transferred),
            total: fmtBytes(total),
          });
      statusColor = "var(--warn)";
    } else if (status === "downloaded") {
      statusText = manualReplace
        ? t("update.statusDownloadedPortable", { version })
        : t("update.statusDownloaded", { version });
      statusColor = "var(--stat-green)";
    } else if (status === "error") {
      statusText = t("update.statusFailed", { error: error || t("update.unknownError") });
      statusColor = "var(--danger)";
    } else if (status === "dev") {
      statusText = t("update.statusDev");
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
          el("summary", { class: "tiny faint", style: { cursor: "pointer" } }, t("update.viewReleaseNotes")),
          notesNode(s.releaseNotes),
        ),
      );
    }
    if (status === "downloaded" && filePath) {
      statusBox.appendChild(el("div", { class: "tiny faint mono", style: { wordBreak: "break-all" } }, filePath));
    }

    const row = el("div", { class: "row wrap", style: { gap: "8px" } });
    row.appendChild(
      actionButton(status === "checking" ? t("update.checking") : t("update.checkNow"), "primary", async () => {
        await window.desktop.update.check();
      }),
    );
    if (status === "available") {
      row.appendChild(
        actionButton(t("update.downloadUpdate"), "primary", async () => {
          toast(t("update.downloadStarted"), "info", 1800);
          await window.desktop.update.download();
        }),
      );
      if (!s.mandatory) {
        row.appendChild(
          actionButton(t("update.skipVersion"), "ghost", async () => {
            const next = await window.desktop.update.skip(version);
            if (next) publish(next);
            toast(t("update.skippedShort", { version }), "info", 1800);
          }),
        );
      }
    }
    if (status === "downloaded") {
      if (manualReplace) {
        row.appendChild(
          actionButton(t("update.openFolder"), "ghost", async () => {
            await window.desktop.update.openFolder();
          }),
        );
        row.appendChild(
          actionButton(t("update.runNewAndExit"), "primary", async () => {
            await window.desktop.update.install();
          }),
        );
      } else {
        row.appendChild(
          actionButton(t("update.restartAndInstall"), "primary", async () => {
            await window.desktop.update.install();
          }),
        );
      }
    }
    statusBox.appendChild(row);

    if (s.lastCheckAt) {
      statusBox.appendChild(
        el(
          "div",
          { class: "tiny faint" },
          s.lastResult
            ? t("update.lastCheckWithResult", { date: fmtDate(s.lastCheckAt), result: s.lastResult })
            : t("update.lastCheck", { date: fmtDate(s.lastCheckAt) }),
        ),
      );
    }
  };

  form.appendChild(
    el("label", { class: "chk-row" }, autoCheckInput, t("update.autoCheckLabel")),
  );
  form.appendChild(
    el(
      "div",
      { class: "form-row" },
      field(t("update.checkInterval"), intervalSelect),
      field(t("update.updateChannel"), channelSelect),
    ),
  );
  form.appendChild(
    el(
      "details",
      { class: "cfg-source" },
      el("summary", { class: "tiny faint", style: { cursor: "pointer", padding: "4px 0" } }, t("update.advancedSummary")),
      el(
        "div",
        { class: "form-grid", style: { marginTop: "8px" } },
        el(
          "div",
          { class: "form-row" },
          field(t("update.ownerPlaceholder"), ownerInput),
          field(t("update.repoPlaceholder"), repoInput),
        ),
        el(
          "div",
          { class: "form-row" },
          field(t("update.tokenLabel"), tokenInput, { hint: t("update.tokenHint") }),
          field(t("update.proxyLabel"), proxyInput, { hint: t("update.proxyHint") }),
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
          t("update.saveConfig"),
        ),
      ),
      el("span", { class: "tiny faint" }, t("update.sourceHint")),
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
      el("h2", {}, t("update.sectionTitle")),
      el("span", { class: "tiny faint" }, state ? t("update.currentVersion", { version: state.currentVersion }) : "GitHub Release"),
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
        t("update.footerHint"),
      ),
    ),
  );
}

/** 网页版：只显示版本与说明 */
export function webUpdateCard() {
  const versionNode = el("span", { class: "tiny faint" }, t("update.loadingVersion"));
  api("/app/version")
    .then((info) => {
      versionNode.textContent = info.version ? t("update.currentVersion", { version: info.version }) : "";
    })
    .catch(() => {
      versionNode.textContent = "";
    });
  return el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, t("update.sectionTitle")), versionNode),
    el(
      "div",
      { class: "tiny faint", style: { lineHeight: "1.7" } },
      t("update.webCardHint"),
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
