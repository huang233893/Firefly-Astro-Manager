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
      listBox.appendChild(emptyState(t("posts.emptyList")));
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
            el("th", {}, t("posts.colTitlePath")),
            el("th", {}, t("posts.category")),
            el("th", {}, t("posts.tags")),
            el("th", {}, t("posts.publishedAt")),
            el("th", {}, t("posts.status")),
            el("th", { class: "right" }, t("posts.words")),
            el("th", { class: "right" }, t("posts.actions")),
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
                    item.title || t("posts.untitled"),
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
                  item.draft ? badge(t("posts.statusDraft"), "warn") : badge(t("posts.statusPublished"), "green"),
                  item.pinned ? badge(t("posts.pinnedBadge"), "blue") : null,
                  item.encrypted ? badge(t("posts.encryptedBadge"), "red") : null,
                  item.broken ? badge(t("posts.brokenBadge"), "red") : null,
                ),
              ),
              el("td", { class: "right small faint" }, String(item.words)),
              el(
                "td",
                { class: "actions" },
                el("button", { class: "btn xs", onclick: () => ctx.navigate("posts", { edit: item.relPath }) }, t("posts.edit")),
                el(
                  "button",
                  {
                    class: "btn xs ghost",
                    onclick: async () => {
                      try {
                        const result = await api("/posts/duplicate", { method: "POST", body: { relPath: item.relPath } });
                        toast(t("posts.duplicateCreated"), "success");
                        await loadAll();
                        renderRows();
                        ctx.navigate("posts", { edit: result.relPath });
                      } catch (error) {
                        toast(error.message, "error");
                      }
                    },
                  },
                  t("posts.duplicate"),
                ),
                el(
                  "button",
                  {
                    class: "btn xs danger",
                    onclick: async () => {
                      const ok = await confirmDialog({
                        title: t("posts.deleteTitle"),
                        message: t("posts.deleteConfirmList", { title: item.title }),
                        confirmText: t("posts.moveToTrash"),
                        danger: true,
                      });
                      if (!ok) return;
                      try {
                        await api("/posts", { method: "DELETE", body: { relPath: item.relPath, mode: "trash" } });
                        toast(t("posts.movedToTrash"), "success");
                        await loadAll();
                        renderRows();
                      } catch (error) {
                        toast(error.message, "error");
                      }
                    },
                  },
                  t("posts.delete"),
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
      el(
        "span",
        {},
        t("posts.pagerSummary", { count: filteredItems.length, page: state.page, total: totalPages }),
      ),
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
        t("posts.prevPage"),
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
        t("posts.nextPage"),
      ),
    );
  };

  const searchInput = el("input", {
    type: "text",
    placeholder: t("posts.searchPlaceholder"),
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
    el("option", { value: "" }, t("posts.allCategories")),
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
    el("option", { value: "" }, t("posts.allTags")),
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
    el("option", { value: "" }, t("posts.allStatus")),
    el("option", { value: "false", selected: state.query.draft === "false" }, t("posts.onlyPublished")),
    el("option", { value: "true", selected: state.query.draft === "true" }, t("posts.onlyDrafts")),
  );

  const sortSelect = el(
    "select",
    {
      onchange: (event) => {
        state.query.sort = event.target.value;
        renderRows();
      },
    },
    el("option", { value: "published-desc", selected: state.query.sort === "published-desc" }, t("posts.sortPublishedDesc")),
    el("option", { value: "published-asc", selected: state.query.sort === "published-asc" }, t("posts.sortPublishedAsc")),
    el("option", { value: "updated", selected: state.query.sort === "updated" }, t("posts.sortUpdated")),
    el("option", { value: "title", selected: state.query.sort === "title" }, t("posts.sortTitle")),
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
      el("button", { class: "btn primary", onclick: () => openCreate(ctx) }, t("posts.newPost")),
      el("button", { class: "btn ghost", onclick: () => ctx.navigate("validate") }, t("posts.contentCheck")),
    ),
  );
  view.appendChild(listBox);
  view.appendChild(pagerBox);
  renderRows();
}

/* ------------------------- 新建文章 ------------------------- */

