import { api } from "../api.js";
import { t } from "../i18n.js";
import {
  el,
  clear,
  toast,
  badge,
  loadingState,
  emptyState,
  confirmDialog,
  modal,
  field,
  chipsInput,
  debounce,
  copyText,
} from "../ui.js";

const FILE = "friendsConfig.ts";
const EXPORT = "friendsConfig";
const PAGE_EXPORT = "friendsPageConfig";
const SPEC_PATH = "src/content/spec/friends.mdx";
const FIELDS = ["title", "imgurl", "desc", "siteurl", "tags", "weight", "enabled"];

const state = {
  items: [],
  pageConfig: null,
  hasFile: true,
  query: "",
  filter: "all",
  tag: "",
  sort: "file",
  canWrite: true,
};

/* ---------------- 数据读写 ---------------- */

async function loadData() {
  try {
    const detail = await api("/configs/one", { query: { file: FILE, export: EXPORT } });
    const value = Array.isArray(detail.tree?.value) ? detail.tree.value : [];
    state.items = value.map((item, index) => ({ index, data: { ...item } }));
    state.hasFile = true;
  } catch (error) {
    state.items = [];
    state.hasFile = error.status !== 404;
  }
  try {
    const page = await api("/configs/one", { query: { file: FILE, export: PAGE_EXPORT } });
    state.pageConfig = page.tree?.value ? { ...page.tree.value } : null;
  } catch {
    state.pageConfig = null;
  }
}

async function writeField(index, key, value) {
  await api("/configs/value", {
    method: "POST",
    body: { file: FILE, exportName: EXPORT, path: [index, key], value },
  });
}

function errorText(error) {
  const detail = error.payload?.detail;
  if (Array.isArray(detail)) {
    return detail.map((item) => `${item.line ? t("friends.errorLinePrefix", { line: item.line }) : ""}${item.message}`).join("\n");
  }
  return error.message;
}

async function writeWhole(index, data) {
  await api("/configs/value", {
    method: "POST",
    body: { file: FILE, exportName: EXPORT, path: [index], value: data },
  });
}

/* ---------------- 头像 ---------------- */

function avatarSrc(imgurl) {
  const url = String(imgurl || "").trim();
  if (!url) return "";
  if (/^(https?:)?\/\//i.test(url)) return url;
  if (url.startsWith("/")) return `/api/media/file?path=${encodeURIComponent(`public${url}`)}`;
  if (url.startsWith("src/assets/")) return `/api/media/file?path=${encodeURIComponent(url)}`;
  return url;
}

function avatar(item) {
  const src = avatarSrc(item.imgurl);
  const fallback = el(
    "div",
    { class: "friend-avatar friend-avatar-fallback" },
    String(item.title || "?").trim().charAt(0) || "?",
  );
  if (!src) return fallback;
  const img = el("img", { class: "friend-avatar", src, loading: "lazy", alt: item.title || "" });
  img.addEventListener("error", () => {
    img.replaceWith(fallback);
  });
  return img;
}

/* ---------------- 申请文本解析 ---------------- */

function parseApplyText(text) {
  const pick = (labels) => {
    for (const label of labels) {
      const re = new RegExp(`${label}\\s*[:：]\\s*([^\\n\\r]+)`, "i");
      const found = String(text || "").match(re);
      if (found) return found[1].trim();
    }
    return "";
  };
  const result = {
    title: pick(["站点名称", "网站名称", "站名", "名称", "名字", "title", "name"]),
    siteurl: pick(["站点地址", "网站地址", "站点链接", "网址", "主页", "链接", "siteurl", "url"]),
    imgurl: pick(["头像地址", "头像", "logo", "图标", "imgurl", "avatar"]),
    desc: pick(["一句话介绍", "站点描述", "描述", "简介", "介绍", "签名", "desc"]),
  };
  if (!result.siteurl || !result.imgurl) {
    const urls = String(text || "").match(/https?:\/\/[^\s，,）)]+/g) || [];
    if (!result.siteurl && urls[0]) result.siteurl = urls[0];
    if (!result.imgurl && urls[1]) result.imgurl = urls[1];
  }
  return result;
}

/* ---------------- 表单 ---------------- */

