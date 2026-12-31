import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR, getBlogRoot, getSettings } from "../settings.js";
import { HttpError, timestamp } from "./fsx.js";
import { t } from "./i18n.js";

const MAX_LINES = 4000;
// 数据目录可能在启动后被注入，这里延迟计算
const logFile = () => path.join(DATA_DIR, "task.log");

const state = {
  kind: null,
  status: "idle",
  pid: null,
  startedAt: null,
  endedAt: null,
  exitCode: null,
  command: null,
  previewUrl: null,
};

const logs = [];
const listeners = new Set();

function broadcast(event) {
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      listeners.delete(listener);
    }
  }
}

function pushLog(text, stream = "stdout") {
  const lines = String(text)
    .replace(/\r/g, "")
    .split("\n")
    .filter((line) => line.length > 0);
  for (const line of lines) {
    const entry = { time: new Date().toISOString(), stream, line };
    logs.push(entry);
    if (logs.length > MAX_LINES) logs.shift();
    broadcast({ type: "log", ...entry });
  }
  try {
    fs.appendFileSync(logFile(), lines.map((line) => `[${stream}] ${line}\n`).join(""));
  } catch {
    /* 日志落盘失败不影响主流程 */
  }
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getRunStatus() {
  return {
    ...state,
    logs: logs.slice(-300),
  };
}

/** 获取可用的 Node 可执行文件：Electron 下优先用 npm 附带的 node，否则用 ELECTRON_RUN_AS_NODE 模式复用自身 */
function nodeBinary() {
  const npmNode = process.env.npm_node_execpath;
  if (npmNode && fs.existsSync(npmNode)) return npmNode;
  return process.execPath;
}

function childEnv() {
  const env = { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" };
  if (process.versions.electron) env.ELECTRON_RUN_AS_NODE = "1";
  return env;
}

function resolveCommand(kind, options = {}) {
  const root = getBlogRoot();
  const settings = getSettings();
  const astroCandidates = [
    path.join(root, "node_modules", "astro", "bin", "astro.mjs"),
    path.join(root, "node_modules", "astro", "astro.js"),
  ];
  const astroBin = astroCandidates.find((candidate) => fs.existsSync(candidate));
  if (kind === "dev") {
    const devArgs = ["dev", "--port", String(settings.previewPort), "--host", "127.0.0.1"];
    if (options.force) devArgs.push("--force");
    if (astroBin) {
      return {
        // Electron 打包后 process.execPath 是应用自身，用 npm 的 node 或 ELECTRON_RUN_AS_NODE 兜底
        command: nodeBinary(),
        args: [astroBin, ...devArgs],
        display: `node ${path.relative(root, astroBin)} ${devArgs.join(" ")}`,
        shell: false,
      };
    }
    return {
      command: "npm",
      args: ["run", "dev", "--", ...devArgs.slice(1)],
      display: `npm run dev -- ${devArgs.slice(1).join(" ")}`,
      shell: true,
    };
  }
  if (kind === "build") {
    return { command: "npm", args: ["run", "build"], display: "npm run build", shell: true };
  }
  if (kind === "preview") {
    return { command: "npm", args: ["run", "preview"], display: "npm run preview", shell: true };
  }
  throw new HttpError(400, t("server.procs.unknownTaskType", { kind }));
}

export function startTask(kind, options = {}) {
  if (state.status === "running") {
    throw new HttpError(400, t("server.procs.taskRunning"));
  }
  const root = getBlogRoot();
  if (!fs.existsSync(path.join(root, "package.json"))) {
    throw new HttpError(400, t("server.procs.packageJsonMissing"));
  }
  const { command, args, display, shell } = resolveCommand(kind, options);
  logs.length = 0;
  Object.assign(state, {
    kind,
    status: "running",
    pid: null,
    startedAt: new Date().toISOString(),
    endedAt: null,
    exitCode: null,
    command: display,
    previewUrl: kind === "dev" ? `http://127.0.0.1:${getSettings().previewPort}/` : null,
  });
  pushLog(`$ ${display}`, "system");
  broadcast({ type: "status", status: state.status, kind });

  const child = spawn(command, args, {
    cwd: root,
    shell,
    env: childEnv(),
    windowsHide: true,
  });
  state.pid = child.pid;

  child.stdout.on("data", (chunk) => pushLog(chunk.toString()));
  child.stderr.on("data", (chunk) => pushLog(chunk.toString(), "stderr"));
  child.on("error", (error) => {
    pushLog(error.message, "stderr");
    state.status = "exited";
    state.exitCode = -1;
    state.endedAt = new Date().toISOString();
    broadcast({ type: "status", status: state.status, kind });
  });
  child.on("close", (code) => {
    state.status = "exited";
    state.exitCode = code;
    state.endedAt = new Date().toISOString();
    pushLog(t("server.procs.processExited", { code }), "system");
    broadcast({ type: "status", status: state.status, kind, exitCode: code });
  });

  return getRunStatus();
}

export function stopTask() {
  if (state.status !== "running" || !state.pid) {
    throw new HttpError(400, t("server.procs.noRunningTask"));
  }
  const pid = state.pid;
  pushLog(t("server.procs.stoppingProcess", { pid }), "system");
  if (process.platform === "win32") {
    spawn("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true });
  } else {
    try {
      process.kill(-pid, "SIGTERM");
    } catch {
      process.kill(pid, "SIGTERM");
    }
  }
  return getRunStatus();
}

/** 应用退出时调用：强制结束仍在运行的 dev / build 子进程 */
export function killTaskIfRunning() {
  if (state.status === "running" && state.pid) {
    try {
      if (process.platform === "win32") {
        spawn("taskkill", ["/PID", String(state.pid), "/T", "/F"], { windowsHide: true });
      } else {
        process.kill(state.pid, "SIGTERM");
      }
    } catch {
      /* 忽略退出清理异常 */
    }
    state.status = "exited";
    state.pid = null;
  }
}

export function clearLogs() {
  logs.length = 0;
  try {
    fs.writeFileSync(logFile(), "");
  } catch {
    /* ignore */
  }
  return getRunStatus();
}

export { timestamp };
