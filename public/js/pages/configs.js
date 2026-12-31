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
} from "../ui.js";

const state = {
  modules: [],
  files: [],
  active: null,
  detail: null,
  mode: "tree",
  expanded: new Set(),
};

function summarize(node) {
  if (node.type === "object") return t("configs.summaryObject", { count: node.children?.length || 0 });
  if (node.type === "array") {
    const values = node.value;
    if (Array.isArray(values)) {
      const preview = values
        .slice(0, 3)
        .map((item) => (typeof item === "object" ? "{…}" : String(item)))
        .join(", ");
      return `[ ${preview}${values.length > 3 ? " …" : ""} ]`;
    }
    return t("configs.arrayExpressionPreview");
  }
  if (node.type === "expression") return String(node.code || "").slice(0, 40);
  if (node.type === "boolean") return node.value ? "true" : "false";
  if (node.type === "null") return "null";
  const value = node.value === undefined ? "" : String(node.value);
  return value.length > 40 ? `${value.slice(0, 40)}…` : value;
}

async function writeValue(node, value) {
  state.detail = await api("/configs/value", {
    method: "POST",
    body: {
      file: state.detail.file,
      exportName: state.detail.exportName,
      path: node.path,
      value,
    },
  });
}

function errorMessage(error) {
  const detail = error.payload?.detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) =>
        item.line ? t("configs.lineMessage", { line: item.line, message: item.message }) : item.message,
      )
      .join("\n");
  }
  return error.message;
}

/** 列表里展示的当前值（只读预览） */
function valueText(node) {
  if (node.sensitive) return el("span", { class: "mono tiny faint" }, t("configs.sensitiveHidden"));
  if (node.type === "boolean") {
    return el("span", { class: "mono tiny", style: { color: node.value ? "var(--accent-2)" : "var(--text-faint)" } }, node.value ? "true" : "false");
  }
  if (node.type === "null") return el("span", { class: "mono tiny faint" }, "null");
  if (node.type === "array") {
    if (Array.isArray(node.value))
      return el("span", { class: "mono tiny" }, t("configs.arrayCount", { count: node.value.length }));
    return el("span", { class: "mono tiny faint" }, t("configs.expression"));
  }
  if (node.type === "expression") return el("span", { class: "mono tiny faint truncate" }, String(node.code || ""));
  const text = String(node.value ?? "");
  return el(
    "span",
    { class: `mono tiny truncate ${text === "" ? "faint" : ""}`, title: text },
    text === "" ? t("configs.emptyValue") : text,
  );
}

/** 按字段类型生成弹窗里的编辑控件 */
function buildFieldEditor(node) {
  if (node.type === "boolean") {
    const box = el("input", { type: "checkbox", checked: Boolean(node.value) });
    const hint = el(
      "span",
      { class: "tiny faint" },
      node.value ? t("configs.currentTrue") : t("configs.currentFalse"),
    );
    box.addEventListener("change", () => {
      hint.textContent = box.checked ? t("configs.willSaveTrue") : t("configs.willSaveFalse");
    });
    return {
      control: el("label", { class: "chk-row", style: { minHeight: "34px" } }, box, hint),
      read: () => box.checked,
    };
  }
  if (node.type === "number") {
    const input = el("input", { type: "number", value: node.value });
    return { control: input, read: () => Number(input.value) };
  }
  if (node.type === "null") {
    const input = el("input", { type: "text", placeholder: t("configs.nullPlaceholder") });
    return { control: input, read: () => (input.value === "" ? null : input.value) };
  }
  if (node.type === "array") {
    const textarea = el("textarea", { class: "json-box mono", rows: 12 });
    textarea.value = node.value === undefined ? node.code || "" : JSON.stringify(node.value, null, 2);
    const count = Array.isArray(node.value) ? node.value.length : node.items?.length || 0;
    const errorBox = el("div", { class: "tiny", style: { color: "var(--danger)" } });
    return {
      control: el(
        "div",
        { class: "col", style: { gap: "6px" } },
        textarea,
        el("div", { class: "tiny faint" }, t("configs.arrayHelp", { count })),
        errorBox,
      ),
      read: () => {
        try {
          const parsed = JSON.parse(textarea.value);
          if (!Array.isArray(parsed)) throw new Error(t("configs.arrayMustBeJson"));
          errorBox.textContent = "";
          return parsed;
        } catch (error) {
          errorBox.textContent = t("configs.jsonParseFailed", { message: error.message });
          throw new Error(errorBox.textContent);
        }
      },
    };
  }

  const text = String(node.value ?? "");
  const multiline = text.length > 60 || text.includes("\n");
  const input = multiline
    ? el("textarea", { rows: Math.min(14, Math.max(4, text.split("\n").length + 1)), class: "mono" })
    : el("input", { type: node.sensitive ? "password" : "text" });
  input.value = text;
  if (node.sensitive) input.placeholder = t("configs.sensitivePlaceholder");
  const control = node.sensitive
    ? el(
        "div",
        { class: "col", style: { gap: "6px" } },
        input,
        el(
          "div",
          { class: "row" },
          el(
            "button",
            {
              type: "button",
              class: "btn xs ghost",
              onclick: () => {
                input.type = input.type === "password" ? "text" : "password";
              },
            },
            t("configs.toggleVisibility"),
          ),
          el("span", { class: "tiny faint" }, t("configs.sensitiveHint")),
        ),
      )
    : input;
  return { control, read: () => input.value };
}

