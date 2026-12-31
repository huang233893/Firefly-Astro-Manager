import { api } from "../api.js";
import { el, clear, toast, badge, loadingState, modal, confirmDialog } from "../ui.js";
import { t, getLocale, LANGUAGE_OPTIONS } from "../i18n.js";
import {
  getThemeState,
  refreshThemeState,
  themeDisplayName,
  themeMtimeSnapshot,
} from "../theme.js";

const THEME_ID_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;

function previewBlock(theme) {
  const p = theme.preview || {};
  return el(
    "div",
    { class: "theme-preview", "data-scheme": theme.colorScheme },
    el("div", { class: "theme-preview-bar", style: { background: p.bg } }),
    el(
      "div",
      { class: "theme-preview-body", style: { background: p.bg } },
      el(
        "div",
        { class: "theme-preview-panel", style: { background: p.panel, color: p.text } },
        el("span", { class: "theme-preview-dot", style: { background: p.accent } }),
        el("span", { class: "theme-preview-line", style: { background: p.text } }),
        el("span", { class: "theme-preview-line short", style: { background: p.text } }),
      ),
    ),
  );
}

function schemeLabel(scheme) {
  return scheme === "light" ? t("appearance.schemeLight") : t("appearance.schemeDark");
}

function cardHead(title, desc, right) {
  return el(
    "div",
    { class: "settings-card-head" },
    el("div", { class: "card-title" }, el("h2", {}, title), right || null),
    desc ? el("div", { class: "settings-card-desc" }, desc) : null,
  );
}

