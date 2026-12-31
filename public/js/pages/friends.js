import { api } from "../api.js";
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
    return detail.map((item) => `${item.line ? `第 ${item.line} 行：` : ""}${item.message}`).join("\n");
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

  const titleInput = el("input", { type: "text", value: values.title, placeholder: "对方站点名称" });
  const siteInput = el("input", { type: "text", value: values.siteurl, placeholder: "https://example.com/" });
  const imgInput = el("input", { type: "text", value: values.imgurl, placeholder: "https://example.com/avatar.png" });
  const descInput = el("textarea", { rows: 3, placeholder: "一句话介绍" });
  descInput.value = values.desc;
  const weightInput = el("input", { type: "number", value: values.weight });
  const enabledInput = el("input", { type: "checkbox", checked: values.enabled });

  const preview = el("div", { class: "friend-form-preview" });
  const renderPreview = () => {
    clear(preview);
    const src = avatarSrc(imgInput.value);
    if (!src) {
      preview.appendChild(el("div", { class: "friend-avatar friend-avatar-fallback" }, "预"));
      return;
    }
    const img = el("img", { class: "friend-avatar", src, alt: "头像预览" });
    img.addEventListener("error", () => {
      clear(preview);
      preview.appendChild(el("div", { class: "friend-avatar friend-avatar-fallback" }, "失效"));
    });
    preview.appendChild(img);
  };
  imgInput.addEventListener("input", debounce(renderPreview, 260));
  renderPreview();

  const tagWrap = chipsInput(values.tags, (next) => {
    values.tags = next;
  }, "输入标签后回车，如 Blog");

  const pickMedia = async () => {
    try {
      const result = await api("/media", { query: { scope: "all" } });
      const images = (result.items || []).slice(0, 200);
      const grid = el("div", { class: "media-pick-grid" });
      const dialog = modal({
        title: "选择头像图片",
        wide: true,
        content: images.length
          ? grid
          : emptyState("图片资源里还没有图片，可先到「图片资源」页上传"),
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
  const applyText = el("textarea", { rows: 3, placeholder: "把对方发来的友链申请信息粘贴到这里，例如：\n站点名称：某某的小站\n站点地址：https://example.com/\n头像地址：https://example.com/avatar.png\n描述：一句话介绍" });
  applyBox.appendChild(
    el("details", {},
      el("summary", { class: "tiny faint", style: { cursor: "pointer", padding: "4px 0" } }, "粘贴友链申请文本自动填入"),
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
                filled.push("名称");
              }
              if (parsed.siteurl) {
                siteInput.value = parsed.siteurl;
                filled.push("网址");
              }
              if (parsed.imgurl) {
                imgInput.value = parsed.imgurl;
                renderPreview();
                filled.push("头像");
              }
              if (parsed.desc) {
                descInput.value = parsed.desc;
                filled.push("描述");
              }
              toast(filled.length ? `已填入：${filled.join(" / ")}` : "没有识别到可用信息，请手动填写", filled.length ? "success" : "warn");
            },
          }, "解析并填入"),
          el("span", { class: "tiny faint" }, "支持「站点名称 / 网址 / 头像 / 描述」等常见写法"),
        ),
      ),
    ),
  );

  const body = el(
    "div",
    { class: "col", style: { gap: "10px" } },
    field("站点名称", titleInput, { required: true }),
    field("站点地址", siteInput, { required: true, hint: "以 http:// 或 https:// 开头" }),
    el("div", { class: "row", style: { alignItems: "flex-end" } },
      field("头像地址", imgInput, { hint: "可留空；也可从图片资源里选" }),
      preview,
      el("button", { type: "button", class: "btn xs", onclick: pickMedia }, "从图片资源选择"),
    ),
    field("描述", descInput, { hint: "一句话介绍，显示在友链卡片上" }),
    el("div", { class: "row wrap", style: { gap: "10px" } },
      field("标签", tagWrap),
      field("权重", weightInput, { hint: "数字越大越靠前" }),
    ),
    el("label", { class: "chk-row" }, enabledInput, "启用该友链（关闭后前台不显示）"),
    applyBox,
  );

  const read = () => {
    const title = titleInput.value.trim();
    const siteurl = siteInput.value.trim();
    if (!title) throw new Error("请填写站点名称");
    if (!siteurl) throw new Error("请填写站点地址");
    if (!/^https?:\/\//i.test(siteurl)) throw new Error("站点地址需要以 http:// 或 https:// 开头");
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
    title: "新增友链",
    wide: true,
    content: form.body,
    actions: [
      { label: "取消", class: "ghost", onClick: () => {} },
      {
        label: "添加",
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
          toast("已添加友链", "success");
          await rerender();
        },
      },
    ],
  });
}

