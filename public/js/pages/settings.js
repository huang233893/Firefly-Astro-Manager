import { api } from "../api.js";
import { t } from "../i18n.js";
import { el, clear, toast, field, loadingState, modal, copyText, badge } from "../ui.js";
import { updateCard, webUpdateCard } from "../update-ui.js";

export async function mount(view, ctx) {
  const body = el("div", {}, loadingState(t("settings.loadingSettings")));
  view.appendChild(body);
  const settings = await api("/settings");
  clear(body);

  const web = settings.web || {};

  const blogRootInput = el("input", { type: "text", value: settings.blogRoot });
  const portInput = el("input", { type: "number", value: settings.previewPort });
  const tzInput = el("input", { type: "text", value: settings.timezoneOffset });
  const fontSizeInput = el("input", { type: "number", value: settings.editorFontSize, min: "12", max: "20" });
  const historyInput = el("input", { type: "number", value: settings.historyLimit, min: "5", max: "200" });
  const autoBackupInput = el("input", { type: "checkbox", checked: settings.autoBackupOnEdit });
  const remoteInput = el("input", { type: "text", value: settings.git?.remote || "origin" });
  const branchInput = el("input", { type: "text", value: settings.git?.branch || "main" });
  const templateInput = el("input", { type: "text", value: settings.git?.commitTemplate || "content: {summary}" });

  /* ---------- Web 远程访问控件 ---------- */
  const webEnabledInput = el("input", { type: "checkbox", checked: Boolean(web.enabled) });
  const webPortInput = el("input", { type: "number", value: web.port || 4322, min: "1024", max: "65535" });
  const webReadOnlyInput = el("input", { type: "checkbox", checked: Boolean(web.readOnly) });
  const webAuthLocalInput = el("input", { type: "checkbox", checked: Boolean(web.requireAuthLocal) });
  const idleOptions = [0, 15, 30, 60, 120, 240];
  const idleCurrent = Number(web.idleMinutes) || 0;
  const webIdleInput = el(
    "select",
    {},
    ...idleOptions.map((value) =>
      el(
        "option",
        { value: String(value), selected: value === idleCurrent },
        value === 0
          ? t("settings.idleOptionOff")
          : value < 60
            ? t("settings.idleOptionMinutes", { count: value })
            : t("settings.idleOptionHours", { count: value / 60 }),
      ),
    ),
    el("option", { value: "custom", selected: idleCurrent > 0 && !idleOptions.includes(idleCurrent) }, t("settings.idleCustomOption")),
  );
  const webIdleCustomInput = el("input", {
    type: "number",
    min: "1",
    max: "1440",
    value: idleCurrent > 0 && !idleOptions.includes(idleCurrent) ? idleCurrent : "",
    placeholder: t("settings.idleCustomLabel"),
  });
  const idleCustomField = field(t("settings.idleCustomLabel"), webIdleCustomInput, {
    hint: t("settings.idleCustomHint"),
  });
  idleCustomField.style.display =
    idleCurrent > 0 && !idleOptions.includes(idleCurrent) ? "" : "none";
  webIdleInput.addEventListener("change", () => {
    idleCustomField.style.display = webIdleInput.value === "custom" ? "" : "none";
  });
  const currentPasswordInput = el("input", {
    type: "password",
    placeholder: web.hasPassword ? t("settings.currentPassword") : t("settings.notSet"),
  });
  const newPasswordInput = el("input", { type: "password", placeholder: t("settings.passwordMinHint") });
  const confirmPasswordInput = el("input", { type: "password", placeholder: t("settings.confirmPasswordPlaceholder") });
  const netBox = el("div", { class: "col", style: { gap: "10px" } }, loadingState(t("settings.loadingNetwork")));

  const collectWeb = () => ({
    enabled: webEnabledInput.checked,
    port: Number(webPortInput.value) || 4322,
    readOnly: webReadOnlyInput.checked,
    requireAuthLocal: webAuthLocalInput.checked,
    idleMinutes:
      webIdleInput.value === "custom"
        ? Math.max(1, Math.min(1440, Number(webIdleCustomInput.value) || 30))
        : Number(webIdleInput.value) || 0,
  });

  const save = async (button, { restart = false } = {}) => {
    button.disabled = true;
    try {
      await api("/settings", {
        method: "PUT",
        body: {
          blogRoot: blogRootInput.value.trim(),
          previewPort: Number(portInput.value) || 4321,
          timezoneOffset: tzInput.value.trim() || "+08:00",
          editorFontSize: Number(fontSizeInput.value) || 14,
          historyLimit: Number(historyInput.value) || 30,
          autoBackupOnEdit: autoBackupInput.checked,
          git: {
            remote: remoteInput.value.trim() || "origin",
            branch: branchInput.value.trim() || "main",
            commitTemplate: templateInput.value.trim(),
          },
          web: collectWeb(),
        },
      });
      toast(t("settings.saved"), "success");
      if (restart && window.desktop?.restart) {
        await window.desktop.restart();
        return;
      }
      await ctx.refreshShell();
      if (location.hash.includes("/settings")) location.reload();
    } catch (error) {
      toast(error.message, "error", 6000);
    } finally {
      button.disabled = false;
    }
  };

  const savePassword = async (button) => {
    const next = newPasswordInput.value;
    if (next.length < 8) {
      toast(t("settings.passwordTooShort"), "error");
      return;
    }
    if (next !== confirmPasswordInput.value) {
      toast(t("settings.passwordMismatch"), "error");
      return;
    }
    button.disabled = true;
    try {
      await api("/auth/password", {
        method: "POST",
        body: { currentPassword: currentPasswordInput.value, newPassword: next },
      });
      toast(t("settings.passwordUpdated"), "success");
      newPasswordInput.value = "";
      confirmPasswordInput.value = "";
      currentPasswordInput.value = "";
      if (location.hash.includes("/settings")) location.reload();
    } catch (error) {
      toast(error.message, "error", 6000);
    } finally {
      button.disabled = false;
    }
  };

  const logoutAll = async (button) => {
    button.disabled = true;
    try {
      await api("/auth/logout-all", { method: "POST", body: {} });
      toast(t("settings.loggedOutAll"), "success");
      location.reload();
    } catch (error) {
      toast(error.message, "error", 6000);
      button.disabled = false;
    }
  };

  const logoutSelf = async () => {
    try {
      await api("/auth/logout", { method: "POST", body: {} });
      location.reload();
    } catch (error) {
      toast(error.message, "error");
    }
  };

  const loadNetwork = async () => {
    clear(netBox);
    netBox.appendChild(loadingState(t("settings.loadingNetwork")));
    try {
      const net = await api("/network");
      clear(netBox);
      if (!net.urls.length) {
        netBox.appendChild(el("div", { class: "tiny faint" }, t("settings.noLanAddress")));
        return;
      }
      const primary = net.urls[0];
      const qrBox = el("div", { class: "qr-box" });
      api("/qrcode", { method: "POST", body: { text: primary } })
        .then((result) => {
          clear(qrBox);
          qrBox.innerHTML = result.svg;
        })
        .catch(() => {
          clear(qrBox);
          qrBox.appendChild(el("div", { class: "tiny faint" }, t("settings.qrFailed")));
        });
      netBox.appendChild(
        el(
          "div",
          { class: "web-access" },
          el(
            "div",
            { class: "web-access-info" },
            el(
              "div",
              { class: "tiny faint" },
              net.enabled ? t("settings.netHintEnabled") : t("settings.netHintDisabled"),
            ),
            net.urls.map((url, index) =>
              el(
                "div",
                { class: "web-url-row" },
                index === 0 ? badge(t("settings.primaryAddress"), "green") : badge(t("settings.backupAddress"), "gray"),
                el("span", { class: "mono tiny", style: { wordBreak: "break-all" } }, url),
                el("button", { class: "btn xs ghost", onclick: () => copyText(url) }, t("settings.copy")),
              ),
            ),
            el(
              "div",
              { class: "hint-box tiny", style: { marginTop: "8px" } },
              t("settings.firewallHint", { port: net.port }),
            ),
            el(
              "div",
              { class: "tiny faint", style: { marginTop: "6px", lineHeight: "1.8" } },
              t("settings.httpHint"),
            ),
          ),
          el(
            "div",
            { class: "qr-wrap" },
            qrBox,
            el("div", { class: "tiny faint", style: { textAlign: "center", marginTop: "6px" } }, t("settings.qrHint")),
          ),
        ),
      );
    } catch (error) {
      clear(netBox);
      netBox.appendChild(el("div", { class: "err-box" }, error.message));
    }
  };

  const browse = async () => {
    if (!window.desktop?.pickFolder) {
      toast(t("settings.browserPasteHint"), "info");
      return;
    }
    const dir = await window.desktop.pickFolder({
      title: t("settings.pickFolderTitle"),
      defaultPath: blogRootInput.value.trim() || undefined,
    });
    if (dir) blogRootInput.value = dir;
  };

  const rescan = async (button) => {
    button.disabled = true;
    const box = el("div", { class: "col", style: { gap: "8px", minWidth: "min(520px, 80vw)" } }, loadingState(t("settings.scanning")));
    const dialog = modal({ title: t("settings.rescanTitle"), content: box, wide: true });
    try {
      const result = await api("/discover");
      clear(box);
      const items = result.items || [];
      if (!items.length) {
        box.appendChild(el("div", { class: "empty" }, t("settings.noOtherBlogs")));
        return;
      }
      for (const item of items) {
        box.appendChild(
          el(
            "div",
            { class: "ob-item" },
            el(
              "div",
              { class: "ob-item-main" },
              el(
                "div",
                { class: "row" },
                el("b", {}, item.name),
                item.features?.includes("Firefly") ? el("span", { class: "badge green" }, "Firefly") : null,
                item.path === settings.blogRoot ? el("span", { class: "badge blue" }, t("settings.currentBadge")) : null,
              ),
              el("div", { class: "tiny faint mono" }, item.path),
              el("div", { class: "tiny faint" }, (item.features || []).join(" · ") || t("settings.astroBlogFallback")),
            ),
            el(
              "button",
              {
                class: "btn sm primary",
                onclick: async (event) => {
                  const btn = event.currentTarget;
                  btn.disabled = true;
                  try {
                    await api("/settings", { method: "PUT", body: { blogRoot: item.path } });
                    toast(t("settings.blogSwitched"), "success", 1200);
                    dialog.close();
                    location.reload();
                  } catch (error) {
                    toast(error.message, "error", 5000);
                    btn.disabled = false;
                  }
                },
              },
              item.path === settings.blogRoot ? t("settings.reload") : t("settings.switch"),
            ),
          ),
        );
      }
    } catch (error) {
      clear(box);
      box.appendChild(el("div", { class: "err-box" }, error.message));
    } finally {
      button.disabled = false;
    }
  };

  const isDesktop = Boolean(window.desktop?.isDesktop);
  const restartButton = isDesktop
    ? el(
        "button",
        {
          class: "btn",
          onclick: (event) => save(event.currentTarget, { restart: true }),
          title: t("settings.saveAndRestartTitle"),
        },
        t("settings.saveAndRestart"),
      )
    : null;

  /* ---------- 桌面与托盘（仅桌面版） ---------- */
  const desktopCard = isDesktop
    ? (() => {
        const closeSelect = el(
          "select",
          {},
          el("option", { value: "ask" }, t("settings.closeActionAsk")),
          el("option", { value: "tray" }, t("settings.closeActionTray")),
          el("option", { value: "quit" }, t("settings.closeActionQuit")),
        );
        const autoLaunchInput = el("input", { type: "checkbox" });
        const trayStatus = el("div", { class: "tiny faint", style: { lineHeight: "1.7" } }, t("settings.loadingDesktopSettings"));
        const renderConfig = (cfg) => {
          closeSelect.value = cfg.closeAction || "ask";
          autoLaunchInput.checked = Boolean(cfg.autoLaunch);
          autoLaunchInput.disabled = !cfg.autoLaunchSupported;
          trayStatus.textContent = cfg.trayAvailable
            ? t("settings.trayAvailableHint")
            : t("settings.trayUnavailableHint");
        };
        const applyConfig = async (patch) => {
          try {
            const cfg = await window.desktop.setConfig(patch);
            renderConfig(cfg);
            toast(t("settings.desktopSaved"), "success", 1500);
          } catch (error) {
            toast(error.message, "error");
          }
        };
        closeSelect.addEventListener("change", () => applyConfig({ closeAction: closeSelect.value }));
        autoLaunchInput.addEventListener("change", () => applyConfig({ autoLaunch: autoLaunchInput.checked }));
        window.desktop
          .getConfig()
          .then(renderConfig)
          .catch(() =>
            renderConfig({
              closeAction: "ask",
              autoLaunch: false,
              trayAvailable: false,
              autoLaunchSupported: false,
            }),
          );
        return el(
          "div",
          { class: "card" },
          el("div", { class: "card-title" }, el("h2", {}, t("settings.desktopSectionTitle"))),
          el(
            "div",
            { class: "form-grid" },
            field(t("settings.closeWindowLabel"), closeSelect, { hint: t("settings.closeWindowHint") }),
            el("label", { class: "chk-row" }, autoLaunchInput, t("settings.autoLaunchLabel")),
            trayStatus,
          ),
        );
      })()
    : null;

  const webCard = el(
    "div",
    { class: "card" },
    el(
      "div",
      { class: "card-title" },
      el("h2", {}, t("settings.webSectionTitle")),
      el("span", { class: "tiny faint" }, t("settings.webSectionHint")),
    ),
    el(
      "div",
      { class: "web-grid" },
      el(
        "div",
        { class: "form-grid" },
        el(
          "div",
          { class: "card-title", style: { marginBottom: "0" } },
          el("h2", {}, t("settings.accessSettingsTitle")),
          el(
            "span",
            { class: "tiny faint" },
            web.enabled ? t("settings.webEnabledStatus") : t("settings.webDisabledStatus"),
          ),
        ),
        el("label", { class: "chk-row" }, webEnabledInput, t("settings.enableWebLabel")),
        el(
          "div",
          { class: "form-row" },
          field(t("settings.webPortLabel"), webPortInput, { hint: t("settings.webPortHint") }),
          field(t("settings.idleLabel"), webIdleInput, {
            hint: t("settings.idleHint"),
          }),
        ),
        idleCustomField,
        el(
          "div",
          { class: "chk-stack" },
          el("label", { class: "chk-row" }, webReadOnlyInput, t("settings.readOnlyLabel")),
          el("label", { class: "chk-row" }, webAuthLocalInput, t("settings.authLocalLabel")),
        ),
        el(
          "div",
          { class: "row wrap" },
          el("button", { class: "btn primary", onclick: (event) => save(event.currentTarget) }, t("settings.saveWeb")),
          restartButton,
          el("button", { class: "btn ghost", onclick: () => loadNetwork() }, t("settings.refreshAddress")),
        ),
        el(
          "div",
          { class: "tiny faint" },
          isDesktop ? t("settings.webRestartHintDesktop") : t("settings.webRestartHintWeb"),
        ),
      ),
      el(
        "div",
        { class: "form-grid web-col-pass" },
        el(
          "div",
          { class: "card-title", style: { marginBottom: "0" } },
          el("h2", {}, t("settings.passwordTitle")),
          el(
            "span",
            { class: "tiny faint" },
            web.hasPassword ? t("settings.passwordSet") : t("settings.passwordNotSet"),
          ),
        ),
        el(
          "div",
          { class: "form-row" },
          field(t("settings.currentPassword"), currentPasswordInput),
          field(t("settings.newPassword"), newPasswordInput, { hint: t("settings.passwordMinHint") }),
        ),
        field(t("settings.confirmPassword"), confirmPasswordInput),
        el(
          "div",
          { class: "row wrap" },
          el("button", { class: "btn", onclick: (event) => savePassword(event.currentTarget) }, t("settings.savePassword")),
          web.hasPassword
            ? el("button", { class: "btn ghost danger", onclick: (event) => logoutAll(event.currentTarget) }, t("settings.logoutAll"))
            : null,
          !window.desktop?.isDesktop
            ? el("button", { class: "btn ghost", onclick: logoutSelf }, t("settings.logoutSelf"))
            : null,
        ),
      ),
    ),
    el("div", { class: "divider" }),
    el(
      "div",
      { class: "card-title", style: { marginBottom: "8px" } },
      el("h2", {}, t("settings.addressSectionTitle")),
    ),
    netBox,
  );

  const blogCard = el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, t("settings.blogSectionTitle"))),
    el(
      "div",
      { class: "form-grid" },
      field(
        t("settings.blogRoot"),
        el("div", { class: "row" }, blogRootInput, el("button", { class: "btn ghost", onclick: browse }, t("settings.browse"))),
        { hint: t("settings.blogRootHint") },
      ),
      el(
        "div",
        { class: "form-row" },
        field(t("settings.previewPort"), portInput, { hint: t("settings.previewPortHint") }),
        field(t("settings.timezoneOffset"), tzInput, { hint: t("settings.timezoneOffsetHint") }),
      ),
      el(
        "div",
        { class: "form-row" },
        field(t("settings.editorFontSize"), fontSizeInput),
        field(t("settings.historyLimit"), historyInput, { hint: t("settings.historyLimitHint") }),
      ),
      el("label", { class: "chk-row" }, autoBackupInput, t("settings.autoBackupLabel")),
      el(
        "div",
        { class: "row wrap" },
        el("button", { class: "btn primary", onclick: (event) => save(event.currentTarget) }, t("settings.saveSettings")),
        el("button", { class: "btn", onclick: (event) => rescan(event.currentTarget) }, t("settings.rescanBlogs")),
        el(
          "button",
          {
            class: "btn ghost",
            onclick: async () => {
              await api("/open-folder", { method: "POST", body: {} });
            },
          },
          t("settings.openBlogDir"),
        ),
      ),
      el(
        "div",
        { class: "tiny faint" },
        t("settings.previewPortNotice"),
      ),
    ),
  );

  const gitCard = el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, t("settings.gitDefaultsTitle"))),
    el(
      "div",
      { class: "form-grid" },
      el(
        "div",
        { class: "form-row" },
        field(t("settings.remoteName"), remoteInput),
        field(t("settings.defaultBranch"), branchInput),
      ),
      field(t("settings.commitTemplate"), templateInput, { hint: t("settings.commitTemplateHint") }),
      el(
        "div",
        { class: "row wrap" },
        el("button", { class: "btn", onclick: (event) => save(event.currentTarget) }, t("settings.saveGit")),
      ),
    ),
  );

  const recentCard = el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, t("settings.recentBlogs"))),
    settings.recentBlogs?.length
      ? el(
          "div",
          { class: "col", style: { gap: "6px" } },
          settings.recentBlogs.map((dir) =>
            el(
              "div",
              { class: "row" },
              el("span", { class: "mono tiny", style: { flex: "1", wordBreak: "break-all" } }, dir),
              dir === settings.blogRoot ? el("span", { class: "badge blue" }, t("settings.currentBadge")) : null,
            ),
          ),
        )
      : el("div", { class: "tiny faint" }, t("settings.noRecentBlogs")),
  );

  const aboutCard = el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, t("settings.aboutTitle"))),
    el(
      "div",
      { class: "small muted", style: { lineHeight: "1.8" } },
      t("settings.aboutDescription"),
    ),
  );

  const pathEntries = Object.entries(settings.blogPaths || {});
  const pathMid = Math.ceil(pathEntries.length / 2);
  const renderPathList = (entries) =>
    el(
      "dl",
      { class: "kv" },
      entries.map(([key, value]) => [
        el("dt", {}, key),
        el("dd", { class: "mono tiny" }, value),
      ]),
    );
  const pathsCard = el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, t("settings.detectedPaths"))),
    el(
      "div",
      { class: "kv-columns" },
      renderPathList(pathEntries.slice(0, pathMid)),
      renderPathList(pathEntries.slice(pathMid)),
    ),
  );

  body.appendChild(
    el(
      "div",
      { class: "settings-page" },
      el(
        "div",
        { class: "grid cols-2 settings-grid" },
        blogCard,
        el("div", { class: "col settings-col" }, gitCard, recentCard),
      ),
      el(
        "div",
        { class: "grid cols-2 settings-grid" },
        el("div", { class: "col settings-col" }, desktopCard, aboutCard),
        el("div", { class: "col settings-col" }, isDesktop ? updateCard(ctx) : webUpdateCard()),
      ),
      webCard,
      pathsCard,
    ),
  );
  loadNetwork();
}
