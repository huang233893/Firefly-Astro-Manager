import { api } from "./api.js";
import { el, clear, toast, loadingState } from "./ui.js";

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
    placeholder: "例如 D:\\Astroblogtest",
  });
  const status = el("div", { class: "tiny faint", style: { minHeight: "18px" } });

  const choose = async (dir, button) => {
    if (!dir) return;
    if (button) button.disabled = true;
    try {
      await api("/settings", { method: "PUT", body: { blogRoot: dir } });
      toast("博客目录已保存，正在进入面板…", "success", 1500);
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
        el("div", { class: "empty" }, "没有自动扫描到 Astro 博客，请用下方「手动选择」指定目录"),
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
              item.features?.includes("Firefly") ? el("span", { class: "badge green" }, "Firefly 推荐") : null,
            ),
            el("div", { class: "tiny faint mono" }, item.path),
            el("div", { class: "tiny faint" }, (item.features || []).join(" · ") || "Astro 博客"),
          ),
          el(
            "button",
            { class: "btn primary sm", onclick: (event) => choose(item.path, event.currentTarget) },
            "使用此博客",
          ),
        ),
      );
    }
  };

  const scan = async (button) => {
    if (button) button.disabled = true;
    clear(candidatesBox);
    candidatesBox.appendChild(loadingState("正在扫描本机磁盘，查找 Astro 博客…"));
    try {
      const result = await api("/discover");
      renderCandidates(result.items || []);
      if (button) button.textContent = "重新扫描";
    } catch (error) {
      clear(candidatesBox);
      candidatesBox.appendChild(el("div", { class: "err-box" }, error.message));
    } finally {
      if (button) button.disabled = false;
    }
  };

  const pick = async () => {
    if (!window.desktop?.pickFolder) {
      status.textContent = "当前是浏览器模式，请直接粘贴博客目录路径";
      pathInput.focus();
      return;
    }
    const dir = await window.desktop.pickFolder({
      title: "选择 Astro 博客根目录",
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
      toast("请先填写或选择博客目录", "error");
      return;
    }
    await choose(dir, button);
  };

  const scanButton = el("button", { class: "btn primary", onclick: (event) => scan(event.currentTarget) }, "开始扫描");
  const browseButton = el(
    "button",
    { class: "btn ghost", onclick: pick },
    window.desktop?.pickFolder ? "浏览文件夹…" : "浏览（仅桌面版）",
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
          el("h1", {}, "欢迎使用 Firefly Astro Manager"),
          el("p", { class: "muted" }, "还没有关联博客。先扫描本机，或手动指定一个 Astro 博客根目录。"),
        ),
      ),
      el(
        "div",
        { class: "ob-section" },
        el(
          "div",
          { class: "row" },
          el("h2", {}, "自动发现"),
          el("div", { class: "spacer" }),
          scanButton,
        ),
        el("div", { class: "tiny faint", style: { marginBottom: "8px" } }, "扫描各磁盘一级目录与桌面/文档/项目目录，识别包含 astro.config 与 src/content 的博客。"),
        candidatesBox,
      ),
      el(
        "div",
        { class: "ob-section" },
        el("h2", {}, "手动选择"),
        el(
          "div",
          { class: "row", style: { marginTop: "8px" } },
          pathInput,
          browseButton,
          el("button", { class: "btn primary", onclick: (event) => confirmManual(event.currentTarget) }, "验证并使用"),
        ),
        status,
      ),
      el(
        "div",
        { class: "tiny faint", style: { marginTop: "6px" } },
        "所有文章、配置与备份都直接读写本地博客目录，不会上传到任何服务器。之后可以在「设置」里随时更换博客。",
      ),
    ),
  );

  document.body.appendChild(root);
  scan(scanButton);
}
