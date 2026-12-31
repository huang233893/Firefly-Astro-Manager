import { api } from "../api.js";
import {
  el,
  clear,
  badge,
  fmtDate,
  toast,
  modal,
  confirmDialog,
  loadingState,
  emptyState,
  field,
  tabs,
} from "../ui.js";

const state = {
  active: "dynamic",
  items: [],
};

const META = {
  dynamic: { label: "说说（动态）", desc: "src/content/dynamic，一句话动态、碎碎念" },
  changelog: { label: "更新日志", desc: "src/content/changelog，站点版本更新记录" },
  spec: { label: "固定页面", desc: "src/content/spec，关于页 / 友链页等正文" },
};

function toLocalInput(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}:${pad(date.getSeconds())}`;
}

async function load(ctx, view) {
  const body = document.getElementById("colBody");
  body.replaceChildren(loadingState("加载中…"));
  const result = await api(`/collections/${state.active}`);
  state.items = result.items;
  clear(body);

  if (!state.items.length) {
    body.appendChild(emptyState("暂无内容，点击右上角新建"));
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
        el("th", {}, "内容"),
        el("th", {}, "字段"),
        el("th", {}, "时间"),
        el("th", { class: "right" }, "操作"),
      ),
    ),
    el(
      "tbody",
      {},
      state.items.map((item) =>
        el(
          "tr",
          {},
          el(
            "td",
            {},
            el(
              "div",
              { class: "title-cell" },
              el("b", {}, item.title),
              el("span", { class: "tiny faint mono truncate" }, item.shortPath),
            ),
          ),
          el(
            "td",
            {},
            el(
              "div",
              { class: "taglist" },
              ...Object.entries(item.data || {})
                .filter(([key]) => !["published", "date"].includes(key))
                .slice(0, 4)
                .map(([key, value]) => badge(`${key}: ${String(value).slice(0, 18)}`, "gray")),
            ),
          ),
          el("td", { class: "small muted" }, fmtDate(item.data?.published || item.data?.date || item.mtime)),
          el(
            "td",
            { class: "actions" },
            el("button", { class: "btn xs", onclick: () => openEditor(ctx, view, item) }, "编辑"),
            el(
              "button",
              {
                class: "btn xs danger",
                onclick: async () => {
                  const ok = await confirmDialog({
                    title: "删除内容",
                    message: `确定删除 ${item.shortPath} 吗？此操作直接删除文件（可先用备份恢复）。`,
                    confirmText: "删除",
                    danger: true,
                  });
                  if (!ok) return;
                  await api(`/collections/${state.active}`, {
                    method: "DELETE",
                    query: { path: item.relPath },
                  });
                  toast("已删除", "success");
                  load(ctx, view);
                },
              },
              "删除",
            ),
          ),
        ),
      ),
    ),
  );
  body.appendChild(el("div", { class: "table-wrap" }, table));
}

function buildFields(name, data) {
  const controls = {};
  if (name === "dynamic") {
    controls.published = el("input", { type: "datetime-local", value: toLocalInput(data?.published) || "" });
    controls.location = el("input", { type: "text", value: data?.location || "" });
    controls.pinned = el("input", { type: "checkbox", checked: Boolean(data?.pinned) });
  } else if (name === "changelog") {
    controls.version = el("input", { type: "text", value: data?.version || "" });
    controls.date = el("input", { type: "datetime-local", value: toLocalInput(data?.date) });
    controls.time = el("input", { type: "text", value: data?.time || "", placeholder: "可选，例如 12:30" });
    controls.type = el(
      "select",
      {},
      ["feature", "improvement", "fix", "removal"].map((type) =>
        el("option", { value: type, selected: data?.type === type }, type),
      ),
    );
    controls.description = el("input", { type: "text", value: data?.description || "" });
  }
  return controls;
}

function openEditor(ctx, view, item) {
  const isNew = !item;
  const data = item?.data || {};
  const controls = buildFields(state.active, data);
  const contentArea = el("textarea", {
    rows: 14,
    class: "mono",
    style: { fontSize: "13px", lineHeight: "1.7" },
  });
  contentArea.value = item?.content || "";
  const fileNameInput = el("input", {
    type: "text",
    value: item?.shortPath || "",
    placeholder: state.active === "changelog" ? "例如 v210.md" : "留空自动按时间命名",
  });

  const rows = [];
  if (state.active === "dynamic") {
    rows.push(field("发布时间 published", controls.published, { required: true }));
    rows.push(
      el(
        "div",
        { class: "row wrap", style: { gap: "16px" } },
        field("地点 location", controls.location),
        el("label", { class: "chk-row" }, controls.pinned, "置顶"),
      ),
    );
  } else if (state.active === "changelog") {
    rows.push(
      el(
        "div",
        { class: "form-row" },
        field("版本 version", controls.version, { required: true }),
        field("日期 date", controls.date, { required: true }),
      ),
    );
    rows.push(
      el(
        "div",
        { class: "form-row" },
        field("类型 type", controls.type, { required: true }),
        field("时间 time", controls.time),
      ),
    );
    rows.push(field("说明 description", controls.description, { required: true }));
  }
  if (isNew) rows.push(field("文件名", fileNameInput));

  rows.push(field("正文（Markdown）", contentArea));

  modal({
    title: `${isNew ? "新建" : "编辑"}${META[state.active].label}`,
    wide: true,
    content: el("div", { class: "form-grid" }, rows),
    actions: [
      { label: "取消", class: "ghost" },
      {
        label: "保存",
        class: "primary",
        onClick: async () => {
          const payload = {};
          for (const [key, control] of Object.entries(controls)) {
            payload[key] = control.type === "checkbox" ? control.checked : control.value;
          }
          if (state.active === "spec") {
            payload.content = contentArea.value;
          }
          try {
            if (isNew) {
              await api(`/collections/${state.active}`, {
                method: "POST",
                body: {
                  data: payload,
                  content: contentArea.value,
                  fileName: fileNameInput.value.trim() || undefined,
                },
              });
            } else {
              await api(`/collections/${state.active}`, {
                method: "PUT",
                body: { relPath: item.relPath, data: payload, content: contentArea.value },
              });
            }
            toast("已保存", "success");
            load(ctx, view);
          } catch (error) {
            toast(error.message, "error", 5000);
            return false;
          }
          return true;
        },
      },
    ],
  });
}

export async function mount(view, ctx) {
  view.appendChild(
    el(
      "div",
      { class: "toolbar" },
      el("div", { class: "small muted" }, META[state.active].desc),
      el("div", { class: "spacer" }),
      el(
        "button",
        {
          class: "btn ghost",
          onclick: async () => {
            await api("/open-folder", {
              method: "POST",
              body: { path: `src/content/${state.active}` },
            });
            toast("已打开文件夹", "success");
          },
        },
        "打开目录",
      ),
      el("button", { class: "btn primary", onclick: () => openEditor(ctx, view) }, "＋ 新建"),
    ),
  );

  const body = el("div", { id: "colBody" });
  const tabBar = tabs(
    Object.entries(META).map(([key, value]) => ({ key, label: value.label })),
    state.active,
    (key) => {
      state.active = key;
      const bar = document.querySelector(".tabs");
      [...bar.children].forEach((child) => child.classList.toggle("active", child.textContent === META[key].label));
      const desc = document.querySelector(".toolbar .small");
      if (desc) desc.textContent = META[key].desc;
      load(ctx, view);
    },
  );
  view.insertBefore(tabBar, view.firstChild);
  view.appendChild(body);
  await load(ctx, view);
}
