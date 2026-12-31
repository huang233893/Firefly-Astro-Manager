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
  if (node.type === "object") return `{ ${node.children?.length || 0} 项 }`;
  if (node.type === "array") {
    const values = node.value;
    if (Array.isArray(values)) {
      const preview = values
        .slice(0, 3)
        .map((item) => (typeof item === "object" ? "{…}" : String(item)))
        .join(", ");
      return `[ ${preview}${values.length > 3 ? " …" : ""} ]`;
    }
    return "[ 表达式 ]";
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
    return detail.map((item) => `${item.line ? `第 ${item.line} 行：` : ""}${item.message}`).join("\n");
  }
  return error.message;
}

/** 列表里展示的当前值（只读预览） */
function valueText(node) {
  if (node.sensitive) return el("span", { class: "mono tiny faint" }, "••••••（已隐藏）");
  if (node.type === "boolean") {
    return el("span", { class: "mono tiny", style: { color: node.value ? "var(--accent-2)" : "var(--text-faint)" } }, node.value ? "true" : "false");
  }
  if (node.type === "null") return el("span", { class: "mono tiny faint" }, "null");
  if (node.type === "array") {
    if (Array.isArray(node.value)) return el("span", { class: "mono tiny" }, `[ ${node.value.length} 项 ]`);
    return el("span", { class: "mono tiny faint" }, "表达式");
  }
  if (node.type === "expression") return el("span", { class: "mono tiny faint truncate" }, String(node.code || ""));
  const text = String(node.value ?? "");
  return el(
    "span",
    { class: `mono tiny truncate ${text === "" ? "faint" : ""}`, title: text },
    text === "" ? "（空）" : text,
  );
}

/** 按字段类型生成弹窗里的编辑控件 */
function buildFieldEditor(node) {
  if (node.type === "boolean") {
    const box = el("input", { type: "checkbox", checked: Boolean(node.value) });
    const hint = el("span", { class: "tiny faint" }, node.value ? "当前为 true" : "当前为 false");
    box.addEventListener("change", () => {
      hint.textContent = box.checked ? "将保存为 true" : "将保存为 false";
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
    const input = el("input", { type: "text", placeholder: "留空保存为 null" });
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
        el("div", { class: "tiny faint" }, `共 ${count} 项；必须是合法 JSON 数组，对象数组（友链 / 导航菜单等）也可以`),
        errorBox,
      ),
      read: () => {
        try {
          const parsed = JSON.parse(textarea.value);
          if (!Array.isArray(parsed)) throw new Error("必须是 JSON 数组");
          errorBox.textContent = "";
          return parsed;
        } catch (error) {
          errorBox.textContent = `JSON 解析失败：${error.message}`;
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
  if (node.sensitive) input.placeholder = "已隐藏，填写新值保存即覆盖";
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
            "显示 / 隐藏",
          ),
          el("span", { class: "tiny faint" }, "敏感字段：内容默认隐藏，直接填写新值保存即可覆盖"),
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
      el("div", { class: "tiny faint mono", style: { wordBreak: "break-all" } }, `${pathText}（第 ${node.line} 行）`),
      editor.control,
      el(
        "details",
        { class: "cfg-source" },
        el("summary", { class: "tiny faint", style: { cursor: "pointer", padding: "4px 0" } }, "查看当前源码"),
        el("pre", { class: "codeblock tiny", style: { marginTop: "6px", maxHeight: "180px" } }, node.code || "—"),
      ),
    ),
    actions: [
      { label: "取消", class: "ghost", onClick: () => {} },
      {
        label: "保存",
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
          toast(`已写入 ${state.detail.file}`, "success", 2000);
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
      el("span", {}, `${node.label && node.label !== node.key ? `${node.label} · ` : ""}第 ${node.line} 行`),
    ),
  );

  if (!canEdit) {
    row.appendChild(
      el("div", { class: "lv-value" }, el("div", { class: "codeblock tiny", style: { maxHeight: "120px" } }, node.code || "—")),
    );
    row.appendChild(
      el("div", { class: "tiny faint lv-actions" }, node.type === "object" ? "" : "需源码模式修改"),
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
        "编辑",
      ),
      el(
        "button",
        {
          class: "btn xs ghost",
          title: "复制字段路径",
          onclick: (event) => {
            event.stopPropagation();
            navigator.clipboard.writeText(node.path.join("."));
            toast("已复制字段路径", "success", 1500);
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
        el("div", { class: "tiny faint", style: { marginBottom: "6px" } }, "该项包含表达式元素，仅支持源码模式编辑"),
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
    container.appendChild(emptyState("该配置没有结构化内容"));
    return;
  }
  const rerender = () => {
    renderTree(container, ctx);
  };
  container.appendChild(
    el(
      "div",
      { class: "hint-box", style: { marginBottom: "10px" } },
      `正在编辑 ${state.detail.file} » ${state.detail.exportName}。修改会做 TypeScript 语法校验并自动备份原文件，注释与排版保持不变；敏感字段（token / password）会默认隐藏。`,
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
      diagnostics.appendChild(el("div", { class: "tiny", style: { color: "var(--accent-2)" } }, "✓ TypeScript 语法检查通过"));
      return;
    }
    for (const item of items) {
      diagnostics.appendChild(el("div", { class: "err-box tiny" }, `${item.line ? `第 ${item.line} 行：` : ""}${item.message}`));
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
                toast("源码已保存（已通过语法校验）", "success");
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
          "保存到文件",
        ),
        el(
          "button",
          {
            class: "btn ghost",
            onclick: async () => {
              const ok = await confirmDialog({
                title: "放弃修改",
                message: "重新从磁盘读取该文件，未保存的修改会丢失。",
                confirmText: "重新加载",
              });
              if (!ok) return;
              renderRaw(container, ctx);
            },
          },
          "重新加载",
        ),
        el("div", { class: "spacer" }),
        el("span", { class: "tiny faint" }, `文件内容 ${textarea.value.length} 字符`),
      ),
      textarea,
      diagnostics,
    ),
  );
}

async function openModule(ctx, file, exportName) {
  const body = document.getElementById("cfgBody");
  if (!body) return;
  body.replaceChildren(loadingState("正在解析配置…"));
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
            `${module.file} · ${module.fieldCount} 项${module.diagnostics ? " · 语法异常" : ""}${
              module.file === "friendsConfig.ts" ? " · 也可在「友链管理」可视化编辑" : ""
            }`,
          ),
        ),
      );
    }
  }

  const body = el("div", { class: "card", id: "cfgBody" }, loadingState("选择左侧配置…"));
  const titleBox = el(
    "div",
    { class: "card-title", style: { marginBottom: "8px" } },
    el("h2", { id: "cfgTitle" }, "配置项"),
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
      "结构化",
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
      "源码",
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
              title: `${state.detail.file}（只读预览）`,
              wide: true,
              content: el("pre", { class: "codeblock", style: { maxHeight: "65vh" } }, result.raw),
            }),
          );
        },
      },
      "查看原文",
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
            "提示：结构化编辑只会替换目标字面量本身，原文件的注释、导入与格式不会被重写。",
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
