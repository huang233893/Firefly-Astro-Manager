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
  debounce,
  chipsInput,
  field,
  copyText,
  escapeHtml,
} from "../ui.js";

const state = {
  items: [],
  categories: [],
  tags: [],
  dirs: [],
  query: { q: "", category: "", tag: "", draft: "", sort: "published-desc" },
  page: 1,
  pageSize: 15,
};

const TEMPLATES = {
  blank: "",
  tech: "## 背景\n\n\n## 实现\n\n```bash\n\n```\n\n## 小结\n\n",
  note: "## 前言\n\n\n## 正文\n\n\n",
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

function nowLocalInput() {
  return toLocalInput(new Date());
}

function suggestSlug(text) {
  return String(text || "")
    .trim()
    .replace(/[^\u4e00-\u9fffa-zA-Z0-9-]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
}

async function loadAll() {
  const result = await api("/posts");
  state.items = result.items;
  const categories = new Set();
  const tags = new Set();
  const dirs = new Set();
  for (const item of state.items) {
    if (item.category) categories.add(item.category);
    for (const tag of item.tags) tags.add(tag);
    if (item.dir && item.dir !== ".") dirs.add(item.dir);
  }
  state.categories = [...categories].sort((a, b) => a.localeCompare(b, "zh-CN"));
  state.tags = [...tags].sort((a, b) => a.localeCompare(b, "zh-CN"));
  state.dirs = [...dirs].sort((a, b) => a.localeCompare(b, "zh-CN"));
}

function filtered() {
  const { q, category, tag, draft, sort } = state.query;
  let items = state.items;
  if (category) items = items.filter((item) => item.category === category);
  if (tag) items = items.filter((item) => item.tags.includes(tag));
  if (draft === "true") items = items.filter((item) => item.draft);
  if (draft === "false") items = items.filter((item) => !item.draft);
  if (q) {
    const keyword = q.toLowerCase();
    items = items.filter((item) =>
      `${item.title} ${item.description} ${item.category} ${item.tags.join(" ")} ${item.shortPath}`
        .toLowerCase()
        .includes(keyword),
    );
  }
  const sorted = [...items];
  if (sort === "updated") sorted.sort((a, b) => b.mtime.localeCompare(a.mtime));
  else if (sort === "title") sorted.sort((a, b) => a.title.localeCompare(b.title, "zh-CN"));
  else if (sort === "published-asc") sorted.sort((a, b) => (a.published || "").localeCompare(b.published || ""));
  else sorted.sort((a, b) => (b.published || "").localeCompare(a.published || ""));
  return sorted;
}

/* ------------------------- 列表视图 ------------------------- */

function renderList(view, ctx) {
  clear(view);
  const listBox = el("div", {});
  const pagerBox = el("div", { class: "pager" });
  let filteredItems = filtered();

  const renderRows = () => {
    filteredItems = filtered();
    const totalPages = Math.max(1, Math.ceil(filteredItems.length / state.pageSize));
    if (state.page > totalPages) state.page = totalPages;
    const start = (state.page - 1) * state.pageSize;
    const pageItems = filteredItems.slice(start, start + state.pageSize);

    clear(listBox);
    if (!pageItems.length) {
      listBox.appendChild(emptyState("没有符合条件的文章"));
    } else {
      const table = el(
        "table",
        { class: "data" },
        el(
          "thead",
          {},
          el(
            "tr",
            {},
            el("th", {}, "标题 / 路径"),
            el("th", {}, "分类"),
            el("th", {}, "标签"),
            el("th", {}, "发布时间"),
            el("th", {}, "状态"),
            el("th", { class: "right" }, "字数"),
            el("th", { class: "right" }, "操作"),
          ),
        ),
        el(
          "tbody",
          {},
          pageItems.map((item) =>
            el(
              "tr",
              {},
              el(
                "td",
                {},
                el(
                  "div",
                  { class: "title-cell" },
                  el(
                    "b",
                    { style: { cursor: "pointer" }, onclick: () => ctx.navigate("posts", { edit: item.relPath }) },
                    item.title || "（无标题）",
                  ),
                  el("span", { class: "tiny faint mono truncate" }, item.shortPath),
                ),
              ),
              el("td", {}, item.category ? badge(item.category, "blue") : el("span", { class: "faint" }, "—")),
              el(
                "td",
                {},
                el(
                  "div",
                  { class: "taglist" },
                  item.tags.slice(0, 3).map((tag) => badge(tag, "gray")),
                  item.tags.length > 3 ? el("span", { class: "tiny faint" }, `+${item.tags.length - 3}`) : null,
                ),
              ),
              el("td", { class: "small muted" }, fmtDate(item.published)),
              el(
                "td",
                {},
                el(
                  "div",
                  { class: "row", style: { gap: "4px" } },
                  item.draft ? badge("草稿", "warn") : badge("已发布", "green"),
                  item.pinned ? badge("置顶", "blue") : null,
                  item.encrypted ? badge("加密", "red") : null,
                  item.broken ? badge("异常", "red") : null,
                ),
              ),
              el("td", { class: "right small faint" }, String(item.words)),
              el(
                "td",
                { class: "actions" },
                el("button", { class: "btn xs", onclick: () => ctx.navigate("posts", { edit: item.relPath }) }, "编辑"),
                el(
                  "button",
                  {
                    class: "btn xs ghost",
                    onclick: async () => {
                      try {
                        const result = await api("/posts/duplicate", { method: "POST", body: { relPath: item.relPath } });
                        toast("已创建副本（草稿）", "success");
                        await loadAll();
                        renderRows();
                        ctx.navigate("posts", { edit: result.relPath });
                      } catch (error) {
                        toast(error.message, "error");
                      }
                    },
                  },
                  "副本",
                ),
                el(
                  "button",
                  {
                    class: "btn xs danger",
                    onclick: async () => {
                      const ok = await confirmDialog({
                        title: "删除文章",
                        message: `将把《${item.title}》移动到本软件的回收站（不是直接删掉，可在备份页恢复）。确定继续？`,
                        confirmText: "移入回收站",
                        danger: true,
                      });
                      if (!ok) return;
                      try {
                        await api("/posts", { method: "DELETE", body: { relPath: item.relPath, mode: "trash" } });
                        toast("已移入回收站", "success");
                        await loadAll();
                        renderRows();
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
      listBox.appendChild(el("div", { class: "table-wrap" }, table));
    }

    clear(pagerBox);
    pagerBox.appendChild(
      el("span", {}, `共 ${filteredItems.length} 篇 · 第 ${state.page}/${totalPages} 页`),
    );
    pagerBox.appendChild(
      el(
        "button",
        {
          class: "btn xs ghost",
          disabled: state.page <= 1,
          onclick: () => {
            state.page -= 1;
            renderRows();
          },
        },
        "上一页",
      ),
    );
    pagerBox.appendChild(
      el(
        "button",
        {
          class: "btn xs ghost",
          disabled: state.page >= totalPages,
          onclick: () => {
            state.page += 1;
            renderRows();
          },
        },
        "下一页",
      ),
    );
  };

  const searchInput = el("input", {
    type: "text",
    placeholder: "搜索标题、简介、标签或路径…",
    value: state.query.q,
  });
  searchInput.addEventListener(
    "input",
    debounce(() => {
      state.query.q = searchInput.value.trim();
      state.page = 1;
      renderRows();
    }, 200),
  );

  const categorySelect = el(
    "select",
    {
      onchange: (event) => {
        state.query.category = event.target.value;
        state.page = 1;
        renderRows();
      },
    },
    el("option", { value: "" }, "全部分类"),
    state.categories.map((name) =>
      el("option", { value: name, selected: state.query.category === name }, name),
    ),
  );

  const tagSelect = el(
    "select",
    {
      onchange: (event) => {
        state.query.tag = event.target.value;
        state.page = 1;
        renderRows();
      },
    },
    el("option", { value: "" }, "全部标签"),
    state.tags.map((name) => el("option", { value: name, selected: state.query.tag === name }, name)),
  );

  const draftSelect = el(
    "select",
    {
      onchange: (event) => {
        state.query.draft = event.target.value;
        state.page = 1;
        renderRows();
      },
    },
    el("option", { value: "" }, "全部状态"),
    el("option", { value: "false", selected: state.query.draft === "false" }, "仅已发布"),
    el("option", { value: "true", selected: state.query.draft === "true" }, "仅草稿"),
  );

  const sortSelect = el(
    "select",
    {
      onchange: (event) => {
        state.query.sort = event.target.value;
        renderRows();
      },
    },
    el("option", { value: "published-desc", selected: state.query.sort === "published-desc" }, "发布时间 ↓"),
    el("option", { value: "published-asc", selected: state.query.sort === "published-asc" }, "发布时间 ↑"),
    el("option", { value: "updated", selected: state.query.sort === "updated" }, "文件修改时间"),
    el("option", { value: "title", selected: state.query.sort === "title" }, "标题"),
  );

  view.appendChild(
    el(
      "div",
      { class: "toolbar" },
      el("div", { class: "search" }, searchInput),
      categorySelect,
      tagSelect,
      draftSelect,
      sortSelect,
      el("button", { class: "btn primary", onclick: () => openCreate(ctx) }, "＋ 新建文章"),
      el("button", { class: "btn ghost", onclick: () => ctx.navigate("validate") }, "内容体检"),
    ),
  );
  view.appendChild(listBox);
  view.appendChild(pagerBox);
  renderRows();
}

/* ------------------------- 新建文章 ------------------------- */

function openCreate(ctx) {
  const titleInput = el("input", { type: "text", placeholder: "例如：ACL基础" });
  const dirInput = el("input", {
    type: "text",
    placeholder: "例如：CCNA 或 others/2026",
    list: "dir-options",
  });
  const nameInput = el("input", { type: "text", placeholder: "文件名，可留空自动使用标题" });
  const publishedInput = el("input", { type: "datetime-local", value: nowLocalInput() });
  const categoryInput = el("input", { type: "text", placeholder: "例如：思科", list: "category-options" });
  const tagsBox = chipsInput([], () => {}, "网络, CCNA");
  const descInput = el("textarea", { rows: 2, placeholder: "列表页与 SEO 摘要" });
  const imageInput = el("input", { type: "text", placeholder: "封面图 URL 或 /uploads/…" });
  const templateSelect = el(
    "select",
    {},
    el("option", { value: "blank" }, "空白模板"),
    el("option", { value: "tech" }, "技术文章（背景 / 实现 / 小结）"),
    el("option", { value: "note" }, "随笔记录（前言 / 正文）"),
  );
  const draftCheck = el("input", { type: "checkbox" });

  titleInput.addEventListener("input", () => {
    if (!nameInput.dataset.touched) nameInput.value = suggestSlug(titleInput.value);
  });
  nameInput.addEventListener("input", () => {
    nameInput.dataset.touched = "1";
  });

  const body = el(
    "div",
    { class: "form-grid" },
    field("文章标题", titleInput, { required: true }),
    el(
      "div",
      { class: "form-row" },
      field("所在目录", dirInput, { hint: "对应 src/content/posts 下的子目录" }),
      field("文件名", nameInput, { hint: "决定文章 URL，建议英文短横线" }),
    ),
    el(
      "div",
      { class: "form-row" },
      field("发布时间", publishedInput),
      field("分类", categoryInput),
    ),
    field("标签", tagsBox),
    field("简介 description", descInput),
    field("封面 image", imageInput),
    el(
      "div",
      { class: "row" },
      el("div", { class: "grow" }, field("正文模板", templateSelect)),
      el("label", { class: "chk-row", style: { marginTop: "16px" } }, draftCheck, "创建为草稿"),
    ),
    el(
      "div",
      { class: "hint-box" },
      "文件会写入 src/content/posts/<目录>/<文件名>.md，并自动生成 slug 字段（不含扩展名），frontmatter 顺序与该博客既有文章保持一致。",
    ),
    el(
      "datalist",
      { id: "dir-options" },
      state.dirs.map((dir) => el("option", { value: dir })),
    ),
    el(
      "datalist",
      { id: "category-options" },
      state.categories.map((name) => el("option", { value: name })),
    ),
  );

  modal({
    title: "新建文章",
    wide: true,
    content: body,
    actions: [
      { label: "取消", class: "ghost" },
      {
        label: "创建并编辑",
        class: "primary",
        onClick: async () => {
          const title = titleInput.value.trim();
          if (!title) {
            toast("请填写文章标题", "error");
            return false;
          }
          const result = await api("/posts", {
            method: "POST",
            body: {
              title,
              dir: dirInput.value.trim(),
              fileName: nameInput.value.trim() || title,
              published: publishedInput.value,
              category: categoryInput.value.trim(),
              tags: [...tagsBox.querySelectorAll(".chip-tag")].map((node) => node.firstChild.textContent),
              description: descInput.value.trim(),
              image: imageInput.value.trim(),
              draft: draftCheck.checked,
              content: TEMPLATES[templateSelect.value] || "",
            },
          });
          toast("文章已创建", "success");
          await loadAll();
          ctx.navigate("posts", { edit: result.relPath });
        },
      },
    ],
  });
}

/* ------------------------- 编辑器 ------------------------- */

async function renderEditor(view, ctx, relPath) {
  clear(view);
  view.appendChild(loadingState("正在读取文章…"));
  const detail = await api("/posts/one", { query: { path: relPath } });
  const data = detail.data || {};
  const original = { data: JSON.parse(JSON.stringify(data)), content: detail.content };
  let content = detail.content;
  let dirty = false;
  let previewOn = false;
  let previewTimer = null;
  let updateStamp = true;

  const markDirty = () => {
    dirty = true;
    const dot = document.getElementById("dirtyFlag");
    if (dot) dot.style.display = "inline-flex";
  };

  const titleInput = el("input", { type: "text", value: data.title || "", oninput: markDirty });
  const publishedInput = el("input", {
    type: "datetime-local",
    value: toLocalInput(data.published),
    oninput: markDirty,
  });
  const updatedInput = el("input", {
    type: "datetime-local",
    value: toLocalInput(data.updated),
    oninput: markDirty,
  });
  const categoryInput = el("input", {
    type: "text",
    value: data.category || "",
    list: "editor-categories",
    oninput: markDirty,
  });
  const tagsBox = chipsInput(data.tags || [], markDirty);
  const descInput = el("textarea", { rows: 2, oninput: markDirty }, data.description || "");
  descInput.value = data.description || "";
  const imageInput = el("input", { type: "text", value: data.image || "", oninput: markDirty });
  const slugInput = el("input", { type: "text", value: data.slug || "", oninput: markDirty });
  const langInput = el("input", { type: "text", value: data.lang || "", oninput: markDirty });
  const authorInput = el("input", { type: "text", value: data.author || "", oninput: markDirty });
  const draftCheck = el("input", { type: "checkbox", checked: Boolean(data.draft), onchange: markDirty });
  const pinnedCheck = el("input", { type: "checkbox", checked: Boolean(data.pinned), onchange: markDirty });
  const commentCheck = el("input", {
    type: "checkbox",
    checked: data.comment !== false,
    onchange: markDirty,
  });
  const passwordInput = el("input", { type: "text", value: data.password || "", oninput: markDirty });
  const passwordHintInput = el("input", {
    type: "text",
    value: data.passwordHint || "",
    oninput: markDirty,
  });
  const licenseNameInput = el("input", { type: "text", value: data.licenseName || "", oninput: markDirty });
  const licenseUrlInput = el("input", { type: "text", value: data.licenseUrl || "", oninput: markDirty });
  const sourceLinkInput = el("input", { type: "text", value: data.sourceLink || "", oninput: markDirty });

  const textarea = el("textarea", { class: "md-textarea", spellcheck: "false" });
  textarea.value = content;
  textarea.style.fontSize = `${ctx.settings?.editorFontSize || 14}px`;
  const previewFrame = el("iframe", { sandbox: "allow-same-origin" });

  const renderPreview = async () => {
    if (!previewOn) return;
    try {
      const result = await api("/markdown", { method: "POST", body: { content: textarea.value } });
      previewFrame.srcdoc = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
        body{font-family:-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;line-height:1.8;color:#222;padding:20px 26px;max-width:820px;margin:0 auto;font-size:15px}
        h1,h2,h3{line-height:1.4;margin:1.4em 0 .6em} h1{font-size:26px} h2{font-size:21px;border-bottom:1px solid #eee;padding-bottom:.3em} h3{font-size:17px}
        code{background:#f3f4f6;padding:2px 5px;border-radius:4px;font-size:13px;font-family:Consolas,monospace}
        pre{background:#0f172a;color:#e2e8f0;padding:14px;border-radius:8px;overflow:auto}
        pre code{background:none;color:inherit;padding:0}
        img{max-width:100%;border-radius:6px}
        blockquote{border-left:3px solid #ddd;margin:0;padding:.2em 1em;color:#666}
        table{border-collapse:collapse;width:100%} th,td{border:1px solid #e5e7eb;padding:6px 10px;text-align:left}
        a{color:#2563eb}
      </style></head><body>${result.html}</body></html>`;
    } catch {
      previewFrame.srcdoc = "<p style='padding:20px;color:#b00'>预览渲染失败</p>";
    }
  };

  textarea.addEventListener("input", () => {
    content = textarea.value;
    markDirty();
    if (previewOn) {
      clearTimeout(previewTimer);
      previewTimer = setTimeout(renderPreview, 500);
    }
  });

  const insert = (before, after = "", placeholder = "") => {
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selected = textarea.value.slice(start, end) || placeholder;
    const next = `${textarea.value.slice(0, start)}${before}${selected}${after}${textarea.value.slice(end)}`;
    textarea.value = next;
    textarea.focus();
    textarea.selectionStart = start + before.length;
    textarea.selectionEnd = start + before.length + selected.length;
    content = next;
    markDirty();
  };

  const mdToolbar = el(
    "div",
    { class: "md-toolbar" },
    el("button", { class: "btn xs ghost", onclick: () => insert("**", "**", "加粗") }, "B"),
    el("button", { class: "btn xs ghost", onclick: () => insert("*", "*", "斜体") }, "I"),
    el("button", { class: "btn xs ghost", onclick: () => insert("## ", "", "小标题") }, "H2"),
    el("button", { class: "btn xs ghost", onclick: () => insert("### ", "", "小节") }, "H3"),
    el("button", { class: "btn xs ghost", onclick: () => insert("[", "](https://)", "链接文字") }, "链接"),
    el(
      "button",
      { class: "btn xs ghost", onclick: () => insert("![", "](https://)", "图片描述") },
      "图片",
    ),
    el("button", { class: "btn xs ghost", onclick: () => insert("\n```bash\n", "\n```\n", "命令") }, "代码块"),
    el("button", { class: "btn xs ghost", onclick: () => insert("- ", "", "列表项") }, "列表"),
    el(
      "button",
      { class: "btn xs ghost", onclick: () => insert("> [!NOTE]\n> ", "", "提示内容") },
      "Callout",
    ),
    el("div", { class: "spacer" }),
    el(
      "button",
      {
        class: "btn xs",
        onclick: () => {
          previewOn = !previewOn;
          bodyBlock.classList.toggle("split", previewOn);
          previewFrame.style.display = previewOn ? "block" : "none";
          renderPreview();
        },
      },
      "预览",
    ),
  );

  const bodyBlock = el("div", { class: "md-body" }, textarea, previewFrame);
  previewFrame.style.display = "none";

  const dirtyFlag = el(
    "span",
    { id: "dirtyFlag", class: "badge warn", style: { display: "none" } },
    "未保存",
  );

  const save = async (silent = false) => {
    const payloadData = {
      title: titleInput.value.trim(),
      published: publishedInput.value,
      description: descInput.value,
      image: imageInput.value.trim(),
      tags: [...tagsBox.querySelectorAll(".chip-tag")].map((node) => node.firstChild.textContent.trim()),
      category: categoryInput.value.trim(),
      slug: slugInput.value.trim(),
      lang: langInput.value.trim(),
      author: authorInput.value.trim(),
      draft: draftCheck.checked,
      pinned: pinnedCheck.checked,
      comment: commentCheck.checked,
      password: passwordInput.value,
      passwordHint: passwordHintInput.value,
      licenseName: licenseNameInput.value.trim(),
      licenseUrl: licenseUrlInput.value.trim(),
      sourceLink: sourceLinkInput.value.trim(),
    };
    if (updateStamp) payloadData.updated = nowLocalInput();
    else payloadData.updated = "";
    if (!payloadData.title) {
      toast("标题不能为空", "error");
      return false;
    }
    try {
      await api("/posts", { method: "PUT", body: { relPath, data: payloadData, content: textarea.value } });
      dirty = false;
      dirtyFlag.style.display = "none";
      if (!silent) toast("已保存", "success");
      await loadAll();
      return true;
    } catch (error) {
      toast(error.payload?.detail ? `${error.message}` : error.message, "error", 6000);
      return false;
    }
  };

  const back = async () => {
    if (dirty) {
      const ok = await confirmDialog({
        title: "有未保存的修改",
        message: "离开后本次修改会丢失，确定返回列表吗？",
        confirmText: "放弃修改并返回",
        danger: true,
      });
      if (!ok) return;
    }
    ctx.navigate("posts");
  };

  const openHistory = async () => {
    const result = await api("/posts/history", { query: { path: relPath } });
    const listBox = el("div", {});
    if (!result.items.length) listBox.appendChild(emptyState("还没有历史版本（首次保存后会生成）"));
    const viewer = el("div", {});
    for (const item of result.items) {
      listBox.appendChild(
        el(
          "div",
          { class: "list-row" },
          el("span", { class: "mono small" }, item.id),
          el("div", { class: "spacer" }),
          el(
            "button",
            {
              class: "btn xs ghost",
              onclick: async () => {
                const data = await api("/posts/history/one", { query: { path: relPath, id: item.id } });
                clear(viewer);
                viewer.appendChild(el("pre", { class: "codeblock" }, data.raw.slice(0, 6000)));
              },
            },
            "查看",
          ),
          el(
            "button",
            {
              class: "btn xs",
              onclick: async () => {
                const ok = await confirmDialog({
                  title: "恢复历史版本",
                  message: `将用 ${item.id} 版本覆盖当前文件，当前内容会先进入历史记录。`,
                  confirmText: "恢复",
                });
                if (!ok) return;
                await api("/posts/history/restore", {
                  method: "POST",
                  body: { path: relPath, id: item.id },
                });
                toast("已恢复历史版本", "success");
                ctx.navigate("posts", { edit: relPath });
              },
            },
            "恢复",
          ),
        ),
      );
    }
    modal({ title: "历史版本", wide: true, content: el("div", {}, listBox, viewer) });
  };

  const openRename = () => {
    const input = el("input", { type: "text", value: detail.shortPath });
    modal({
      title: "重命名 / 移动文章",
      content: el(
        "div",
        { class: "form-grid" },
        field("新路径（相对 src/content/posts）", input, {
          hint: "例如 CCNA/acl-basics.md。文章 URL 会随文件路径变化，slug 会自动同步。",
        }),
      ),
      actions: [
        { label: "取消", class: "ghost" },
        {
          label: "确认修改",
          class: "primary",
          onClick: async () => {
            const result = await api("/posts/rename", {
              method: "POST",
              body: { relPath, newPath: input.value.trim() },
            });
            toast("已重命名", "success");
            await loadAll();
            ctx.navigate("posts", { edit: result.newRelPath });
          },
        },
      ],
    });
  };

  const form = el(
    "div",
    { class: "card editor-form" },
    el("div", { class: "card-title" }, el("h2", {}, "Frontmatter"), dirtyFlag),
    el(
      "div",
      { class: "form-grid" },
      field("标题 title", titleInput, { required: true }),
      el(
        "div",
        { class: "form-row" },
        field("发布 published", publishedInput),
        field("更新 updated", updatedInput),
      ),
      el(
        "label",
        { class: "chk-row" },
        el("input", {
          type: "checkbox",
          checked: true,
          onchange: (event) => {
            updateStamp = event.target.checked;
          },
        }),
        "保存时把 updated 设为当前时间",
      ),
      field("分类 category", categoryInput),
      field("标签 tags", tagsBox),
      field("简介 description", descInput),
      field("封面 image", imageInput),
      field("slug", slugInput, { hint: "主题已按文件路径生成 URL，此字段仅作兼容保留" }),
      el(
        "div",
        { class: "row wrap", style: { gap: "14px" } },
        el("label", { class: "chk-row" }, draftCheck, "草稿 draft"),
        el("label", { class: "chk-row" }, pinnedCheck, "置顶 pinned"),
        el("label", { class: "chk-row" }, commentCheck, "允许评论"),
      ),
      el(
        "details",
        {},
        el("summary", { class: "small muted", style: { cursor: "pointer", padding: "4px 0" } }, "更多字段（语言 / 作者 / 加密 / 版权）"),
        el(
          "div",
          { class: "form-grid", style: { marginTop: "10px" } },
          el(
            "div",
            { class: "form-row" },
            field("lang", langInput),
            field("author", authorInput),
          ),
          el(
            "div",
            { class: "form-row" },
            field("password", passwordInput),
            field("passwordHint", passwordHintInput),
          ),
          field("licenseName", licenseNameInput),
          field("licenseUrl", licenseUrlInput),
          field("sourceLink", sourceLinkInput),
        ),
      ),
      el("datalist", { id: "editor-categories" }, state.categories.map((name) => el("option", { value: name }))),
      el(
        "div",
        { class: "hint-box" },
        el("div", { class: "mono tiny" }, detail.shortPath),
        el("div", { style: { marginTop: "4px" } }, `访问路径：${detail.urls.path}`),
      ),
    ),
  );

  const actions = el(
    "div",
    { class: "editor-actions" },
    el("button", { class: "btn ghost", onclick: back }, "← 返回列表"),
    el("button", { class: "btn primary", onclick: () => save() }, "保存 (Ctrl+S)"),
    el("button", { class: "btn", onclick: openHistory }, "历史版本"),
    el("button", { class: "btn ghost", onclick: openRename }, "重命名 / 移动"),
    el("button", { class: "btn ghost", onclick: () => copyText(detail.urls.path) }, "复制访问路径"),
    el("div", { class: "spacer" }),
    el(
      "button",
      {
        class: "btn",
        onclick: async () => {
          const ok = await confirmDialog({
            title: "删除文章",
            message: `将把《${detail.data.title}》移动到回收站，可在「备份恢复」页面找回。`,
            confirmText: "移入回收站",
            danger: true,
          });
          if (!ok) return;
          await api("/posts", { method: "DELETE", body: { relPath, mode: "trash" } });
          toast("已移入回收站", "success");
          await loadAll();
          ctx.navigate("posts");
        },
      },
      "删除",
    ),
  );

  clear(view);
  view.appendChild(actions);
  view.appendChild(
    el(
      "div",
      { class: "editor", style: { marginTop: "12px" } },
      form,
      el(
        "div",
        { class: "card" },
        el(
          "div",
          { class: "card-title" },
          el("h2", {}, "正文 Markdown"),
          el("span", { class: "tiny faint" }, `${textarea.value.length} 字符`),
        ),
        el("div", { class: "md-editor" }, mdToolbar, bodyBlock),
      ),
    ),
  );

  const onKey = (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      save();
    }
  };
  window.addEventListener("keydown", onKey);
  ctx.onCleanup?.(() => window.removeEventListener("keydown", onKey));
}

/* ------------------------- 入口 ------------------------- */

export async function mount(view, ctx) {
  await loadAll();
  const editPath = ctx.params.get("edit");
  if (editPath) {
    await renderEditor(view, ctx, editPath);
    return;
  }
  renderList(view, ctx);
  if (ctx.params.get("create") === "1") {
    openCreate(ctx);
  }
}
