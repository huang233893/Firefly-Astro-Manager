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

const state = { scope: "all", keyword: "", items: [] };

function fileUrl(relPath) {
  return `/api/media/file?path=${encodeURIComponent(relPath)}`;
}

async function load(view, ctx) {
  const grid = document.getElementById("mediaGrid");
  const summary = document.getElementById("mediaSummary");
  grid.replaceChildren(loadingState("扫描图片…"));
  const result = await api("/media", { query: { scope: state.scope } });
  state.items = result.items;
  summary.textContent = `共 ${result.total} 张图片 · ${result.sizeLabel}`;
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
    grid.appendChild(emptyState("没有匹配的图片"));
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
              el("span", { class: item.usages ? "" : "faint" }, `引用 ${item.usages}`),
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
                title: "复制 Markdown 图片语法",
              },
              "Markdown",
            ),
            el("button", { class: "btn xs ghost", onclick: () => copyText(item.relPath) }, "路径"),
            el(
              "button",
              {
                class: "btn xs danger",
                onclick: async () => {
                  const ok = await confirmDialog({
                    title: "删除图片",
                    message: `删除 ${item.relPath}？${item.usages ? `该图片仍被 ${item.usages} 处内容引用。` : ""}`,
                    confirmText: "删除",
                    danger: true,
                  });
                  if (!ok) return;
                  try {
                    await api("/media", {
                      method: "DELETE",
                      body: { relPath: item.relPath, force: true },
                    });
                    toast("已删除", "success");
                    load(view, ctx);
                  } catch (error) {
                    toast(error.message, "error");
                  }
                },
              },
              "删除",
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
        reader.onerror = () => reject(new Error("读取文件失败"));
        reader.readAsDataURL(file);
      });
      const result = await api("/media/upload", {
        method: "POST",
        body: { fileName: file.name, dataUrl },
      });
      success += 1;
      toast(`已上传 ${result.url}`, "success", 4000);
    } catch (error) {
      toast(`${file.name}：${error.message}`, "error", 5000);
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

  const search = el("input", { type: "text", placeholder: "按文件名或路径搜索…" });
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
    el("option", { value: "all" }, "全部范围"),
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
        "打开 public",
      ),
      el("button", { class: "btn primary", onclick: () => fileInput.click() }, "上传图片"),
      fileInput,
    ),
  );
  view.appendChild(el("div", { id: "mediaGrid" }));
  view.appendChild(
    el(
      "div",
      { class: "hint-box", style: { marginTop: "14px" } },
      "上传的图片默认写入 public/uploads/YYYY/MM，返回可直接粘贴到文章的 Markdown 链接。单张图片不超过 15MB。引用计数来自 posts / dynamic / spec 里对该文件名的出现次数。",
    ),
  );
  await load(view, ctx);
}
