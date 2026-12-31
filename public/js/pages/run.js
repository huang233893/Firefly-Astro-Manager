import { api } from "../api.js";
import { el, clear, badge, toast, loadingState, fmtDate } from "../ui.js";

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
      running ? badge("运行中", "green") : status.status === "exited" ? badge(`已结束（退出码 ${status.exitCode}）`, "warn") : badge("空闲", "gray"),
      status.kind ? badge(status.kind === "dev" ? "开发服务器" : status.kind === "build" ? "构建" : "预览", "blue") : null,
      status.pid ? el("span", { class: "tiny faint mono" }, `PID ${status.pid}`) : null,
      status.startedAt ? el("span", { class: "tiny faint" }, `启动于 ${fmtDate(status.startedAt)}`) : null,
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
  view.appendChild(loadingState("读取任务状态…"));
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
      toast(`已启动 ${kind}${force ? "（--force 替换）" : ""}`, "success");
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
        el("h2", {}, "任务状态"),
        el(
          "div",
          { class: "row" },
          el(
            "a",
            { class: "btn sm green", id: "previewLink", href: "#", target: "_blank", style: { display: "none" } },
            "打开预览页面 ↗",
          ),
        ),
      ),
      el("div", { id: "runStatus" }),
      probe.reachable
        ? el(
            "div",
            { class: "hint-box", style: { marginTop: "10px" } },
            `检测到 ${probe.port} 端口已有开发服务器在运行（可能是之前手动启动的 astro dev）。可直接打开预览；若要由面板接管，请点击「强制启动」替换它。`,
          )
        : null,
      el(
        "div",
        { class: "row wrap", id: "runActions", style: { marginTop: "14px" } },
        el("button", { class: "btn primary", "data-need": "idle", onclick: () => start("dev") }, "启动开发服务器"),
        el(
          "button",
          { class: "btn ghost", "data-need": "idle", onclick: () => start("dev", true), title: "等价于 astro dev --force，会替换已占用端口的实例" },
          "强制启动（--force）",
        ),
        el(
          "button",
          {
            class: "btn danger",
            "data-need": "running",
            onclick: async () => {
              try {
                await api("/run/stop", { method: "POST", body: {} });
                toast("已发送停止指令", "success");
              } catch (error) {
                toast(error.message, "error");
              }
            },
          },
          "停止",
        ),
        el("button", { class: "btn", "data-need": "idle", onclick: () => start("build") }, "执行构建"),
        el("button", { class: "btn ghost", "data-need": "idle", onclick: () => start("preview") }, "预览已构建产物"),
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
          "清空日志",
        ),
      ),
      el(
        "div",
        { class: "hint-box", style: { marginTop: "12px" } },
        "开发服务器使用博客自身 node_modules 里的 astro 可执行文件启动（默认 4321 端口）；构建执行博客 package.json 的 build 脚本，包含 LQIP、VNDB 封面、字体子集等预处理步骤，耗时可能较长。",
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
        el("h2", {}, "实时日志"),
        el("span", { class: "tiny faint" }, "通过 SSE 实时推送，每 25 秒心跳保活"),
      ),
      consoleBox,
    ),
  );

  paintStatus(view, ctx, status);
  connectStream(view, ctx);
}
