import { api } from "./api.js";
import { el, clear, toast, loadingState } from "./ui.js";
import { t } from "./i18n.js";

/** 首次启动引导：自动发现 + 手动选择博客根目录 */
export function showOnboarding() {
  const app = document.querySelector(".app");
  if (app) app.style.display = "none";
  document.getElementById("onboarding")?.remove();

  const root = el("div", { id: "onboarding", class: "onboarding" });
  const candidatesBox = el("div", { class: "ob-list" });
  const pathInput = el("input", {
    type: "text",
    class: "ob-input",
    placeholder: t("onboarding.pathPlaceholder"),
  });
  const status = el("div", { class: "tiny faint", style: { minHeight: "18px" } });

  const choose = async (dir, button) => {
    if (!dir) return;
    if (button) button.disabled = true;
    try {
      await api("/settings", { method: "PUT", body: { blogRoot: dir } });
      toast(t("onboarding.savedRedirect"), "success", 1500);
      location.hash = "#/dashboard";
      location.reload();
    } catch (error) {
      toast(error.message, "error", 5000);
      if (button) button.disabled = false;
    }
  };

  const renderCandidates = (items) => {
    clear(candidatesBox);
    if (!items.length) {
      candidatesBox.appendChild(
        el("div", { class: "empty" }, t("onboarding.noCandidates")),
      );
      return;
    }
    for (const item of items) {
      candidatesBox.appendChild(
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
              item.features?.includes("Firefly") ? el("span", { class: "badge green" }, t("onboarding.recommended")) : null,
            ),
            el("div", { class: "tiny faint mono" }, item.path),
            el("div", { class: "tiny faint" }, (item.features || []).join(" · ") || t("onboarding.astroBlog")),
          ),
          el(
            "button",
            { class: "btn primary sm", onclick: (event) => choose(item.path, event.currentTarget) },
            t("onboarding.useThisBlog"),
          ),
        ),
      );
    }
  };

  const scan = async (button) => {
    if (button) button.disabled = true;
    clear(candidatesBox);
    candidatesBox.appendChild(loadingState(t("onboarding.scanning")));
    try {
      const result = await api("/discover");
      renderCandidates(result.items || []);
      if (button) button.textContent = t("onboarding.rescan");
    } catch (error) {
      clear(candidatesBox);
      candidatesBox.appendChild(el("div", { class: "err-box" }, error.message));
    } finally {
      if (button) button.disabled = false;
    }
  };

  const pick = async () => {
    if (!window.desktop?.pickFolder) {
      status.textContent = t("onboarding.browserModeHint");
      pathInput.focus();
      return;
    }
    const dir = await window.desktop.pickFolder({
      title: t("onboarding.pickFolderTitle"),
      defaultPath: pathInput.value.trim() || undefined,
    });
    if (dir) {
      pathInput.value = dir;
      status.textContent = "";
    }
  };

  const confirmManual = async (button) => {
    const dir = pathInput.value.trim();
    if (!dir) {
      toast(t("onboarding.dirRequired"), "error");
      return;
    }
    await choose(dir, button);
  };

  const scanButton = el("button", { class: "btn primary", onclick: (event) => scan(event.currentTarget) }, t("onboarding.startScan"));
  const browseButton = el(
    "button",
    { class: "btn ghost", onclick: pick },
    window.desktop?.pickFolder ? t("onboarding.browse") : t("onboarding.browseDesktopOnly"),
  );

  root.appendChild(
    el(
      "div",
      { class: "ob-card" },
      el(
        "div",
        { class: "ob-head" },
        el("div", { class: "brand-mark lg" }, "F"),
        el(
          "div",
          {},
          el("h1", {}, t("onboarding.title")),
          el("p", { class: "muted" }, t("onboarding.subtitle")),
        ),
      ),
      el(
        "div",
        { class: "ob-section" },
        el(
          "div",
          { class: "row" },
          el("h2", {}, t("onboarding.autoDiscover")),
          el("div", { class: "spacer" }),
          scanButton,
        ),
        el("div", { class: "tiny faint", style: { marginBottom: "8px" } }, t("onboarding.autoDiscoverHint")),
        candidatesBox,
      ),
      el(
        "div",
        { class: "ob-section" },
        el("h2", {}, t("onboarding.manual")),
        el(
          "div",
          { class: "row", style: { marginTop: "8px" } },
          pathInput,
          browseButton,
          el("button", { class: "btn primary", onclick: (event) => confirmManual(event.currentTarget) }, t("onboarding.validateAndUse")),
        ),
        status,
      ),
      el(
        "div",
        { class: "tiny faint", style: { marginTop: "6px" } },
        t("onboarding.footHint"),
      ),
    ),
  );

  document.body.appendChild(root);
  scan(scanButton);
}
