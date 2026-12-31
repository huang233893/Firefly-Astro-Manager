import { api } from "../api.js";
import { el, clear, badge, statTile, toast, loadingState, emptyState, tabs } from "../ui.js";

const state = { filter: "all", data: null };

const LEVEL_LABEL = { error: "错误", warn: "警告", info: "提示" };
const LEVEL_KIND = { error: "red", warn: "warn", info: "blue" };

function renderReport(view, ctx) {
  const data = state.data;
  const body = document.getElementById("reportBody");
  clear(body);

  const issues = data.issues.filter((item) => state.filter === "all" || item.level === state.filter);
  if (!issues.length) {
    body.appendChild(
      emptyState(state.filter === "all" ? "没有发现问题，博客内容很健康" : `没有${LEVEL_LABEL[state.filter]}级别的条目`),
    );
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
        el("th", {}, "级别"),
        el("th", {}, "规则"),
        el("th", {}, "文件"),
        el("th", {}, "说明"),
        el("th", { class: "right" }, "操作"),
      ),
    ),
    el(
      "tbody",
      {},
      issues.map((issue) => {
        const isPost = String(issue.file || "").startsWith("src/content/posts/");
        return el(
          "tr",
          {},
          el("td", {}, badge(LEVEL_LABEL[issue.level], LEVEL_KIND[issue.level])),
          el("td", { class: "tiny mono muted" }, issue.rule),
          el("td", { class: "tiny mono truncate", style: { maxWidth: "280px" }, title: issue.file }, issue.file || "—"),
          el("td", { class: "small" }, issue.message),
          el(
            "td",
            { class: "actions" },
            isPost
              ? el(
                  "button",
                  {
                    class: "btn xs",
                    onclick: () => ctx.navigate("posts", { edit: issue.file }),
                  },
                  "去编辑",
                )
              : null,
          ),
        );
      }),
    ),
  );
  body.appendChild(el("div", { class: "table-wrap" }, table));
}

async function run(view, ctx, button) {
  const body = document.getElementById("reportBody");
  body.replaceChildren(loadingState("正在检查全部文章…"));
  if (button) button.disabled = true;
  try {
    state.data = await api("/validate");
    const summary = state.data.summary;
    clear(document.getElementById("summaryBox"));
    document.getElementById("summaryBox").appendChild(
      el(
        "div",
        { class: "grid cols-4" },
        statTile("错误", summary.errors, "必须修复，否则构建可能失败", summary.errors ? "red" : "green"),
        statTile("警告", summary.warnings, "建议修复的元数据问题", summary.warnings ? "warn" : ""),
        statTile("提示", summary.infos, "可选优化项", ""),
        statTile("检查文章", summary.posts, `检查时间 ${new Date(state.data.checkedAt).toLocaleTimeString()}`, "accent"),
      ),
    );
    renderReport(view, ctx);
    toast(
      summary.errors
        ? `发现 ${summary.errors} 个错误`
        : `检查完成：${summary.warnings} 个警告 / ${summary.infos} 个提示`,
      summary.errors ? "error" : "success",
    );
  } catch (error) {
    body.replaceChildren(el("div", { class: "err-box" }, error.message));
  } finally {
    if (button) button.disabled = false;
  }
}

export async function mount(view, ctx) {
  view.appendChild(
    el(
      "div",
      { class: "toolbar" },
      el(
        "div",
        { class: "small muted" },
        "检查 frontmatter 必填项、日期格式、封面引用、重复标题 / slug、正文为空，以及项目结构与 git 状态。",
      ),
      el("div", { class: "spacer" }),
      el(
        "button",
        {
          class: "btn primary",
          onclick: (event) => run(view, ctx, event.currentTarget),
        },
        "重新检查",
      ),
    ),
  );
  view.appendChild(el("div", { id: "summaryBox", style: { marginBottom: "14px" } }));

  const filterBar = tabs(
    [
      { key: "all", label: "全部" },
      { key: "error", label: "错误" },
      { key: "warn", label: "警告" },
      { key: "info", label: "提示" },
    ],
    state.filter,
    (key) => {
      state.filter = key;
      const bar = document.querySelector(".tabs");
      const labels = { all: "全部", error: "错误", warn: "警告", info: "提示" };
      [...bar.children].forEach((child) => child.classList.toggle("active", child.textContent === labels[key]));
      renderReport(view, ctx);
    },
  );
  view.appendChild(filterBar);
  view.appendChild(el("div", { id: "reportBody" }, loadingState("正在检查…")));

  await run(view, ctx);
}
