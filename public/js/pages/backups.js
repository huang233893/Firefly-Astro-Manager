import { api } from "../api.js";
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
  body.replaceChildren(loadingState("读取备份…"));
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
        statTile("备份份数", result.summary.count, "保留所有手动快照"),
        statTile("占用空间", fmtBytes(result.summary.totalSize), "数据目录 data/backups"),
        statTile(
          "最近备份",
          result.summary.latest ? fmtDate(result.summary.latest.createdAt) : "—",
          result.summary.latest ? result.summary.latest.label : "还没有备份",
          "green",
        ),
      ),
    );
  }

  if (!state.items.length) {
    body.appendChild(emptyState("还没有备份，点击上方「立即备份」创建第一份快照"));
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
        el("th", {}, "备份 ID"),
        el("th", {}, "说明"),
        el("th", {}, "内容"),
        el("th", {}, "大小"),
        el("th", { class: "right" }, "操作"),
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
            el("button", { class: "btn xs ghost", onclick: () => showDetail(item) }, "详情"),
            el(
              "button",
              {
                class: "btn xs",
                onclick: async () => {
                  const ok = await confirmDialog({
                    title: "恢复备份",
                    message: `将用 ${item.id} 覆盖当前的 posts、dynamic、changelog、spec 与 src/config。恢复前会自动生成一份「恢复前备份」，可再次回滚。确定继续？`,
                    confirmText: "覆盖恢复",
                    danger: true,
                  });
                  if (!ok) return;
                  try {
                    const result = await api("/backups/restore", { method: "POST", body: { id: item.id } });
                    toast(`已恢复 ${result.restored.length} 个目录/文件`, "success");
                    await load(view, ctx);
                    await ctx.refreshShell();
                  } catch (error) {
                    toast(error.message, "error", 8000);
                  }
                },
              },
              "恢复",
            ),
            el(
              "button",
              {
                class: "btn xs danger",
                onclick: async () => {
                  const ok = await confirmDialog({
                    title: "删除备份",
                    message: `确定删除备份 ${item.id}？此操作不可撤销。`,
                    confirmText: "删除",
                    danger: true,
                  });
                  if (!ok) return;
                  await api(`/backups/${item.id}`, { method: "DELETE" });
                  toast("已删除备份", "success");
                  await load(view, ctx);
                },
              },
              "删除",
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
    title: `备份 ${item.id}`,
    content: el(
      "div",
      {},
      el(
        "dl",
        { class: "kv" },
        el("dt", {}, "创建时间"), el("dd", {}, fmtDate(item.createdAt)),
        el("dt", {}, "博客路径"), el("dd", { class: "mono tiny" }, item.blogRoot),
        el("dt", {}, "体积"), el("dd", {}, fmtBytes(item.size)),
      ),
      el("div", { class: "card-title", style: { marginTop: "14px" } }, el("h2", {}, "包含项")),
      el("pre", { class: "codeblock" }, item.items.join("\n")),
    ),
  });
}

export async function mount(view, ctx) {
  const labelInput = el("input", { type: "text", placeholder: "例如：发布 v2.1 前快照" });

  view.appendChild(
    el(
      "div",
      { class: "card", style: { marginBottom: "14px" } },
      el("div", { class: "card-title" }, el("h2", {}, "创建快照")),
      el(
        "div",
        { class: "row wrap" },
        el("div", { style: { minWidth: "260px", flex: "1" } }, field("备份说明", labelInput)),
        el(
          "button",
          {
            class: "btn primary",
            style: { marginTop: "18px" },
            onclick: async () => {
              toast("正在打包内容与配置…", "info");
              try {
                const result = await api("/backups", {
                  method: "POST",
                  body: { label: labelInput.value.trim() || "手动备份" },
                });
                toast(`备份完成：${result.id}`, "success");
                labelInput.value = "";
                await load(view, ctx);
                await ctx.refreshShell();
              } catch (error) {
                toast(error.message, "error", 6000);
              }
            },
          },
          "立即备份",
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
          "打开博客目录",
        ),
      ),
      el(
        "div",
        { class: "hint-box", style: { marginTop: "10px" } },
        "快照会复制 src/content/{posts,dynamic,changelog,spec}、src/config、astro.config.mjs、package.json、_frontmatter.json 到软件数据目录，不写入博客仓库，也不会被 git 提交。",
      ),
    ),
  );

  view.appendChild(el("div", { id: "backupSummary", style: { marginBottom: "14px" } }));
  view.appendChild(el("div", { id: "backupBody" }, loadingState("读取备份…")));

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
          title: "清空回收站",
          message: `将永久删除回收站中的 ${count} 篇文章，删除后无法恢复。确定继续？`,
          confirmText: "清空回收站",
          danger: true,
        });
        if (!ok) return;
        clearTrashButton.disabled = true;
        try {
          const result = await api("/posts/trash/clear", { method: "POST", body: {} });
          toast(`已清空回收站（${result.removed} 篇）`, "success");
          await loadTrash();
        } catch (error) {
          toast(error.message, "error", 6000);
          clearTrashButton.disabled = false;
        }
      },
    },
    "清空回收站",
  );
  trashBox.appendChild(
    el(
      "div",
      { class: "card-title" },
      el("h2", {}, "文章回收站"),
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
    trashCount.textContent = trashItems.length ? `共 ${trashItems.length} 篇` : "";
    clearTrashButton.disabled = trashItems.length === 0;
    if (!trashItems.length) {
      trashBody.appendChild(emptyState("回收站是空的"));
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
              toast("已恢复到原路径", "success");
              await loadTrash();
              await ctx.refreshShell();
            } catch (error) {
              toast(error.message, "error", 6000);
            }
          },
        },
        "恢复",
      );
      const deleteButton = el(
        "button",
        {
          class: "btn xs danger",
          onclick: async () => {
            const ok = await confirmDialog({
              title: "永久删除",
              message: `确定永久删除「${item.relPath}」？此操作无法恢复。`,
              confirmText: "永久删除",
              danger: true,
            });
            if (!ok) return;
            deleteButton.disabled = true;
            try {
              await api("/posts/trash/delete", {
                method: "POST",
                body: { target: item.target },
              });
              toast("已永久删除", "success");
              await loadTrash();
            } catch (error) {
              toast(error.message, "error", 6000);
              deleteButton.disabled = false;
            }
          },
        },
        "删除",
      );
      trashBody.appendChild(
        el(
          "div",
          { class: "trash-row" },
          el(
            "div",
            { class: "trash-main" },
            badge("已删除", "red"),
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
