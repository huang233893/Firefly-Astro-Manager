import { api } from "../api.js";
import { el, clear, badge, toast, loadingState, fmtDate } from "../ui.js";
import { t } from "../i18n.js";

const state = { status: null, source: null };

function lineNode(entry) {
  return el(
    "div",
    { class: `line ${entry.stream || "stdout"}` },
    el("span", { class: "t" }, entry.time ? entry.time.slice(11, 19) : ""),
    el("span", { class: "m" }, entry.line),
  );
}

function paintStatus(view, ctx, status) {
  const statusBox = document.getElementById("runStatus");
  if (!statusBox) return;
  const running = status.status === "running";
  clear(statusBox);
  statusBox.appendChild(
    el(
      "div",
      { class: "row wrap" },
      running
        ? badge(t("run.statusRunning"), "green")
        : status.status === "exited"
          ? badge(t("run.statusExited", { code: status.exitCode }), "warn")
          : badge(t("run.statusIdle"), "gray"),
      status.kind
        ? badge(
            status.kind === "dev" ? t("run.kindDev") : status.kind === "build" ? t("run.kindBuild") : t("run.kindPreview"),
            "blue",
          )
        : null,
      status.pid ? el("span", { class: "tiny faint mono" }, `PID ${status.pid}`) : null,
      status.startedAt ? el("span", { class: "tiny faint" }, t("run.startedAt", { time: fmtDate(status.startedAt) })) : null,
    ),
  );
  if (status.command) {
    statusBox.appendChild(el("pre", { class: "codeblock", style: { marginTop: "10px", maxHeight: "70px" } }, status.command));
  }
  const actions = document.getElementById("runActions");
  if (actions) {
    for (const button of actions.querySelectorAll("button[data-need]")) {
      const need = button.dataset.need;
      button.disabled = need === "running" ? !running : running;
    }
  }
  const url = status.kind === "dev" ? `${location.protocol}//127.0.0.1:${ctx.settings?.previewPort || 4321}/` : null;
  const link = document.getElementById("previewLink");
  if (link) {
    link.style.display = url && running ? "inline-flex" : "none";
    if (url) link.href = url;
  }
}

function appendLog(entry) {
  const consoleBox = document.getElementById("consoleBox");
  if (!consoleBox) return;
  const atBottom = consoleBox.scrollHeight - consoleBox.scrollTop - consoleBox.clientHeight < 60;
  consoleBox.appendChild(lineNode(entry));
  if (atBottom) consoleBox.scrollTop = consoleBox.scrollHeight;
}

function connectStream(view, ctx) {
  state.source?.close();
  const source = new EventSource("/api/run/stream");
  state.source = source;
  source.addEventListener("snapshot", (event) => {
    const data = JSON.parse(event.data);
    state.status = data;
    paintStatus(view, ctx, data);
    const consoleBox = document.getElementById("consoleBox");
    if (consoleBox) {
      clear(consoleBox);
      for (const entry of data.logs || []) consoleBox.appendChild(lineNode(entry));
      consoleBox.scrollTop = consoleBox.scrollHeight;
    }
  });
  source.onmessage = (event) => {
    const data = JSON.parse(event.data);
    if (data.type === "log") appendLog(data);
    if (data.type === "status") {
      state.status = { ...(state.status || {}), status: data.status, exitCode: data.exitCode };
      paintStatus(view, ctx, state.status);
      if (data.status === "exited") ctx.refreshShell();
    }
  };
  ctx.onCleanup?.(() => source.close());
}

export async function mount(view, ctx) {
  view.appendChild(loadingState(t("run.loadingStatus")));
  const [status, probe] = await Promise.all([
    api("/run/status"),
    api("/run/probe").catch(() => ({ reachable: false, port: ctx.settings?.previewPort || 4321 })),
  ]);
  state.status = status;

  clear(view);

  const consoleBox = el("div", { class: "console", id: "consoleBox" });
  for (const entry of status.logs || []) consoleBox.appendChild(lineNode(entry));
  setTimeout(() => {
    consoleBox.scrollTop = consoleBox.scrollHeight;
  }, 30);

  const start = async (kind, force = false) => {
    try {
      await api("/run/start", { method: "POST", body: { kind, force } });
      toast(force ? t("run.startedForced", { kind }) : t("run.started", { kind }), "success");
    } catch (error) {
      toast(error.message, "error", 6000);
    }
  };

  view.appendChild(
    el(
      "div",
      { class: "card", style: { marginBottom: "14px" } },
      el(
        "div",
        { class: "card-title" },
        el("h2", {}, t("run.taskStatus")),
        el(
          "div",
          { class: "row" },
          el(
            "a",
            { class: "btn sm green", id: "previewLink", href: "#", target: "_blank", style: { display: "none" } },
            t("run.openPreview"),
          ),
        ),
      ),
      el("div", { id: "runStatus" }),
      probe.reachable
        ? el(
            "div",
            { class: "hint-box", style: { marginTop: "10px" } },
            t("run.portInUse", { port: probe.port }),
          )
        : null,
      el(
        "div",
        { class: "row wrap", id: "runActions", style: { marginTop: "14px" } },
        el("button", { class: "btn primary", "data-need": "idle", onclick: () => start("dev") }, t("run.startDev")),
        el(
          "button",
          { class: "btn ghost", "data-need": "idle", onclick: () => start("dev", true), title: t("run.forceStartTitle") },
          t("run.forceStart"),
        ),
        el(
          "button",
          {
            class: "btn danger",
            "data-need": "running",
            onclick: async () => {
              try {
                await api("/run/stop", { method: "POST", body: {} });
                toast(t("run.stopSent"), "success");
              } catch (error) {
                toast(error.message, "error");
              }
            },
          },
          t("run.stop"),
        ),
        el("button", { class: "btn", "data-need": "idle", onclick: () => start("build") }, t("run.build")),
        el("button", { class: "btn ghost", "data-need": "idle", onclick: () => start("preview") }, t("run.preview")),
        el("div", { class: "spacer" }),
        el(
          "button",
          {
            class: "btn ghost sm",
            onclick: async () => {
              await api("/run/clear", { method: "POST", body: {} });
              clear(consoleBox);
            },
          },
          t("run.clearLogs"),
        ),
      ),
      el(
        "div",
        { class: "hint-box", style: { marginTop: "12px" } },
        t("run.devHint"),
      ),
    ),
  );

  view.appendChild(
    el(
      "div",
      { class: "card" },
      el(
        "div",
        { class: "card-title" },
        el("h2", {}, t("run.liveLogs")),
        el("span", { class: "tiny faint" }, t("run.liveLogsHint")),
      ),
      consoleBox,
    ),
  );

  paintStatus(view, ctx, status);
  connectStream(view, ctx);
}