/** 打开单字段编辑弹窗（移动端 / 桌面端统一入口） */
function openEditor(node, rerender) {
  const editor = buildFieldEditor(node);
  const pathText = `${state.detail.file} » ${state.detail.exportName} » ${node.path.join(".")}`;
  modal({
    title: `${node.key}${node.label && node.label !== node.key ? ` · ${node.label}` : ""}`,
    wide: true,
    content: el(
      "div",
      { class: "col", style: { gap: "10px" } },
      el("div", { class: "tiny faint mono", style: { wordBreak: "break-all" } }, t("configs.pathLine", { path: pathText, line: node.line })),
      editor.control,
      el(
        "details",
        { class: "cfg-source" },
        el("summary", { class: "tiny faint", style: { cursor: "pointer", padding: "4px 0" } }, t("configs.viewSource")),
        el("pre", { class: "codeblock tiny", style: { marginTop: "6px", maxHeight: "180px" } }, node.code || "—"),
      ),
    ),
    actions: [
      { label: t("configs.cancel"), class: "ghost", onClick: () => {} },
      {
        label: t("configs.save"),
        class: "primary",
        onClick: async () => {
          let value;
          try {
            value = editor.read();
          } catch (error) {
            toast(error.message, "error", 5000);
            return false;
          }
          try {
            await writeValue(node, value);
          } catch (error) {
            throw new Error(errorMessage(error));
          }
          toast(t("configs.written", { file: state.detail.file }), "success", 2000);
          rerender?.();
        },
      },
    ],
  });
}

function renderLeaf(node, level, rerender) {
  const canEdit = node.editable && node.type !== "object";
  const row = el(
    "div",
    {
      class: `tree-leaf ${canEdit ? "editable" : ""}`,
      style: { paddingLeft: `${level * 10 + 10}px` },
    },
    el(
      "div",
      { class: "lv-label" },
      el("b", { title: node.path.join(".") }, String(node.key)),
      el(
        "span",
        {},
        node.label && node.label !== node.key
          ? t("configs.labelWithLine", { label: node.label, line: node.line })
          : t("configs.lineNumber", { line: node.line }),
      ),
    ),
  );

  if (!canEdit) {
    row.appendChild(
      el("div", { class: "lv-value" }, el("div", { class: "codeblock tiny", style: { maxHeight: "120px" } }, node.code || "—")),
    );
    row.appendChild(
      el("div", { class: "tiny faint lv-actions" }, node.type === "object" ? "" : t("configs.needRawMode")),
    );
    return row;
  }

  row.appendChild(el("div", { class: "lv-value" }, valueText(node)));
  row.appendChild(
    el(
      "div",
      { class: "lv-actions" },
      el(
        "button",
        {
          class: "btn xs",
          onclick: (event) => {
            event.stopPropagation();
            openEditor(node, rerender);
          },
        },
        t("configs.edit"),
      ),
      el(
        "button",
        {
          class: "btn xs ghost",
          title: t("configs.copyPathTitle"),
          onclick: (event) => {
            event.stopPropagation();
            navigator.clipboard.writeText(node.path.join("."));
            toast(t("configs.copyPathDone"), "success", 1500);
          },
        },
        "⧉",
      ),
    ),
  );
  row.addEventListener("click", () => openEditor(node, rerender));
  return row;
}