export async function mount(view, ctx) {
  const body = el("div", { class: "col", style: { gap: "14px" } }, loadingState(t("appearance.loading")));
  view.appendChild(body);

  let appearance = (await api("/appearance")) || {};
  let themes = [];
  try {
    const payload = await api("/themes");
    themes = payload.themes || [];
  } catch {
    themes = getThemeState().themes || [];
  }

  const saveAppearance = async (patch, { reload = false } = {}) => {
    const next = await api("/appearance", { method: "PUT", body: patch });
    appearance = next || appearance;
    await refreshThemeState();
    if (patch.language !== undefined) {
      try {
        await window.desktop?.setLocale?.(patch.language);
      } catch {
        /* 非桌面环境忽略 */
      }
      // 提前缓存新语言包，确保刷新后首屏立即以新语言渲染
      if (patch.language && patch.language !== "auto") {
        try {
          const res = await fetch(`/locales/${patch.language}.json`, { cache: "no-store" });
          if (res.ok) localStorage.setItem(`aam.locale.${patch.language}`, JSON.stringify(await res.json()));
        } catch {
          /* 预取失败时由 i18n 初始化兜底 */
        }
      }
    }
    toast(t("appearance.saved"), "success", 1500);
    if (reload) {
      location.reload();
      return;
    }
    render();
  };

  const reloadThemes = async (showToast = true) => {
    try {
      const payload = await api("/themes");
      themes = payload.themes || [];
      await refreshThemeState();
      if (showToast) toast(t("appearance.reloaded"), "success", 1500);
    } catch (error) {
      toast(error.message, "error");
    }
    render();
  };

  const openDuplicateDialog = (theme) => {
    const idInput = el("input", { type: "text", placeholder: "my-theme", autocomplete: "off" });
    const nameInput = el("input", { type: "text", placeholder: t("appearance.copyNamePlaceholder"), autocomplete: "off" });
    const content = el(
      "div",
      { class: "col", style: { gap: "12px", minWidth: "min(460px, 78vw)" } },
      el(
        "label",
        { class: "field" },
        el("span", {}, t("appearance.copyIdLabel")),
        idInput,
        el("span", { class: "tiny faint" }, t("appearance.copyIdHint")),
      ),
      el("label", { class: "field" }, el("span", {}, t("appearance.copyNameLabel")), nameInput),
    );
    modal({
      title: t("appearance.copyTitle", { name: themeDisplayName(theme, getLocale()) }),
      content,
      actions: [
        { label: t("common.cancel"), class: "ghost" },
        {
          label: t("appearance.copySubmit"),
          class: "primary",
          onClick: async () => {
            const id = idInput.value.trim().toLowerCase();
            if (!THEME_ID_RE.test(id)) {
              toast(t("appearance.invalidId"), "error");
              return false;
            }
            const created = await api("/themes/duplicate", {
              method: "POST",
              body: { from: theme.id, id, name: nameInput.value.trim() },
            });
            toast(t("appearance.copySuccess", { id: created.id }), "success");
            await reloadThemes(false);
            return true;
          },
        },
      ],
    });
  };

  const importFolder = async () => {
    if (!window.desktop?.pickFolder) return;
    const dir = await window.desktop.pickFolder({ title: t("appearance.importTitle") });
    if (!dir) return;
    try {
      const created = await api("/themes/import", { method: "POST", body: { dir } });
      toast(t("appearance.importSuccess", { name: themeDisplayName(created, getLocale()) }), "success");
      await reloadThemes(false);
    } catch (error) {
      toast(error.message, "error", 6000);
    }
  };

  const removeTheme = async (theme) => {
    const ok = await confirmDialog({
      title: t("appearance.removeTitle"),
      message: t("appearance.removeMessage", { name: themeDisplayName(theme, getLocale()) }),
      confirmText: t("appearance.remove"),
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/themes/${encodeURIComponent(theme.id)}`, { method: "DELETE" });
      toast(t("appearance.removeSuccess", { id: theme.id }), "success");
      const payload = await api("/themes");
      themes = payload.themes || [];
      appearance = (await api("/appearance")) || appearance;
      await refreshThemeState();
      render();
    } catch (error) {
      toast(error.message, "error", 6000);
    }
  };

  const isActive = (theme) => {
    if (appearance.mode === "system") {
      return appearance.systemDarkTheme === theme.id || appearance.systemLightTheme === theme.id;
    }
    return appearance.theme === theme.id;
  };

  const themeCard = (theme) =>
    el(
      "div",
      { class: `theme-card ${isActive(theme) ? "active" : ""}` },
      previewBlock(theme),
      el(
        "div",
        { class: "theme-card-main" },
        el(
          "div",
          { class: "row wrap", style: { gap: "6px" } },
          el("b", {}, themeDisplayName(theme, getLocale())),
          badge(theme.source === "builtin" ? t("appearance.sourceBuiltin") : t("appearance.sourceCustom"), theme.source === "builtin" ? "blue" : "green"),
          badge(schemeLabel(theme.colorScheme), theme.colorScheme === "dark" ? "gray" : "warn"),
          isActive(theme) ? badge(t("appearance.activeBadge"), "green") : null,
        ),
        el(
          "div",
          { class: "tiny faint" },
          `${theme.author || ""}${theme.version ? ` · v${theme.version}` : ""}${theme.id ? ` · ${theme.id}` : ""}`,
        ),
        theme.description ? el("div", { class: "tiny muted", style: { lineHeight: "1.6" } }, theme.description) : null,
      ),
      el(
        "div",
        { class: "row wrap theme-card-actions" },
        el(
          "button",
          {
            class: `btn sm ${isActive(theme) && appearance.mode === "manual" ? "" : "primary"}`,
            disabled: isActive(theme) && appearance.mode === "manual",
            onclick: () => saveAppearance({ mode: "manual", theme: theme.id }),
          },
          isActive(theme) && appearance.mode === "manual" ? t("appearance.inUse") : t("appearance.use"),
        ),
        el(
          "button",
          {
            class: "btn sm ghost",
            title: t("appearance.openFolder"),
            onclick: async () => {
              try {
                await api("/themes/open", { method: "POST", body: { id: theme.id } });
              } catch (error) {
                toast(error.message, "error");
              }
            },
          },
          t("appearance.openFolder"),
        ),
        el(
          "button",
          { class: "btn sm ghost", onclick: () => openDuplicateDialog(theme) },
          t("appearance.duplicate"),
        ),
        theme.source === "custom"
          ? el("button", { class: "btn sm ghost danger", onclick: () => removeTheme(theme) }, t("appearance.remove"))
          : null,
      ),
    );

  function render() {
    clear(body);
    const locale = getLocale();

    /* 语言 */
    const languageSelect = el(
      "select",
      { onchange: (event) => saveAppearance({ language: event.target.value }, { reload: true }) },
      ...LANGUAGE_OPTIONS.map((option) =>
        el(
          "option",
          { value: option.code, selected: (appearance.language || "auto") === option.code },
          option.code === "auto" ? t(option.labelKey) : option.native,
        ),
      ),
    );
    const languageCard = el(
      "div",
      { class: "card settings-card" },
      cardHead(t("appearance.languageTitle"), t("appearance.languageHint"), badge(locale, "gray")),
      el(
        "div",
        { class: "form-grid" },
        el(
          "div",
          { class: "settings-grid" },
          el("label", { class: "field" }, el("span", {}, t("appearance.languageLabel")), languageSelect),
        ),
        el("div", { class: "tiny faint settings-note" }, t("appearance.languageAutoHint", { locale })),
      ),
    );

    /* 主题模式 */
    const modeSelect = el(
      "select",
      { onchange: (event) => saveAppearance({ mode: event.target.value }) },
      el("option", { value: "manual", selected: appearance.mode !== "system" }, t("appearance.modeManual")),
      el("option", { value: "system", selected: appearance.mode === "system" }, t("appearance.modeSystem")),
    );
    const themeSelect = el(
      "select",
      { onchange: (event) => saveAppearance({ theme: event.target.value }) },
      ...themes.map((theme) =>
        el(
          "option",
          { value: theme.id, selected: appearance.theme === theme.id },
          `${themeDisplayName(theme, locale)} · ${schemeLabel(theme.colorScheme)}`,
        ),
      ),
    );
    const slotSelect = (key, value) =>
      el(
        "select",
        { onchange: (event) => saveAppearance({ [key]: event.target.value }) },
        ...themes.map((theme) =>
          el(
            "option",
            { value: theme.id, selected: value === theme.id },
            `${themeDisplayName(theme, locale)} · ${schemeLabel(theme.colorScheme)}`,
          ),
        ),
      );
    const isSystem = appearance.mode === "system";
    const modeCard = el(
      "div",
      { class: "card settings-card" },
      cardHead(
        t("appearance.themeModeTitle"),
        t("appearance.modeHint"),
        badge(isSystem ? t("appearance.modeSystem") : t("appearance.modeManual"), isSystem ? "blue" : "gray"),
      ),
      el(
        "div",
        { class: "form-grid" },
        el(
          "div",
          { class: "settings-grid" },
          el(
            "label",
            { class: `field${isSystem ? " settings-span-2" : ""}` },
            el("span", {}, t("appearance.modeLabel")),
            modeSelect,
          ),
          ...(!isSystem
            ? [
                el(
                  "label",
                  { class: "field" },
                  el("span", {}, t("appearance.currentThemeLabel")),
                  themeSelect,
                  el("span", { class: "tiny faint" }, t("appearance.currentThemeHint")),
                ),
              ]
            : [
                el(
                  "label",
                  { class: "field" },
                  el("span", {}, t("appearance.systemDarkTheme")),
                  slotSelect("systemDarkTheme", appearance.systemDarkTheme),
                ),
                el(
                  "label",
                  { class: "field" },
                  el("span", {}, t("appearance.systemLightTheme")),
                  slotSelect("systemLightTheme", appearance.systemLightTheme),
                ),
              ]),
        ),
      ),
    );

    /* 主题库 */
    const libraryCard = el(
      "div",
      { class: "card settings-card" },
      cardHead(
        t("appearance.libraryTitle"),
        t("appearance.libraryHint"),
        el(
          "div",
          { class: "row wrap" },
          window.desktop?.pickFolder
            ? el("button", { class: "btn ghost", onclick: importFolder }, t("appearance.importFolder"))
            : null,
          el("button", { class: "btn ghost", onclick: () => reloadThemes(true) }, t("appearance.reload")),
        ),
      ),
      el("div", { class: "theme-grid" }, themes.map((theme) => themeCard(theme))),
    );

    /* 编写说明 */
    const tipsCard = el(
      "div",
      { class: "card settings-card" },
      cardHead(t("appearance.tipsTitle")),
      el(
        "div",
        { class: "tiny muted tips-list" },
        el("div", {}, `1. ${t("appearance.tipsStep1")}`),
        el("div", {}, `2. ${t("appearance.tipsStep2")}`),
        el("div", {}, `3. ${t("appearance.tipsStep3")}`),
        el("div", { class: "faint", style: { marginTop: "6px" } }, t("appearance.tipsNote")),
      ),
    );

    body.appendChild(
      el(
        "div",
        { class: "settings-page" },
        languageCard,
        modeCard,
        libraryCard,
        tipsCard,
      ),
    );
  }

  render();

  /* 热重载：轮询主题文件 mtime，变化时自动刷新主题列表 */
  const snapshotOf = (list) => list.map((item) => `${item.id}:${item.mtime}`).join("|");
  let lastSnapshot = snapshotOf(themes) || themeMtimeSnapshot();
  let polling = false;
  const checkThemeFiles = async () => {
    if (polling || document.querySelector(".modal-mask")) return;
    polling = true;
    try {
      const payload = await api("/themes");
      const nextList = payload.themes || [];
      const next = snapshotOf(nextList);
      if (next !== lastSnapshot) {
        lastSnapshot = next;
        themes = nextList;
        await refreshThemeState();
        const refreshedAppearance = await api("/appearance");
        appearance = refreshedAppearance || appearance;
        themes = getThemeState().themes || themes;
        render();
      }
    } catch {
      /* 忽略轮询失败 */
    } finally {
      polling = false;
    }
  };
  const timer = setInterval(checkThemeFiles, 3000);
  window.addEventListener("focus", checkThemeFiles);
  ctx.onCleanup(() => {
    clearInterval(timer);
    window.removeEventListener("focus", checkThemeFiles);
  });
}
