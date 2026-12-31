import { api } from "../api.js";
import { el, clear, badge, statTile, toast, loadingState, emptyState, tabs } from "../ui.js";
import { t } from "../i18n.js";

const state = { filter: "all", data: null };

const LEVEL_LABEL = { error: "validate.levelError", warn: "validate.levelWarn", info: "validate.levelInfo" };
const LEVEL_KIND = { error: "red", warn: "warn", info: "blue" };

function renderReport(view, ctx) {
  const data = state.data;
  const body = document.getElementById("reportBody");
  clear(body);

  const issues = data.issues.filter((item) => state.filter === "all" || item.level === state.filter);
  if (!issues.length) {
    body.appendChild(
      emptyState(
        state.filter === "all"
          ? t("validate.noIssues")
          : t("validate.noLevelIssues", { level: t(LEVEL_LABEL[state.filter]) }),
      ),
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
        el("th", {}, t("validate.colLevel")),
        el("th", {}, t("validate.colRule")),
        el("th", {}, t("validate.colFile")),
        el("th", {}, t("validate.colMessage")),
        el("th", { class: "right" }, t("validate.colActions")),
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
          el("td", {}, badge(t(LEVEL_LABEL[issue.level]), LEVEL_KIND[issue.level])),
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
                  t("validate.editButton"),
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
  body.replaceChildren(loadingState(t("validate.checkingAll")));
  if (button) button.disabled = true;
  try {
    state.data = await api("/validate");
    const summary = state.data.summary;
    clear(document.getElementById("summaryBox"));
    document.getElementById("summaryBox").appendChild(
      el(
        "div",
        { class: "grid cols-4" },
        statTile(t("validate.levelError"), summary.errors, t("validate.errorsHint"), summary.errors ? "red" : "green"),
        statTile(t("validate.levelWarn"), summary.warnings, t("validate.warningsHint"), summary.warnings ? "warn" : ""),
        statTile(t("validate.levelInfo"), summary.infos, t("validate.infosHint"), ""),
        statTile(
          t("validate.checkedPosts"),
          summary.posts,
          t("validate.checkedAt", { time: new Date(state.data.checkedAt).toLocaleTimeString() }),
          "accent",
        ),
      ),
    );
    renderReport(view, ctx);
    toast(
      summary.errors
        ? t("validate.foundErrors", { count: summary.errors })
        : t("validate.checkComplete", { warnings: summary.warnings, infos: summary.infos }),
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
        t("validate.description"),
      ),
      el("div", { class: "spacer" }),
      el(
        "button",
        {
          class: "btn primary",
          onclick: (event) => run(view, ctx, event.currentTarget),
        },
        t("validate.recheck"),
      ),
    ),
  );
  view.appendChild(el("div", { id: "summaryBox", style: { marginBottom: "14px" } }));

  const getFilterLabels = () => ({
    all: t("validate.all"),
    error: t("validate.levelError"),
    warn: t("validate.levelWarn"),
    info: t("validate.levelInfo"),
  });
  const labels = getFilterLabels();
  const filterBar = tabs(
    [
      { key: "all", label: labels.all },
      { key: "error", label: labels.error },
      { key: "warn", label: labels.warn },
      { key: "info", label: labels.info },
    ],
    state.filter,
    (key) => {
      state.filter = key;
      const bar = document.querySelector(".tabs");
      const current = getFilterLabels();
      [...bar.children].forEach((child) => child.classList.toggle("active", child.textContent === current[key]));
      renderReport(view, ctx);
    },
  );
  view.appendChild(filterBar);
  view.appendChild(el("div", { id: "reportBody" }, loadingState(t("validate.checking"))));

  await run(view, ctx);
}