function renderNode(node, level, container, rerender) {
  if (node.type !== "object" && !(node.type === "array" && node.items?.length && !node.editable)) {
    container.appendChild(renderLeaf(node, level, rerender));
    return;
  }

  const key = node.path.join(".") || node.key;
  const isOpen = state.expanded.has(key) || level === 0;
  const childrenBox = el("div", { class: "tree-children", style: { display: isOpen ? "block" : "none" } });
  const nodeBox = el("div", { class: "tree-node" });
  const head = el(
    "div",
    { class: "tree-head", style: { paddingLeft: `${level * 10 + 10}px` } },
    el("span", { class: "caret" }, isOpen ? "▾" : "▸"),
    el("span", { class: "k" }, String(node.key)),
    el("span", { class: "lv" }, node.label && node.label !== node.key ? node.label : node.type),
    el("span", { class: "preview" }, summarize(node)),
  );
  head.addEventListener("click", () => {
    const open = childrenBox.style.display !== "none";
    childrenBox.style.display = open ? "none" : "block";
    head.querySelector(".caret").textContent = open ? "▸" : "▾";
    if (open) state.expanded.delete(key);
    else state.expanded.add(key);
  });
  nodeBox.appendChild(head);
  if (node.type === "object") {
    for (const child of node.children || []) renderNode(child, level + 1, childrenBox, rerender);
  } else {
    childrenBox.appendChild(
      el(
        "div",
        { style: { padding: "6px 0 10px 10px" } },
        el("div", { class: "tiny faint", style: { marginBottom: "6px" } }, t("configs.expressionRawOnly")),
        el("pre", { class: "codeblock tiny", style: { maxHeight: "220px" } }, node.code || ""),
      ),
    );
  }
  nodeBox.appendChild(childrenBox);
  container.appendChild(nodeBox);
}

function renderTree(container, ctx) {
  clear(container);
  const tree = state.detail.tree;
  if (!tree) {
    container.appendChild(emptyState(t("configs.noTree")));
    return;
  }
  const rerender = () => {
    renderTree(container, ctx);
  };
  container.appendChild(
    el(
      "div",
      { class: "hint-box", style: { marginBottom: "10px" } },
      t("configs.editingHint", { file: state.detail.file, exportName: state.detail.exportName }),
    ),
  );
  const treeBox = el("div", { class: "tree" });
  if (tree.type === "object") {
    for (const child of tree.children || []) renderNode(child, 0, treeBox, rerender);
  } else {
    renderNode(tree, 0, treeBox, rerender);
  }
  container.appendChild(treeBox);
}

async function renderRaw(container, ctx) {
  clear(container);
  const result = await api("/configs/raw", { query: { file: `src/config/${state.detail.file}` } });
  const textarea = el("textarea", {
    class: "codeblock mono",
    spellcheck: "false",
    style: { minHeight: "60vh", whiteSpace: "pre", fontSize: "12.5px", padding: "12px" },
  });
  textarea.value = result.raw;
  const diagnostics = el("div", { class: "col", style: { gap: "4px" } });
  const showDiagnostics = (items) => {
    clear(diagnostics);
    if (!items.length) {
      diagnostics.appendChild(el("div", { class: "tiny", style: { color: "var(--accent-2)" } }, t("configs.tsCheckPassed")));
      return;
    }
    for (const item of items) {
      diagnostics.appendChild(
        el(
          "div",
          { class: "err-box tiny" },
          item.line ? t("configs.lineMessage", { line: item.line, message: item.message }) : item.message,
        ),
      );
    }
  };
  showDiagnostics(result.diagnostics || []);
  container.appendChild(
    el(
      "div",
      { class: "col" },
      el(
        "div",
        { class: "row" },
        el(
          "button",
          {
            class: "btn primary",
            onclick: async () => {
              try {
                await api("/configs/raw", {
                  method: "PUT",
                  body: { file: `src/config/${state.detail.file}`, raw: textarea.value },
                });
                toast(t("configs.rawSaved"), "success");
                const again = await api("/configs/raw", { query: { file: `src/config/${state.detail.file}` } });
                showDiagnostics(again.diagnostics || []);
                openModule(ctx, state.detail.file, state.detail.exportName);
              } catch (error) {
                const detail = error.payload?.detail;
                if (Array.isArray(detail)) showDiagnostics(detail);
                toast(error.message, "error", 6000);
              }
            },
          },
          t("configs.saveToFile"),
        ),
        el(
          "button",
          {
            class: "btn ghost",
            onclick: async () => {
              const ok = await confirmDialog({
                title: t("configs.discardTitle"),
                message: t("configs.discardMessage"),
                confirmText: t("configs.reload"),
              });
              if (!ok) return;
              renderRaw(container, ctx);
            },
          },
          t("configs.reload"),
        ),
        el("div", { class: "spacer" }),
        el("span", { class: "tiny faint" }, t("configs.fileChars", { count: textarea.value.length })),
      ),
      textarea,
      diagnostics,
    ),
  );
}