function openCreate(ctx) {
  const titleInput = el("input", { type: "text", placeholder: t("posts.createTitlePlaceholder") });
  const dirInput = el("input", {
    type: "text",
    placeholder: t("posts.createDirPlaceholder"),
    list: "dir-options",
  });
  const nameInput = el("input", { type: "text", placeholder: t("posts.createFileNamePlaceholder") });
  const publishedInput = el("input", { type: "datetime-local", value: nowLocalInput() });
  const categoryInput = el("input", { type: "text", placeholder: t("posts.createCategoryPlaceholder"), list: "category-options" });
  const tagsBox = chipsInput([], () => {}, t("posts.createTagsPlaceholder"));
  const descInput = el("textarea", { rows: 2, placeholder: t("posts.createDescPlaceholder") });
  const imageInput = el("input", { type: "text", placeholder: t("posts.createImagePlaceholder") });
  const templateSelect = el(
    "select",
    {},
    el("option", { value: "blank" }, t("posts.templateBlank")),
    el("option", { value: "tech" }, t("posts.templateTech")),
    el("option", { value: "note" }, t("posts.templateNote")),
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
    field(t("posts.fieldTitle"), titleInput, { required: true }),
    el(
      "div",
      { class: "form-row" },
      field(t("posts.fieldDir"), dirInput, { hint: t("posts.fieldDirHint") }),
      field(t("posts.fieldFileName"), nameInput, { hint: t("posts.fieldFileNameHint") }),
    ),
    el(
      "div",
      { class: "form-row" },
      field(t("posts.publishedAt"), publishedInput),
      field(t("posts.category"), categoryInput),
    ),
    field(t("posts.tags"), tagsBox),
    field(t("posts.fieldDescription"), descInput),
    field(t("posts.fieldImage"), imageInput),
    el(
      "div",
      { class: "row" },
      el("div", { class: "grow" }, field(t("posts.fieldTemplate"), templateSelect)),
      el("label", { class: "chk-row", style: { marginTop: "16px" } }, draftCheck, t("posts.createAsDraft")),
    ),
    el(
      "div",
      { class: "hint-box" },
      t("posts.createHint"),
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
    title: t("posts.createModalTitle"),
    wide: true,
    content: body,
    actions: [
      { label: t("common.cancel"), class: "ghost" },
      {
        label: t("posts.createAndEdit"),
        class: "primary",
        onClick: async () => {
          const title = titleInput.value.trim();
          if (!title) {
            toast(t("posts.titleRequired"), "error");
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
          toast(t("posts.created"), "success");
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
  view.appendChild(loadingState(t("posts.loadingPost")));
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
      previewFrame.srcdoc = `<p style='padding:20px;color:#b00'>${t("posts.previewFailed")}</p>`;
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
    el("button", { class: "btn xs ghost", onclick: () => insert("[", "](https://)", "链接文字") }, t("posts.toolbarLink")),
    el(
      "button",
      { class: "btn xs ghost", onclick: () => insert("![", "](https://)", "图片描述") },
      t("posts.toolbarImage"),
    ),
    el("button", { class: "btn xs ghost", onclick: () => insert("\n```bash\n", "\n```\n", "命令") }, t("posts.toolbarCode")),
    el("button", { class: "btn xs ghost", onclick: () => insert("- ", "", "列表项") }, t("posts.toolbarList")),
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
      t("posts.toolbarPreview"),
    ),
  );

  const bodyBlock = el("div", { class: "md-body" }, textarea, previewFrame);
  previewFrame.style.display = "none";

  const dirtyFlag = el(
    "span",
    { id: "dirtyFlag", class: "badge warn", style: { display: "none" } },
    t("posts.unsaved"),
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
      toast(t("posts.titleEmpty"), "error");
      return false;
    }
    try {
      await api("/posts", { method: "PUT", body: { relPath, data: payloadData, content: textarea.value } });
      dirty = false;
      dirtyFlag.style.display = "none";
      if (!silent) toast(t("posts.saved"), "success");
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
        title: t("posts.unsavedTitle"),
        message: t("posts.unsavedMessage"),
        confirmText: t("posts.discardAndBack"),
        danger: true,
      });
      if (!ok) return;
    }
    ctx.navigate("posts");
  };

  const openHistory = async () => {
    const result = await api("/posts/history", { query: { path: relPath } });
    const listBox = el("div", {});
    if (!result.items.length) listBox.appendChild(emptyState(t("posts.historyEmpty")));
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
            t("posts.view"),
          ),
          el(
            "button",
            {
              class: "btn xs",
              onclick: async () => {
                const ok = await confirmDialog({
                  title: t("posts.restoreHistoryTitle"),
                  message: t("posts.restoreConfirmMessage", { id: item.id }),
                  confirmText: t("posts.restore"),
                });
                if (!ok) return;
                await api("/posts/history/restore", {
                  method: "POST",
                  body: { path: relPath, id: item.id },
                });
                toast(t("posts.restored"), "success");
                ctx.navigate("posts", { edit: relPath });
              },
            },
            t("posts.restore"),
          ),
        ),
      );
    }
    modal({ title: t("posts.history"), wide: true, content: el("div", {}, listBox, viewer) });
  };

  const openRename = () => {
    const input = el("input", { type: "text", value: detail.shortPath });
    modal({
      title: t("posts.renameTitle"),
      content: el(
        "div",
        { class: "form-grid" },
        field(t("posts.renameField"), input, {
          hint: t("posts.renameHint"),
        }),
      ),
      actions: [
        { label: t("common.cancel"), class: "ghost" },
        {
          label: t("posts.renameConfirm"),
          class: "primary",
          onClick: async () => {
            const result = await api("/posts/rename", {
              method: "POST",
              body: { relPath, newPath: input.value.trim() },
            });
            toast(t("posts.renamed"), "success");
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
      field(t("posts.fieldTitleLabel"), titleInput, { required: true }),
      el(
        "div",
        { class: "form-row" },
        field(t("posts.fieldPublishedLabel"), publishedInput),
        field(t("posts.fieldUpdatedLabel"), updatedInput),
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
        t("posts.updateStampLabel"),
      ),
      field(t("posts.fieldCategoryLabel"), categoryInput),
      field(t("posts.fieldTagsLabel"), tagsBox),
      field(t("posts.fieldDescription"), descInput),
      field(t("posts.fieldImage"), imageInput),
      field("slug", slugInput, { hint: t("posts.slugHint") }),
      el(
        "div",
        { class: "row wrap", style: { gap: "14px" } },
        el("label", { class: "chk-row" }, draftCheck, t("posts.draftLabel")),
        el("label", { class: "chk-row" }, pinnedCheck, t("posts.pinnedLabel")),
        el("label", { class: "chk-row" }, commentCheck, t("posts.allowComments")),
      ),
      el(
        "details",
        {},
        el("summary", { class: "small muted", style: { cursor: "pointer", padding: "4px 0" } }, t("posts.moreFields")),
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
        el("div", { style: { marginTop: "4px" } }, t("posts.accessPath", { path: detail.urls.path })),
      ),
    ),
  );

  const actions = el(
    "div",
    { class: "editor-actions" },
    el("button", { class: "btn ghost", onclick: back }, t("posts.backToList")),
    el("button", { class: "btn primary", onclick: () => save() }, t("posts.saveShortcut")),
    el("button", { class: "btn", onclick: openHistory }, t("posts.history")),
    el("button", { class: "btn ghost", onclick: openRename }, t("posts.renameShort")),
    el("button", { class: "btn ghost", onclick: () => copyText(detail.urls.path) }, t("posts.copyPath")),
    el("div", { class: "spacer" }),
    el(
      "button",
      {
        class: "btn",
        onclick: async () => {
          const ok = await confirmDialog({
            title: t("posts.deleteTitle"),
            message: t("posts.deleteConfirmEditor", { title: detail.data.title }),
            confirmText: t("posts.moveToTrash"),
            danger: true,
          });
          if (!ok) return;
          await api("/posts", { method: "DELETE", body: { relPath, mode: "trash" } });
          toast(t("posts.movedToTrash"), "success");
          await loadAll();
          ctx.navigate("posts");
        },
      },
      t("posts.delete"),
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
          el("h2", {}, t("posts.bodyMarkdown")),
          el("span", { class: "tiny faint" }, t("posts.charCount", { count: textarea.value.length })),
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
