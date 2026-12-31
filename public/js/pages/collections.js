import { api } from "../api.js";
import { t } from "../i18n.js";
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
  dynamic: {
    get label() {
      return t("collections.metaDynamicLabel");
    },
    get desc() {
      return t("collections.metaDynamicDesc");
    },
  },
  changelog: {
    get label() {
      return t("collections.metaChangelogLabel");
    },
    get desc() {
      return t("collections.metaChangelogDesc");
    },
  },
  spec: {
    get label() {
      return t("collections.metaSpecLabel");
    },
    get desc() {
      return t("collections.metaSpecDesc");
    },
  },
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

function toTimeInput(value) {
  if (typeof value !== "string") return "";
  const match = value.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match) return "";
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return "";
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

async function load(ctx, view) {
  const body = document.getElementById("colBody");
  body.replaceChildren(loadingState(t("collections.loading")));
  const result = await api(`/collections/${state.active}`);
  state.items = result.items;
  clear(body);

  if (!state.items.length) {
    body.appendChild(emptyState(t("collections.empty")));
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
        el("th", {}, t("collections.colContent")),
        el("th", {}, t("collections.colFields")),
        el("th", {}, t("collections.colTime")),
        el("th", { class: "right" }, t("collections.colActions")),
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
            el("button", { class: "btn xs", onclick: () => openEditor(ctx, view, item) }, t("collections.edit")),
            el(
              "button",
              {
                class: "btn xs danger",
                onclick: async () => {
                  const ok = await confirmDialog({
                    title: t("collections.deleteTitle"),
                    message: t("collections.deleteMessage", { path: item.shortPath }),
                    confirmText: t("collections.delete"),
                    danger: true,
                  });
                  if (!ok) return;
                  await api(`/collections/${state.active}`, {
                    method: "DELETE",
                    query: { path: item.relPath },
                  });
                  toast(t("collections.deleted"), "success");
                  load(ctx, view);
                },
              },
              t("collections.delete"),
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
    controls.time = el("input", { type: "time", value: toTimeInput(data?.time), step: 60 });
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
  const legacyTimeField =
    state.active === "changelog" &&
    data.time !== undefined &&
    data.time !== null &&
    data.time !== "" &&
    !toTimeInput(data.time);
  let timeTouched = false;
  controls.time?.addEventListener("input", () => {
    timeTouched = true;
  });
  const contentArea = el("textarea", {
    rows: 14,
    class: "mono",
    style: { fontSize: "13px", lineHeight: "1.7" },
  });
  contentArea.value = item?.content || "";
  const fileNameInput = el("input", {
    type: "text",
    value: item?.shortPath || "",
    placeholder:
      state.active === "changelog"
        ? t("collections.fileNamePlaceholderChangelog")
        : t("collections.fileNamePlaceholder"),
  });

  const rows = [];
  if (state.active === "dynamic") {
    rows.push(field(t("collections.fieldPublished"), controls.published, { required: true }));
    rows.push(
      el(
        "div",
        { class: "row wrap", style: { gap: "16px" } },
        field(t("collections.fieldLocation"), controls.location),
        el("label", { class: "chk-row" }, controls.pinned, t("collections.pinned")),
      ),
    );
  } else if (state.active === "changelog") {
    rows.push(
      el(
        "div",
        { class: "form-row" },
        field(t("collections.fieldVersion"), controls.version, { required: true }),
        field(t("collections.fieldDate"), controls.date, { required: true }),
      ),
    );
    rows.push(
      el(
        "div",
        { class: "form-row" },
        field(t("collections.fieldType"), controls.type, { required: true }),
        field(
          t("collections.fieldTime"),
          controls.time,
          legacyTimeField ? { hint: t("collections.legacyTimeHint", { value: String(data.time) }) } : undefined,
        ),
      ),
    );
    rows.push(field(t("collections.fieldDescription"), controls.description, { required: true }));
  }
  if (isNew) rows.push(field(t("collections.fieldFileName"), fileNameInput));

  rows.push(field(t("collections.fieldBody"), contentArea));

  modal({
    title: t(isNew ? "collections.newTitle" : "collections.editTitle", { name: META[state.active].label }),
    wide: true,
    content: el("div", { class: "form-grid" }, rows),
    actions: [
      { label: t("collections.cancel"), class: "ghost" },
      {
        label: t("collections.save"),
        class: "primary",
        onClick: async () => {
          const payload = {};
          for (const [key, control] of Object.entries(controls)) {
            if (state.active === "changelog" && key === "time" && !control.value && legacyTimeField && !timeTouched) {
              // 旧数据不是 HH:MM 格式（如被解析为 750），未重新选择时间前保留原值
              payload.time = data.time;
              continue;
            }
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
            toast(t("collections.saved"), "success");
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
            toast(t("collections.folderOpened"), "success");
          },
        },
        t("collections.openFolder"),
      ),
      el("button", { class: "btn primary", onclick: () => openEditor(ctx, view) }, t("collections.newButton")),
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