function friendForm(initial = {}) {
  const values = {
    title: initial.title || "",
    siteurl: initial.siteurl || "",
    imgurl: initial.imgurl || "",
    desc: initial.desc || "",
    tags: Array.isArray(initial.tags) ? [...initial.tags] : ["Blog"],
    weight: Number(initial.weight ?? 10),
    enabled: initial.enabled !== false,
  };

  const titleInput = el("input", { type: "text", value: values.title, placeholder: t("friends.titlePlaceholder") });
  const siteInput = el("input", { type: "text", value: values.siteurl, placeholder: "https://example.com/" });
  const imgInput = el("input", { type: "text", value: values.imgurl, placeholder: "https://example.com/avatar.png" });
  const descInput = el("textarea", { rows: 3, placeholder: t("friends.descPlaceholder") });
  descInput.value = values.desc;
  const weightInput = el("input", { type: "number", value: values.weight });
  const enabledInput = el("input", { type: "checkbox", checked: values.enabled });

  const preview = el("div", { class: "friend-form-preview" });
  const renderPreview = () => {
    clear(preview);
    const src = avatarSrc(imgInput.value);
    if (!src) {
      preview.appendChild(el("div", { class: "friend-avatar friend-avatar-fallback" }, t("friends.avatarPreviewFallback")));
      return;
    }
    const img = el("img", { class: "friend-avatar", src, alt: t("friends.avatarPreviewAlt") });
    img.addEventListener("error", () => {
      clear(preview);
      preview.appendChild(el("div", { class: "friend-avatar friend-avatar-fallback" }, t("friends.avatarInvalidFallback")));
    });
    preview.appendChild(img);
  };
  imgInput.addEventListener("input", debounce(renderPreview, 260));
  renderPreview();

  const tagWrap = chipsInput(values.tags, (next) => {
    values.tags = next;
  }, t("friends.tagsPlaceholder"));

  const pickMedia = async () => {
    try {
      const result = await api("/media", { query: { scope: "all" } });
      const images = (result.items || []).slice(0, 200);
      const grid = el("div", { class: "media-pick-grid" });
      const dialog = modal({
        title: t("friends.pickMediaTitle"),
        wide: true,
        content: images.length
          ? grid
          : emptyState(t("friends.pickMediaEmpty")),
      });
      for (const item of images) {
        grid.appendChild(
          el(
            "button",
            {
              type: "button",
              class: "media-pick-item",
              title: item.relPath,
              onclick: () => {
                imgInput.value = item.url;
                renderPreview();
                dialog.close();
              },
            },
            el("img", { src: `/api/media/file?path=${encodeURIComponent(item.relPath)}`, loading: "lazy", alt: item.name }),
            el("span", {}, item.name),
          ),
        );
      }
    } catch (error) {
      toast(error.message, "error");
    }
  };

  const applyBox = el("div", { class: "col", style: { gap: "6px" } });
  const applyText = el("textarea", { rows: 3, placeholder: t("friends.applyPlaceholder") });
  applyBox.appendChild(
    el("details", {},
      el("summary", { class: "tiny faint", style: { cursor: "pointer", padding: "4px 0" } }, t("friends.applySummary")),
      el("div", { class: "col", style: { gap: "6px", marginTop: "6px" } },
        applyText,
        el("div", { class: "row" },
          el("button", {
            type: "button",
            class: "btn xs",
            onclick: () => {
              const parsed = parseApplyText(applyText.value);
              const filled = [];
              if (parsed.title) {
                titleInput.value = parsed.title;
                filled.push(t("friends.applyFilledName"));
              }
              if (parsed.siteurl) {
                siteInput.value = parsed.siteurl;
                filled.push(t("friends.applyFilledUrl"));
              }
              if (parsed.imgurl) {
                imgInput.value = parsed.imgurl;
                renderPreview();
                filled.push(t("friends.applyFilledAvatar"));
              }
              if (parsed.desc) {
                descInput.value = parsed.desc;
                filled.push(t("friends.labelDesc"));
              }
              toast(filled.length ? t("friends.applyFilled", { fields: filled.join(" / ") }) : t("friends.applyNotFound"), filled.length ? "success" : "warn");
            },
          }, t("friends.applyParseButton")),
          el("span", { class: "tiny faint" }, t("friends.applyHint")),
        ),
      ),
    ),
  );

  const body = el(
    "div",
    { class: "col", style: { gap: "10px" } },
    field(t("friends.labelSiteName"), titleInput, { required: true }),
    field(t("friends.labelSiteUrl"), siteInput, { required: true, hint: t("friends.siteUrlHint") }),
    el("div", { class: "friend-avatar-row" },
      field(t("friends.labelAvatarUrl"), imgInput, { hint: t("friends.avatarUrlHint") }),
      el("div", { class: "friend-avatar-pick" },
        preview,
        el("button", { type: "button", class: "btn sm", onclick: pickMedia }, t("friends.pickMediaButton")),
      ),
    ),
    field(t("friends.labelDesc"), descInput, { hint: t("friends.descHint") }),
    el("div", { class: "row wrap", style: { gap: "10px" } },
      field(t("friends.labelTags"), tagWrap),
      field(t("friends.labelWeight"), weightInput, { hint: t("friends.weightHint") }),
    ),
    el("label", { class: "chk-row" }, enabledInput, t("friends.enabledLabel")),
    applyBox,
  );

  const read = () => {
    const title = titleInput.value.trim();
    const siteurl = siteInput.value.trim();
    if (!title) throw new Error(t("friends.titleRequired"));
    if (!siteurl) throw new Error(t("friends.siteUrlRequired"));
    if (!/^https?:\/\//i.test(siteurl)) throw new Error(t("friends.siteUrlInvalid"));
    return {
      title,
      imgurl: imgInput.value.trim(),
      desc: descInput.value.trim(),
      siteurl,
      tags: values.tags.length ? values.tags : ["Blog"],
      weight: Number(weightInput.value) || 0,
      enabled: enabledInput.checked,
    };
  };

  return { body, read };
}

/* ---------------- 操作 ---------------- */

async function createFriend(rerender) {
  const form = friendForm({});
  modal({
    title: t("friends.addTitle"),
    wide: true,
    content: form.body,
    actions: [
      { label: t("common.cancel"), class: "ghost", onClick: () => {} },
      {
        label: t("friends.add"),
        class: "primary",
        onClick: async () => {
          let value;
          try {
            value = form.read();
          } catch (error) {
            toast(error.message, "error");
            return false;
          }
          try {
            await api("/configs/array/insert", {
              method: "POST",
              body: { file: FILE, exportName: EXPORT, path: [], value },
            });
          } catch (error) {
            throw new Error(errorText(error));
          }
          toast(t("friends.added"), "success");
          await rerender();
        },
      },
    ],
  });
}

async function editFriend(item, rerender) {
  const form = friendForm(item.data);
  modal({
    title: t("friends.editTitle", { name: item.data.title || "" }),
    wide: true,
    content: form.body,
    actions: [
      { label: t("common.cancel"), class: "ghost", onClick: () => {} },
      {
        label: t("friends.save"),
        class: "primary",
        onClick: async () => {
          let next;
          try {
            next = form.read();
          } catch (error) {
            toast(error.message, "error");
            return false;
          }
          const changed = FIELDS.filter(
            (key) =>
              JSON.stringify(item.data[key] ?? null) !== JSON.stringify(next[key] ?? null),
          );
          if (!changed.length) {
            toast(t("friends.noChanges"), "info", 1500);
            return false;
          }
          try {
            // 只写变化的字段，尽量保留该条目的行内注释；字段原本不存在时整条替换
            const missing = changed.filter((key) => !(key in item.data));
            for (const key of changed.filter((k) => k in item.data)) {
              await writeField(item.index, key, next[key]);
            }
            if (missing.length) await writeWhole(item.index, { ...item.data, ...next });
          } catch (error) {
            throw new Error(errorText(error));
          }
          toast(t("friends.updated"), "success");
          await rerender();
        },
      },
    ],
  });
}

async function removeFriend(item, rerender) {
  const ok = await confirmDialog({
    title: t("friends.deleteTitle"),
    message: t("friends.deleteConfirm", { name: item.data.title || t("friends.unnamed") }),
    confirmText: t("friends.delete"),
    danger: true,
  });
  if (!ok) return;
  try {
    await api("/configs/array/remove", {
      method: "POST",
      body: { file: FILE, exportName: EXPORT, path: [], index: item.index },
    });
    toast(t("friends.deleted"), "success");
    await rerender();
  } catch (error) {
    toast(errorText(error), "error", 6000);
  }
}

async function moveFriend(item, delta, rerender) {
  const to = item.index + delta;
  if (to < 0 || to >= state.items.length) return;
  try {
    await api("/configs/array/move", {
      method: "POST",
      body: { file: FILE, exportName: EXPORT, path: [], from: item.index, to },
    });
    await rerender();
  } catch (error) {
    toast(errorText(error), "error", 6000);
  }
}

async function toggleFriend(item, enabled, rerender) {
  try {
    await writeField(item.index, "enabled", enabled);
    item.data.enabled = enabled;
    toast(enabled ? t("friends.enabled") : t("friends.disabled"), "success", 1400);
    await rerender();
  } catch (error) {
    toast(errorText(error), "error", 6000);
  }
}

/* ---------------- 渲染 ---------------- */

function filteredItems() {
  const keywords = state.query.trim().toLowerCase();
  let list = state.items.filter((item) => {
    const data = item.data;
    if (state.filter === "enabled" && data.enabled === false) return false;
    if (state.filter === "disabled" && data.enabled !== false) return false;
    if (state.tag && !(data.tags || []).includes(state.tag)) return false;
    if (!keywords) return true;
    const haystack = [data.title, data.desc, data.siteurl, ...(data.tags || [])].join(" ").toLowerCase();
    return haystack.includes(keywords);
  });
  if (state.sort === "weight") {
    list = [...list].sort((a, b) => Number(b.data.weight || 0) - Number(a.data.weight || 0));
  } else if (state.sort === "title") {
    list = [...list].sort((a, b) => String(a.data.title || "").localeCompare(String(b.data.title || ""), "zh-CN"));
  }
  return list;
}

function allTags() {
  const tags = new Set();
  for (const item of state.items) for (const tag of item.data.tags || []) tags.add(String(tag));
  return [...tags].sort();
}

function renderCard(item, rerender) {
  const data = item.data;
  const enabled = data.enabled !== false;
  const card = el(
    "div",
    { class: `friend-card ${enabled ? "" : "off"}` },
    el(
      "div",
      { class: "friend-card-head" },
      avatar(data),
      el(
        "div",
        { class: "friend-head-main" },
        el("div", { class: "friend-name truncate" }, data.title || t("friends.unnamedSite")),
        el(
          "a",
          {
            class: "friend-url truncate",
            href: /^https?:\/\//i.test(String(data.siteurl || "")) ? data.siteurl : undefined,
            target: "_blank",
            rel: "noreferrer",
            title: data.siteurl || "",
          },
          String(data.siteurl || t("friends.noUrl")).replace(/^https?:\/\//i, ""),
        ),
      ),
      state.canWrite
        ? el("label", { class: "chk-row", title: enabled ? t("friends.clickToDisable") : t("friends.clickToEnable") },
            el("input", {
              type: "checkbox",
              checked: enabled,
              onchange: (event) => toggleFriend(item, event.target.checked, rerender),
            }),
          )
        : badge(enabled ? t("friends.enabled") : t("friends.disabled"), enabled ? "green" : "gray"),
    ),
    data.desc ? el("div", { class: "friend-desc" }, data.desc) : el("div", { class: "tiny faint" }, t("friends.noDesc")),
    el(
      "div",
      { class: "friend-tags" },
      (data.tags || []).map((tag) => badge(String(tag), "blue")),
      el("span", { class: "friend-weight" }, t("friends.weightValue", { weight: data.weight ?? "-" })),
    ),
    state.canWrite
      ? el(
          "div",
          { class: "friend-foot" },
          el("button", { class: "btn xs", onclick: () => editFriend(item, rerender) }, t("friends.edit")),
          el("button", { class: "btn xs ghost", title: t("friends.moveUp"), onclick: () => moveFriend(item, -1, rerender) }, "↑"),
          el("button", { class: "btn xs ghost", title: t("friends.moveDown"), onclick: () => moveFriend(item, 1, rerender) }, "↓"),
          el("div", { class: "spacer" }),
          el(
            "button",
            {
              class: "btn xs ghost",
              title: t("friends.copySiteInfo"),
              onclick: () =>
                copyText(
                  t("friends.copyInfo", {
                    title: data.title || "",
                    url: data.siteurl || "",
                    imgurl: data.imgurl || "",
                    desc: data.desc || "",
                  }),
                ),
            },
            t("friends.copy"),
          ),
          el("button", { class: "btn xs ghost danger", title: t("friends.delete"), onclick: () => removeFriend(item, rerender) }, t("friends.delete")),
        )
      : null,
  );
  return card;
}

function renderPageSettings(rerender) {
  if (!state.pageConfig) {
    return el(
      "div",
      { class: "card" },
      el("div", { class: "card-title" }, el("h2", {}, t("friends.pageSettingsTitle"))),
      el("div", { class: "tiny faint" }, t("friends.pageConfigMissing", { file: FILE })),
    );
  }
  const cfg = state.pageConfig;
  const titleInput = el("input", { type: "text", value: cfg.title || "", placeholder: t("friends.pageTitlePlaceholder") });
  const descInput = el("input", { type: "text", value: cfg.description || "", placeholder: t("friends.pageDescPlaceholder") });
  const customInput = el("input", { type: "checkbox", checked: cfg.showCustomContent !== false });
  const commentInput = el("input", { type: "checkbox", checked: cfg.showComment !== false });
  const randomInput = el("input", { type: "checkbox", checked: cfg.randomizeSort === true });

  const save = async (button, key, value) => {
    button.disabled = true;
    try {
      await api("/configs/value", {
        method: "POST",
        body: { file: FILE, exportName: PAGE_EXPORT, path: [key], value },
      });
      cfg[key] = value;
      toast(t("friends.saved"), "success", 1400);
      await rerender();
    } catch (error) {
      toast(errorText(error), "error", 6000);
    } finally {
      button.disabled = false;
    }
  };

  return el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, t("friends.pageSettingsTitle")), el("span", { class: "tiny faint" }, t("friends.pageConfigKeyHint"))),
    el(
      "div",
      { class: "form-grid" },
      el(
        "div",
        { class: "form-row" },
        field(t("friends.pageTitleLabel"), titleInput, { hint: t("friends.i18nDefaultHint") }),
        field(t("friends.pageDescLabel"), descInput, { hint: t("friends.i18nDefaultHint") }),
      ),
      state.canWrite
        ? el(
            "div",
            { class: "row wrap" },
            el("button", { class: "btn sm primary", onclick: (event) => save(event.currentTarget, "title", titleInput.value.trim()) }, t("friends.saveTitle")),
            el("button", { class: "btn sm", onclick: (event) => save(event.currentTarget, "description", descInput.value.trim()) }, t("friends.saveDesc")),
          )
        : null,
      el(
        "div",
        { class: "row wrap" },
        el("label", { class: "chk-row" }, customInput, t("friends.showCustomContent")),
        el("label", { class: "chk-row" }, commentInput, t("friends.showComment")),
        el("label", { class: "chk-row" }, randomInput, t("friends.randomizeSort")),
      ),
      state.canWrite
        ? el(
            "div",
            { class: "row wrap" },
            el("button", {
              class: "btn sm",
              onclick: (event) => save(event.currentTarget, "showCustomContent", customInput.checked),
            }, t("friends.saveDisplay")),
            el("button", {
              class: "btn sm",
              onclick: (event) => save(event.currentTarget, "showComment", commentInput.checked),
            }, t("friends.saveComment")),
            el("button", {
              class: "btn sm",
              onclick: (event) => save(event.currentTarget, "randomizeSort", randomInput.checked),
            }, t("friends.saveSort")),
            el("button", { class: "btn sm ghost", onclick: openSpecEditor }, t("friends.editSpecButton")),
          )
        : el("div", { class: "tiny faint" }, t("friends.readOnlyInline")),
    ),
  );
}

