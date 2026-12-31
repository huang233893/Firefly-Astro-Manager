import { api } from "../api.js";
import {
  el,
  clear,
  badge,
  fmtBytes,
  toast,
  confirmDialog,
  loadingState,
  emptyState,
  copyText,
  debounce,
} from "../ui.js";
import { t } from "../i18n.js";

const state = { scope: "all", keyword: "", items: [] };

function fileUrl(relPath) {
  return `/api/media/file?path=${encodeURIComponent(relPath)}`;
}

async function load(view, ctx) {
  const grid = document.getElementById("mediaGrid");
  const summary = document.getElementById("mediaSummary");
  grid.replaceChildren(loadingState(t("media.scanning")));
  const result = await api("/media", { query: { scope: state.scope } });
  state.items = result.items;
  summary.textContent = t("media.summary", { count: result.total, size: result.sizeLabel });
  render(view, ctx);
}

function render(view, ctx) {
  const grid = document.getElementById("mediaGrid");
  clear(grid);
  const keyword = state.keyword.toLowerCase();
  const items = state.items.filter(
    (item) => !keyword || item.name.toLowerCase().includes(keyword) || item.relPath.toLowerCase().includes(keyword),
  );
  if (!items.length) {
    grid.appendChild(emptyState(t("media.empty")));
    return;
  }
  grid.appendChild(
    el(
      "div",
      { class: "media-grid" },
      items.map((item) =>
        el(
          "div",
          { class: "media-card" },
          el(
            "div",
            { class: "media-thumb" },
            el("img", { src: fileUrl(item.relPath), loading: "lazy", alt: item.name }),
          ),
          el(
            "div",
            { class: "media-meta" },
            el("b", { class: "truncate", title: item.name }, item.name),
            el(
              "div",
              { class: "row" },
              badge(item.scope === "public" ? "public" : "assets", item.scope === "public" ? "blue" : "green"),
              el("span", {}, fmtBytes(item.size)),
              el("span", { class: item.usages ? "" : "faint" }, t("media.usages", { count: item.usages })),
            ),
          ),
          el(
            "div",
            { class: "media-actions" },
            el(
              "button",
              {
                class: "btn xs",
                onclick: () => copyText(item.scope === "public" ? `![](${item.url})` : `![](${item.relPath})`),
                title: t("media.copyMarkdownTitle"),
              },
              "Markdown",
            ),
            el("button", { class: "btn xs ghost", onclick: () => copyText(item.relPath) }, t("media.pathButton")),
            el(
              "button",
              {
                class: "btn xs danger",
                onclick: async () => {
                  const ok = await confirmDialog({
                    title: t("media.deleteTitle"),
                    message: item.usages
                      ? t("media.deleteConfirmWithUsage", { path: item.relPath, count: item.usages })
                      : t("media.deleteConfirm", { path: item.relPath }),
                    confirmText: t("media.delete"),
                    danger: true,
                  });
                  if (!ok) return;
                  try {
                    await api("/media", {
                      method: "DELETE",
                      body: { relPath: item.relPath, force: true },
                    });
                    toast(t("media.deleted"), "success");
                    load(view, ctx);
                  } catch (error) {
                    toast(error.message, "error");
                  }
                },
              },
              t("media.delete"),
            ),
          ),
        ),
      ),
    ),
  );
}

async function uploadFiles(files, view, ctx) {
  if (!files.length) return;
  let success = 0;
  for (const file of files) {
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error(t("media.readFileFailed")));
        reader.readAsDataURL(file);
      });
      const result = await api("/media/upload", {
        method: "POST",
        body: { fileName: file.name, dataUrl },
      });
      success += 1;
      toast(t("media.uploaded", { url: result.url }), "success", 4000);
    } catch (error) {
      toast(t("media.uploadError", { name: file.name, message: error.message }), "error", 5000);
    }
  }
  if (success) await load(view, ctx);
}

export async function mount(view, ctx) {
  const fileInput = el("input", { type: "file", accept: "image/*", multiple: true, style: { display: "none" } });
  fileInput.addEventListener("change", async () => {
    await uploadFiles([...fileInput.files], view, ctx);
    fileInput.value = "";
  });

  const search = el("input", { type: "text", placeholder: t("media.searchPlaceholder") });
  search.addEventListener(
    "input",
    debounce(() => {
      state.keyword = search.value.trim();
      render(view, ctx);
    }, 180),
  );

  const scopeSelect = el(
    "select",
    {
      onchange: (event) => {
        state.scope = event.target.value;
        load(view, ctx);
      },
    },
    el("option", { value: "all" }, t("media.allScopes")),
    el("option", { value: "public" }, "public"),
    el("option", { value: "assets" }, "src/assets"),
  );

  view.appendChild(
    el(
      "div",
      { class: "toolbar" },
      el("div", { class: "search" }, search),
      scopeSelect,
      el("span", { class: "small faint", id: "mediaSummary" }, ""),
      el("div", { class: "spacer" }),
      el(
        "button",
        {
          class: "btn ghost",
          onclick: async () => {
            await api("/open-folder", { method: "POST", body: { path: "public" } });
          },
        },
        t("media.openPublic"),
      ),
      el("button", { class: "btn primary", onclick: () => fileInput.click() }, t("media.uploadButton")),
      fileInput,
    ),
  );
  view.appendChild(el("div", { id: "mediaGrid" }));
  view.appendChild(
    el(
      "div",
      { class: "hint-box", style: { marginTop: "14px" } },
      t("media.hint"),
    ),
  );
  await load(view, ctx);
}
