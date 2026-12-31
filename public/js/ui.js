import { t } from "./i18n.js";

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "html") node.innerHTML = value;
    else if (key === "text") node.textContent = value;
    else if (key === "style" && typeof value === "object") Object.assign(node.style, value);
    else if (key === "dataset" && typeof value === "object") Object.assign(node.dataset, value);
    else if (key === "value") node.value = value;
    else if (key === "checked") node.checked = Boolean(value);
    else if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else node.setAttribute(key, value === true ? "" : String(value));
  }
  append(node, children);
  return node;
}

export function append(node, children) {
  for (const child of children.flat(4)) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function fmtDate(iso, withTime = true) {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  const pad = (n) => String(n).padStart(2, "0");
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  if (!withTime) return day;
  return `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fmtBytes(bytes) {
  if (!bytes && bytes !== 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function debounce(fn, wait = 260) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

export function toast(message, type = "info", timeout = 3200) {
  const root = document.getElementById("toasts");
  const node = el("div", { class: `toast ${type === "error" ? "err" : type === "success" ? "ok" : type}` }, String(message));
  root.appendChild(node);
  setTimeout(() => {
    node.style.transition = "opacity .2s, transform .2s";
    node.style.opacity = "0";
    node.style.transform = "translateY(6px)";
    setTimeout(() => node.remove(), 220);
  }, timeout);
}

let stopModalViewportSync = null;

/** 移动端浏览器工具栏与软键盘会改变 visualViewport，使弹窗始终贴合真实可视区域 */
function startModalViewportSync() {
  const vv = window.visualViewport;
  if (!vv || stopModalViewportSync) return;
  const root = document.documentElement;
  const apply = () => {
    root.style.setProperty("--modal-vv-height", `${Math.round(vv.height)}px`);
    root.style.setProperty("--modal-vv-top", `${Math.round(vv.offsetTop)}px`);
  };
  apply();
  vv.addEventListener("resize", apply);
  vv.addEventListener("scroll", apply);
  window.addEventListener("orientationchange", apply);
  stopModalViewportSync = () => {
    vv.removeEventListener("resize", apply);
    vv.removeEventListener("scroll", apply);
    window.removeEventListener("orientationchange", apply);
    root.style.removeProperty("--modal-vv-height");
    root.style.removeProperty("--modal-vv-top");
    stopModalViewportSync = null;
  };
}

export function modal({ title, content, actions = [], wide = false, onClose }) {
  const root = document.getElementById("modalRoot");
  const body = el("div", { class: "modal-body" }, content);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    mask.remove();
    // 最后一个弹窗关闭后恢复页面滚动与视口监听
    if (!document.querySelector(".modal-mask")) {
      document.documentElement.classList.remove("modal-open");
      document.body.classList.remove("modal-open");
      stopModalViewportSync?.();
    }
    onClose?.();
  };
  const foot = actions.length
    ? el(
        "div",
        { class: "modal-foot" },
        actions.map((action) =>
          el(
            "button",
            {
              class: `btn ${action.class || ""}`,
              onclick: async (event) => {
                const button = event.currentTarget;
                button.disabled = true;
                try {
                  const result = await action.onClick?.(close, button);
                  if (result !== false && action.autoClose !== false) close();
                } catch (error) {
                  toast(error.message || t("common.operationFailed"), "error");
                } finally {
                  button.disabled = false;
                }
              },
            },
            action.label,
          ),
        ),
      )
    : null;
  const dialog = el(
    "div",
    { class: `modal ${wide ? "wide" : ""}` },
    el(
      "div",
      { class: "modal-head" },
      el("h3", {}, title || ""),
      el("button", { class: "modal-close", onclick: close, title: t("common.close") }, "×"),
    ),
    body,
    foot,
  );
  const mask = el("div", { class: "modal-mask", onclick: (event) => event.target === mask && close() }, dialog);
  root.appendChild(mask);
  // 弹窗打开时锁定背景滚动（移动端弹窗内容较长时避免底层页面跟着滑动）
  document.documentElement.classList.add("modal-open");
  document.body.classList.add("modal-open");
  startModalViewportSync();
  return { close, body, dialog };
}

export function confirmDialog({ title = t("common.confirmTitle"), message, confirmText = t("common.confirm"), danger = false }) {
  return new Promise((resolve) => {
    let answered = false;
    const finish = (value) => {
      if (answered) return;
      answered = true;
      resolve(value);
    };
    const instance = modal({
      title,
      content: el("div", { class: "small", style: { lineHeight: "1.7" } }, message),
      actions: [
        { label: t("common.cancel"), class: "ghost", onClick: () => finish(false) },
        {
          label: confirmText,
          class: danger ? "danger" : "primary",
          onClick: () => finish(true),
        },
      ],
      onClose: () => finish(false),
    });
    return instance;
  });
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast(t("common.copied"), "success");
  } catch {
    toast(t("common.copyFailed"), "error");
  }
}

export function badge(text, kind = "gray") {
  return el("span", { class: `badge ${kind}` }, text);
}

export function statTile(label, value, hint, kind = "") {
  return el(
    "div",
    { class: `stat ${kind}` },
    el("div", { class: "label" }, label),
    el("div", { class: "value" }, String(value)),
    hint ? el("div", { class: "hint" }, hint) : null,
  );
}

export function emptyState(text) {
  return el("div", { class: "empty" }, text);
}

export function loadingState(text = t("common.loading")) {
  return el("div", { class: "loading" }, el("span", { class: "spinner" }), ` ${text}`);
}

export function tabs(items, active, onChange) {
  const bar = el("div", { class: "tabs" });
  for (const item of items) {
    bar.appendChild(
      el(
        "div",
        {
          class: `tab ${item.key === active ? "active" : ""}`,
          onclick: () => onChange(item.key),
        },
        item.label,
      ),
    );
  }
  return bar;
}

export function field(label, control, { hint, required } = {}) {
  return el(
    "label",
    { class: "field" },
    el("span", {}, label, required ? el("i", { class: "req" }, "*") : null),
    control,
    hint ? el("span", { class: "tiny faint" }, hint) : null,
  );
}

export function chipsInput(values, onChange, placeholder = t("common.chipsPlaceholder")) {
  const list = [...(values || [])];
  const wrap = el("div", { class: "chips-input" });
  const input = el("input", { type: "text", placeholder });
  const rerender = () => {
    [...wrap.querySelectorAll(".chip-tag")].forEach((node) => node.remove());
    for (const [index, value] of list.entries()) {
      wrap.insertBefore(
        el(
          "span",
          { class: "chip-tag" },
          value,
          el(
            "button",
            {
              type: "button",
              onclick: () => {
                list.splice(index, 1);
                rerender();
                onChange([...list]);
              },
            },
            "×",
          ),
        ),
        input,
      );
    }
  };
  const add = () => {
    const raw = input.value.trim();
    if (!raw) return;
    for (const part of raw.split(/[,，]/)) {
      const value = part.trim();
      if (value && !list.includes(value)) list.push(value);
    }
    input.value = "";
    rerender();
    onChange([...list]);
  };
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      add();
    }
    if (event.key === "Backspace" && !input.value && list.length) {
      list.pop();
      rerender();
      onChange([...list]);
    }
  });
  input.addEventListener("blur", add);
  wrap.appendChild(input);
  rerender();
  return wrap;
}