async function openSpecEditor() {
  let content = "";
  try {
    const detail = await api("/collections/spec/one", { query: { path: SPEC_PATH } });
    content = detail.content || "";
  } catch (error) {
    if (error.status !== 404) {
      toast(error.message, "error");
      return;
    }
  }
  const textarea = el("textarea", { class: "mono", rows: 16, style: { fontSize: "12.5px" } });
  textarea.value = content;
  modal({
    title: t("friends.editSpecTitle"),
    wide: true,
    content: el(
      "div",
      { class: "col", style: { gap: "8px" } },
      el("div", { class: "tiny faint mono" }, SPEC_PATH),
      textarea,
      el("div", { class: "tiny faint" }, t("friends.editSpecHint")),
    ),
    actions: [
      { label: t("common.cancel"), class: "ghost", onClick: () => {} },
      {
        label: t("friends.save"),
        class: "primary",
        onClick: async () => {
          try {
            await api("/collections/spec", {
              method: "PUT",
              body: { relPath: SPEC_PATH, content: textarea.value },
            });
          } catch (error) {
            throw new Error(errorText(error));
          }
          toast(t("friends.specSaved"), "success");
        },
      },
    ],
  });
}

export async function mount(view, ctx) {
  await loadData();
  try {
    const auth = await api("/auth/status");
    state.canWrite = !(auth.readOnly && auth.remote);
  } catch {
    state.canWrite = true;
  }

  const body = el("div", { class: "col", style: { gap: "14px" } });
  view.appendChild(body);

  const rerender = async () => {
    await loadData();
    paint();
  };

  const paint = () => {
    clear(body);

    if (!state.hasFile) {
      body.appendChild(
        el("div", { class: "card" },
          el("div", { class: "card-title" }, el("h2", {}, t("friends.missingConfigTitle"))),
          el("div", { class: "warn-box" }, t("friends.missingConfigDesc", { file: FILE })),
        ),
      );
      return;
    }

    const list = filteredItems();
    const enabledCount = state.items.filter((item) => item.data.enabled !== false).length;

    const searchInput = el("input", { type: "text", placeholder: t("friends.searchPlaceholder"), value: state.query });
    searchInput.addEventListener(
      "input",
      debounce(() => {
        state.query = searchInput.value;
        paint();
      }, 220),
    );
    const filterSelect = el(
      "select",
      { onchange: (event) => { state.filter = event.target.value; paint(); } },
      el("option", { value: "all" }, t("friends.allStatus")),
      el("option", { value: "enabled" }, t("friends.enabled")),
      el("option", { value: "disabled" }, t("friends.disabled")),
    );
    filterSelect.value = state.filter;
    const tagSelect = el(
      "select",
      { onchange: (event) => { state.tag = event.target.value; paint(); } },
      el("option", { value: "" }, t("friends.allTags")),
      allTags().map((tag) => el("option", { value: tag }, tag)),
    );
    tagSelect.value = state.tag;
    const sortSelect = el(
      "select",
      { onchange: (event) => { state.sort = event.target.value; paint(); } },
      el("option", { value: "file" }, t("friends.sortFile")),
      el("option", { value: "weight" }, t("friends.sortWeight")),
      el("option", { value: "title" }, t("friends.sortTitle")),
    );
    sortSelect.value = state.sort;

    const filtered = Boolean(state.query || state.filter !== "all" || state.tag);
    const summaryParams = { total: state.items.length, enabled: enabledCount, file: FILE };
    if (filtered) summaryParams.filtered = list.length;

    body.appendChild(
      el("div", { class: "card", style: { padding: "12px 14px" } },
        el("div", { class: "toolbar" },
          el("div", { class: "search" }, searchInput),
          filterSelect,
          tagSelect,
          sortSelect,
          el("div", { class: "spacer" }),
          state.canWrite ? el("button", { class: "btn primary", onclick: () => createFriend(rerender) }, t("friends.addButton")) : null,
          el("button", { class: "btn ghost", onclick: () => rerender() }, t("friends.refresh")),
          el("button", { class: "btn ghost", onclick: openSpecEditor }, t("friends.specButton")),
        ),
        el("div", { class: "tiny faint", style: { marginTop: "8px" } },
          t(filtered ? "friends.summaryFiltered" : "friends.summary", summaryParams),
        ),
        state.canWrite ? null : el("div", { class: "hint-box tiny", style: { marginTop: "8px" } }, t("friends.readOnlyBanner")),
      ),
    );

    const grid = el("div", { class: "friend-grid" });
    if (!list.length) {
      grid.appendChild(
        el("div", { class: "card" },
          emptyState(
            state.items.length
              ? t("friends.emptyFiltered")
              : t("friends.emptyAll"),
          ),
        ),
      );
    } else {
      for (const item of list) grid.appendChild(renderCard(item, rerender));
    }
    body.appendChild(grid);
    body.appendChild(renderPageSettings(rerender));
  };

  paint();

  // 供外壳刷新（顶部刷新按钮）时重载
  ctx.onCleanup?.(() => {});
}
