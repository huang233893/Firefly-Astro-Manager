import { api } from "../api.js";
import { t } from "../i18n.js";
import {
  el,
  clear,
  badge,
  fmtBytes,
  fmtDate,
  toast,
  modal,
  confirmDialog,
  loadingState,
  emptyState,
  field,
  statTile,
} from "../ui.js";

const state = { items: [], summary: null };

async function load(view, ctx) {
  const body = document.getElementById("backupBody");
  body.replaceChildren(loadingState(t("backups.loading")));
  const result = await api("/backups");
  state.items = result.items;
  state.summary = result.summary;
  clear(body);

  const summaryBox = document.getElementById("backupSummary");
  if (summaryBox) {
    clear(summaryBox);
    summaryBox.appendChild(
      el(
        "div",
        { class: "grid cols-3" },
        statTile(t("backups.countLabel"), result.summary.count, t("backups.countHint")),
        statTile(t("backups.sizeLabel"), fmtBytes(result.summary.totalSize), t("backups.sizeHint")),
        statTile(
          t("backups.latestLabel"),
          result.summary.latest ? fmtDate(result.summary.latest.createdAt) : "—",
          result.summary.latest ? result.summary.latest.label : t("backups.noBackups"),
          "green",
        ),
      ),
    );
  }

  if (!state.items.length) {
    body.appendChild(emptyState(t("backups.empty")));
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
        el("th", {}, t("backups.colId")),
        el("th", {}, t("backups.colLabel")),
        el("th", {}, t("backups.colContents")),
        el("th", {}, t("backups.colSize")),
        el("th", { class: "right" }, t("backups.colActions")),
      ),
    ),
    el(
      "tbody",
      {},
      state.items.map((item) =>
        el(
          "tr",
          {},
          el("td", { class: "mono tiny" }, item.id),
          el("td", { class: "small" }, item.label || "—"),
          el(
            "td",
            {},
            el(
              "div",
              { class: "taglist" },
              item.items.slice(0, 4).map((rel) => badge(rel.replace("src/", ""), "gray")),
              item.items.length > 4 ? el("span", { class: "tiny faint" }, `+${item.items.length - 4}`) : null,
            ),
          ),
          el("td", { class: "small muted" }, fmtBytes(item.size)),
          el(
            "td",
            { class: "actions" },
            el("button", { class: "btn xs ghost", onclick: () => showDetail(item) }, t("backups.detailBtn")),
            el(
              "button",
              {
                class: "btn xs",
                onclick: async () => {
                  const ok = await confirmDialog({
                    title: t("backups.restoreTitle"),
                    message: t("backups.restoreConfirm", { id: item.id }),
                    confirmText: t("backups.restoreConfirmText"),
                    danger: true,
                  });
                  if (!ok) return;
                  try {
                    const result = await api("/backups/restore", { method: "POST", body: { id: item.id } });
                    toast(t("backups.restored", { count: result.restored.length }), "success");
                    await load(view, ctx);
                    await ctx.refreshShell();
                  } catch (error) {
                    toast(error.message, "error", 8000);
                  }
                },
              },
              t("backups.restoreBtn"),
            ),
            el(
              "button",
              {
                class: "btn xs danger",
                onclick: async () => {
                  const ok = await confirmDialog({
                    title: t("backups.deleteTitle"),
                    message: t("backups.deleteConfirm", { id: item.id }),
                    confirmText: t("backups.deleteBtn"),
                    danger: true,
                  });
                  if (!ok) return;
                  await api(`/backups/${item.id}`, { method: "DELETE" });
                  toast(t("backups.deleted"), "success");
                  await load(view, ctx);
                },
              },
              t("backups.deleteBtn"),
            ),
          ),
        ),
      ),
    ),
  );
  body.appendChild(el("div", { class: "table-wrap" }, table));
}

function showDetail(item) {
  modal({
    title: t("backups.detailTitle", { id: item.id }),
    content: el(
      "div",
      {},
      el(
        "dl",
        { class: "kv" },
        el("dt", {}, t("backups.createdAt")), el("dd", {}, fmtDate(item.createdAt)),
        el("dt", {}, t("backups.blogPath")), el("dd", { class: "mono tiny" }, item.blogRoot),
        el("dt", {}, t("backups.size")), el("dd", {}, fmtBytes(item.size)),
      ),
      el("div", { class: "card-title", style: { marginTop: "14px" } }, el("h2", {}, t("backups.included"))),
      el("pre", { class: "codeblock" }, item.items.join("\n")),
    ),
  });
}