async function openModule(ctx, file, exportName) {
  const body = document.getElementById("cfgBody");
  if (!body) return;
  body.replaceChildren(loadingState(t("configs.parsing")));
  try {
    state.detail = await api("/configs/one", { query: { file, export: exportName } });
    for (const item of document.querySelectorAll(".cfg-item")) {
      item.classList.toggle("active", item.dataset.file === file && item.dataset.export === exportName);
    }
    document.getElementById("cfgTitle").textContent = `${state.detail.file} · ${state.detail.exportName}`;
    document.getElementById("cfgDesc").textContent = state.detail.desc || "";
    if (state.mode === "raw") await renderRaw(body, ctx);
    else renderTree(body, ctx);
    history.replaceState(null, "", `#/configs?file=${encodeURIComponent(file)}&export=${encodeURIComponent(exportName)}`);
  } catch (error) {
    body.replaceChildren(el("div", { class: "err-box" }, error.message));
  }
}

export async function mount(view, ctx) {
  const data = await api("/configs");
  state.modules = data.modules;
  state.files = data.files;
  state.expanded = new Set();

  const list = el("div", { class: "card cfg-list" });
  const groups = new Map();
  for (const module of state.modules) {
    if (!groups.has(module.group)) groups.set(module.group, []);
    groups.get(module.group).push(module);
  }
  for (const [group, items] of groups) {
    list.appendChild(el("div", { class: "cfg-group" }, group));
    for (const module of items) {
      list.appendChild(
        el(
          "div",
          {
            class: "cfg-item",
            dataset: { file: module.file, export: module.exportName },
            onclick: () => openModule(ctx, module.file, module.exportName),
          },
          el("b", {}, module.label),
          el(
            "span",
            {},
            `${t("configs.moduleMeta", { file: module.file, count: module.fieldCount })}${
              module.diagnostics ? t("configs.diagnosticsSuffix") : ""
            }${module.file === "friendsConfig.ts" ? t("configs.friendsEditSuffix") : ""}`,
          ),
        ),
      );
    }
  }

  const body = el("div", { class: "card", id: "cfgBody" }, loadingState(t("configs.selectConfig")));
  const titleBox = el(
    "div",
    { class: "card-title", style: { marginBottom: "8px" } },
    el("h2", { id: "cfgTitle" }, t("configs.title")),
    el("span", { id: "cfgDesc", class: "tiny faint" }, ""),
  );

  const modeButtons = el(
    "div",
    { class: "row", style: { gap: "6px" } },
    el(
      "button",
      {
        class: "btn sm",
        id: "modeTree",
        onclick: async () => {
          state.mode = "tree";
          document.getElementById("modeTree").classList.add("primary");
          document.getElementById("modeRaw").classList.remove("primary");
          if (state.detail) renderTree(body, ctx);
        },
      },
      t("configs.modeTree"),
    ),
    el(
      "button",
      {
        class: "btn sm ghost",
        id: "modeRaw",
        onclick: async () => {
          state.mode = "raw";
          document.getElementById("modeRaw").classList.add("primary");
          document.getElementById("modeTree").classList.remove("primary");
          if (state.detail) await renderRaw(body, ctx);
        },
      },
      t("configs.modeRaw"),
    ),
    el(
      "button",
      {
        class: "btn sm ghost",
        onclick: () => {
          if (!state.detail) return;
          const raw = api("/configs/raw", { query: { file: `src/config/${state.detail.file}` } });
          raw.then((result) =>
            modal({
              title: t("configs.readOnlyPreview", { file: state.detail.file }),
              wide: true,
              content: el("pre", { class: "codeblock", style: { maxHeight: "65vh" } }, result.raw),
            }),
          );
        },
      },
      t("configs.viewRaw"),
    ),
  );
  modeButtons.querySelector("#modeTree").classList.add("primary");

  view.appendChild(
    el(
      "div",
      { class: "cfg-layout" },
      list,
      el(
        "div",
        {},
        el(
          "div",
          { class: "card", style: { marginBottom: "12px", padding: "12px 14px" } },
          el(
            "div",
            { class: "row wrap" },
            titleBox,
            el("div", { class: "spacer" }),
            modeButtons,
          ),
          el(
            "div",
            { class: "tiny faint" },
            t("configs.tipNote"),
          ),
        ),
        body,
      ),
    ),
  );

  const initial = ctx.params.get("file");
  const initialExport = ctx.params.get("export");
  const first =
    state.modules.find(
      (item) => item.file === initial && (!initialExport || item.exportName === initialExport),
    ) || state.modules[0];
  if (first) await openModule(ctx, first.file, first.exportName);
}