async function editFriend(item, rerender) {
  const form = friendForm(item.data);
  modal({
    title: `编辑友链 · ${item.data.title || ""}`,
    wide: true,
    content: form.body,
    actions: [
      { label: "取消", class: "ghost", onClick: () => {} },
      {
        label: "保存",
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
            toast("没有改动", "info", 1500);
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
          toast("友链已更新", "success");
          await rerender();
        },
      },
    ],
  });
}

async function removeFriend(item, rerender) {
  const ok = await confirmDialog({
    title: "删除友链",
    message: `确定删除「${item.data.title || "未命名"}」吗？删除后可通过 git 或备份恢复。`,
    confirmText: "删除",
    danger: true,
  });
  if (!ok) return;
  try {
    await api("/configs/array/remove", {
      method: "POST",
      body: { file: FILE, exportName: EXPORT, path: [], index: item.index },
    });
    toast("已删除", "success");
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
    toast(enabled ? "已启用" : "已停用", "success", 1400);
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
        el("div", { class: "friend-name truncate" }, data.title || "未命名站点"),
        el(
          "a",
          {
            class: "friend-url truncate",
            href: /^https?:\/\//i.test(String(data.siteurl || "")) ? data.siteurl : undefined,
            target: "_blank",
            rel: "noreferrer",
            title: data.siteurl || "",
          },
          String(data.siteurl || "未填写网址").replace(/^https?:\/\//i, ""),
        ),
      ),
      state.canWrite
        ? el("label", { class: "chk-row", title: enabled ? "点击停用" : "点击启用" },
            el("input", {
              type: "checkbox",
              checked: enabled,
              onchange: (event) => toggleFriend(item, event.target.checked, rerender),
            }),
          )
        : badge(enabled ? "已启用" : "已停用", enabled ? "green" : "gray"),
    ),
    data.desc ? el("div", { class: "friend-desc" }, data.desc) : el("div", { class: "tiny faint" }, "暂无描述"),
    el(
      "div",
      { class: "friend-tags" },
      (data.tags || []).map((tag) => badge(String(tag), "blue")),
      el("span", { class: "friend-weight" }, `权重 ${data.weight ?? "-"}`),
    ),
    state.canWrite
      ? el(
          "div",
          { class: "friend-foot" },
          el("button", { class: "btn xs", onclick: () => editFriend(item, rerender) }, "编辑"),
          el("button", { class: "btn xs ghost", title: "上移", onclick: () => moveFriend(item, -1, rerender) }, "↑"),
          el("button", { class: "btn xs ghost", title: "下移", onclick: () => moveFriend(item, 1, rerender) }, "↓"),
          el("div", { class: "spacer" }),
          el(
            "button",
            {
              class: "btn xs ghost",
              title: "复制站点信息",
              onclick: () =>
                copyText(
                  `名称：${data.title || ""}\n网址：${data.siteurl || ""}\n头像：${data.imgurl || ""}\n描述：${data.desc || ""}`,
                ),
            },
            "复制",
          ),
          el("button", { class: "btn xs ghost danger", title: "删除", onclick: () => removeFriend(item, rerender) }, "删除"),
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
      el("div", { class: "card-title" }, el("h2", {}, "友链页面设置")),
      el("div", { class: "tiny faint" }, `当前主题的 ${FILE} 里没有 friendsPageConfig 导出，可通过「配置中心 → 源码」编辑。`),
    );
  }
  const cfg = state.pageConfig;
  const titleInput = el("input", { type: "text", value: cfg.title || "", placeholder: "留空使用主题默认标题" });
  const descInput = el("input", { type: "text", value: cfg.description || "", placeholder: "留空使用主题默认描述" });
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
      toast("已保存", "success", 1400);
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
    el("div", { class: "card-title" }, el("h2", {}, "友链页面设置"), el("span", { class: "tiny faint" }, "对应 friendsPageConfig")),
    el(
      "div",
      { class: "form-grid" },
      el(
        "div",
        { class: "form-row" },
        field("页面标题", titleInput, { hint: "留空使用 i18n 默认" }),
        field("页面描述", descInput, { hint: "留空使用 i18n 默认" }),
      ),
      state.canWrite
        ? el(
            "div",
            { class: "row wrap" },
            el("button", { class: "btn sm primary", onclick: (event) => save(event.currentTarget, "title", titleInput.value.trim()) }, "保存标题"),
            el("button", { class: "btn sm", onclick: (event) => save(event.currentTarget, "description", descInput.value.trim()) }, "保存描述"),
          )
        : null,
      el(
        "div",
        { class: "row wrap" },
        el("label", { class: "chk-row" }, customInput, "显示底部自定义内容（friends.mdx）"),
        el("label", { class: "chk-row" }, commentInput, "显示评论区"),
        el("label", { class: "chk-row" }, randomInput, "随机排序（忽略权重）"),
      ),
      state.canWrite
        ? el(
            "div",
            { class: "row wrap" },
            el("button", {
              class: "btn sm",
              onclick: (event) => save(event.currentTarget, "showCustomContent", customInput.checked),
            }, "保存显示设置"),
            el("button", {
              class: "btn sm",
              onclick: (event) => save(event.currentTarget, "showComment", commentInput.checked),
            }, "保存评论开关"),
            el("button", {
              class: "btn sm",
              onclick: (event) => save(event.currentTarget, "randomizeSort", randomInput.checked),
            }, "保存排序方式"),
            el("button", { class: "btn sm ghost", onclick: openSpecEditor }, "编辑友链页说明"),
          )
        : el("div", { class: "tiny faint" }, "当前为只读模式，无法修改。"),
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
    title: "编辑友链页说明（friends.mdx）",
    wide: true,
    content: el(
      "div",
      { class: "col", style: { gap: "8px" } },
      el("div", { class: "tiny faint mono" }, SPEC_PATH),
      textarea,
      el("div", { class: "tiny faint" }, "这里写的内容会显示在友链页面底部（需开启 friendsPageConfig.showCustomContent）"),
    ),
    actions: [
      { label: "取消", class: "ghost", onClick: () => {} },
      {
        label: "保存",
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
          toast("友链页说明已保存", "success");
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
          el("div", { class: "card-title" }, el("h2", {}, "未找到友链配置")),
          el("div", { class: "warn-box" }, `当前博客的 src/config 下没有 ${FILE}，或该文件语法异常。请确认主题完整性，或到「配置中心 → 源码」检查。`),
        ),
      );
      return;
    }

    const list = filteredItems();
    const enabledCount = state.items.filter((item) => item.data.enabled !== false).length;

    const searchInput = el("input", { type: "text", placeholder: "搜索名称 / 描述 / 网址 / 标签", value: state.query });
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
      el("option", { value: "all" }, "全部状态"),
      el("option", { value: "enabled" }, "已启用"),
      el("option", { value: "disabled" }, "已停用"),
    );
    filterSelect.value = state.filter;
    const tagSelect = el(
      "select",
      { onchange: (event) => { state.tag = event.target.value; paint(); } },
      el("option", { value: "" }, "全部标签"),
      allTags().map((tag) => el("option", { value: tag }, tag)),
    );
    tagSelect.value = state.tag;
    const sortSelect = el(
      "select",
      { onchange: (event) => { state.sort = event.target.value; paint(); } },
      el("option", { value: "file" }, "按文件顺序"),
      el("option", { value: "weight" }, "按权重排序"),
      el("option", { value: "title" }, "按名称排序"),
    );
    sortSelect.value = state.sort;

    body.appendChild(
      el("div", { class: "card", style: { padding: "12px 14px" } },
        el("div", { class: "toolbar" },
          el("div", { class: "search" }, searchInput),
          filterSelect,
          tagSelect,
          sortSelect,
          el("div", { class: "spacer" }),
          state.canWrite ? el("button", { class: "btn primary", onclick: () => createFriend(rerender) }, "＋ 新增友链") : null,
          el("button", { class: "btn ghost", onclick: () => rerender() }, "刷新"),
          el("button", { class: "btn ghost", onclick: openSpecEditor }, "友链页说明"),
        ),
        el("div", { class: "tiny faint", style: { marginTop: "8px" } },
          `共 ${state.items.length} 条友链，已启用 ${enabledCount} 条${state.query || state.filter !== "all" || state.tag ? `，当前筛选出 ${list.length} 条` : ""}；数据写入 src/config/${FILE}，会自动备份并做语法校验。`,
        ),
        state.canWrite ? null : el("div", { class: "hint-box tiny", style: { marginTop: "8px" } }, "当前为远程只读模式，只能查看，无法修改友链。"),
      ),
    );

    const grid = el("div", { class: "friend-grid" });
    if (!list.length) {
      grid.appendChild(
        el("div", { class: "card" },
          emptyState(
            state.items.length
              ? "没有符合条件的友链，试试调整搜索或筛选"
              : "还没有友链，点击「＋ 新增友链」添加第一条",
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