export async function mount(view, ctx) {
  const labelInput = el("input", { type: "text", placeholder: t("backups.labelPlaceholder") });

  view.appendChild(
    el(
      "div",
      { class: "card", style: { marginBottom: "14px" } },
      el("div", { class: "card-title" }, el("h2", {}, t("backups.createTitle"))),
      el(
        "div",
        { class: "row wrap" },
        el("div", { style: { minWidth: "260px", flex: "1" } }, field(t("backups.labelField"), labelInput)),
        el(
          "button",
          {
            class: "btn primary",
            style: { marginTop: "18px" },
            onclick: async () => {
              toast(t("backups.packing"), "info");
              try {
                const result = await api("/backups", {
                  method: "POST",
                  body: { label: labelInput.value.trim() || t("backups.manualBackup") },
                });
                toast(t("backups.complete", { id: result.id }), "success");
                labelInput.value = "";
                await load(view, ctx);
                await ctx.refreshShell();
              } catch (error) {
                toast(error.message, "error", 6000);
              }
            },
          },
          t("backups.backupNow"),
        ),
        el(
          "button",
          {
            class: "btn ghost",
            style: { marginTop: "18px" },
            onclick: async () => {
              await api("/open-folder", { method: "POST", body: {} });
            },
          },
          t("backups.openBlogDir"),
        ),
      ),
      el(
        "div",
        { class: "hint-box", style: { marginTop: "10px" } },
        t("backups.hint"),
      ),
    ),
  );

  view.appendChild(el("div", { id: "backupSummary", style: { marginBottom: "14px" } }));
  view.appendChild(el("div", { id: "backupBody" }, loadingState(t("backups.loading"))));

  const trashBox = el("div", { class: "card", style: { marginTop: "14px" } });
  let trashItems = [];
  const trashCount = el("span", { class: "tiny faint" });
  const clearTrashButton = el(
    "button",
    {
      class: "btn xs danger",
      disabled: true,
      onclick: async () => {
        const count = trashItems.length;
        const ok = await confirmDialog({
          title: t("backups.clearTrashTitle"),
          message: t("backups.clearTrashConfirm", { count }),
          confirmText: t("backups.clearTrashBtn"),
          danger: true,
        });
        if (!ok) return;
        clearTrashButton.disabled = true;
        try {
          const result = await api("/posts/trash/clear", { method: "POST", body: {} });
          toast(t("backups.trashCleared", { count: result.removed }), "success");
          await loadTrash();
        } catch (error) {
          toast(error.message, "error", 6000);
          clearTrashButton.disabled = false;
        }
      },
    },
    t("backups.clearTrashBtn"),
  );
  trashBox.appendChild(
    el(
      "div",
      { class: "card-title" },
      el("h2", {}, t("backups.trashTitle")),
      el("div", { class: "row", style: { gap: "8px" } }, trashCount, clearTrashButton),
    ),
  );
  const trashBody = el("div", {});
  trashBox.appendChild(trashBody);
  view.appendChild(trashBox);

  const loadTrash = async () => {
    const result = await api("/posts/trash");
    trashItems = result.items || [];
    clear(trashBody);
    trashCount.textContent = trashItems.length ? t("backups.trashCount", { count: trashItems.length }) : "";
    clearTrashButton.disabled = trashItems.length === 0;
    if (!trashItems.length) {
      trashBody.appendChild(emptyState(t("backups.trashEmpty")));
      return;
    }
    for (const item of trashItems) {
      const restoreButton = el(
        "button",
        {
          class: "btn xs",
          onclick: async () => {
            try {
              await api("/posts/trash/restore", {
                method: "POST",
                body: { relPath: item.relPath, target: item.target },
              });
              toast(t("backups.restoredToOriginal"), "success");
              await loadTrash();
              await ctx.refreshShell();
            } catch (error) {
              toast(error.message, "error", 6000);
            }
          },
        },
        t("backups.restoreBtn"),
      );
      const deleteButton = el(
        "button",
        {
          class: "btn xs danger",
          onclick: async () => {
            const ok = await confirmDialog({
              title: t("backups.permanentDeleteTitle"),
              message: t("backups.permanentDeleteConfirm", { path: item.relPath }),
              confirmText: t("backups.permanentDeleteBtn"),
              danger: true,
            });
            if (!ok) return;
            deleteButton.disabled = true;
            try {
              await api("/posts/trash/delete", {
                method: "POST",
                body: { target: item.target },
              });
              toast(t("backups.permanentlyDeleted"), "success");
              await loadTrash();
            } catch (error) {
              toast(error.message, "error", 6000);
              deleteButton.disabled = false;
            }
          },
        },
        t("backups.deleteBtn"),
      );
      trashBody.appendChild(
        el(
          "div",
          { class: "trash-row" },
          el(
            "div",
            { class: "trash-main" },
            badge(t("backups.deletedBadge"), "red"),
            el("span", { class: "trash-path mono tiny" }, item.relPath),
          ),
          el("span", { class: "trash-date tiny faint" }, fmtDate(item.trashedAt)),
          el("div", { class: "trash-actions" }, restoreButton, deleteButton),
        ),
      );
    }
  };

  await load(view, ctx);
  await loadTrash();
}
