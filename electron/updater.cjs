// 基于 GitHub Release 的更新系统（主进程模块）
// 安装版：electron-updater 检查 / 下载 / 静默安装重启
// 便携版：electron-updater 检查，下载便携版 exe 到临时目录后提示用户手动替换
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { once } = require("node:events");
const { spawn } = require("node:child_process");
const { app, shell, session } = require("electron");
const { autoUpdater } = require("electron-updater");
const { t } = require("./i18n.cjs");

const DEFAULT_REPO = { owner: "huang233893", repo: "Firefly-Astro-Manager" };

const DEFAULT_UPDATE_CONFIG = {
  autoCheck: true,
  // startup | 6h | daily | weekly
  interval: "6h",
  // stable | beta
  channel: "stable",
  owner: DEFAULT_REPO.owner,
  repo: DEFAULT_REPO.repo,
  token: "",
  proxy: "",
  skippedVersion: "",
  lastCheckAt: "",
  lastResult: "",
};

const INTERVAL_MS = {
  startup: 0,
  "6h": 6 * 60 * 60 * 1000,
  daily: 24 * 60 * 60 * 1000,
  weekly: 7 * 24 * 60 * 60 * 1000,
};

// 测试时可通过环境变量指向本地 mock 的 GitHub API
const API_BASE = (process.env.AAM_UPDATE_API_BASE || "https://api.github.com").replace(/\/$/, "");
const DEV_CONFIG = process.env.AAM_UPDATE_DEV_CONFIG === "1";
const IS_PORTABLE = Boolean(process.env.PORTABLE_EXECUTABLE_FILE || process.env.PORTABLE_EXECUTABLE_DIR);

function isPortableBuild() {
  return IS_PORTABLE;
}

function friendlyError(error) {
  const raw = String(error?.message || error || "");
  const code = String(error?.code || "");
  if (/sha512|checksum|integrity/i.test(raw)) return t("electron.updater.checksumIncomplete");
  if (/403|rate limit/i.test(raw)) return t("electron.updater.rateLimited");
  if (/404|not found/i.test(raw) || /HttpError: 404/.test(raw)) return t("electron.updater.releaseNotFoundHint");
  if (/ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNREFUSED|ECONNRESET|net::/i.test(raw) || /ENOTFOUND|ETIMEDOUT/i.test(code)) {
    return t("electron.updater.networkFailed");
  }
  return raw || t("electron.updater.checkFailedShort");
}

function parseReleaseNotes(notes) {
  if (!notes) return "";
  if (typeof notes === "string") return notes;
  if (Array.isArray(notes)) {
    return notes
      .map((item) => {
        if (typeof item === "string") return item;
        const head = item?.version ? `### v${item.version}\n` : "";
        return `${head}${item?.note || ""}`;
      })
      .join("\n\n");
  }
  return String(notes);
}

function createUpdater(hooks) {
  const getConfig = () => ({ ...DEFAULT_UPDATE_CONFIG, ...(hooks.getUpdateConfig?.() || {}) });
  const saveConfig = (patch) => hooks.saveUpdateConfig?.(patch) || { ...getConfig(), ...patch };

  let manualFlag = false;
  let timers = [];
  let portableAbort = false;
  let started = false;

  const state = {
    status: "idle",
    currentVersion: app.getVersion(),
    version: "",
    releaseDate: "",
    releaseNotes: "",
    mandatory: false,
    skipped: false,
    percent: 0,
    transferred: 0,
    total: 0,
    bytesPerSecond: 0,
    error: "",
    manualCheck: false,
    isPortable: isPortableBuild(),
    manualReplace: false,
    filePath: "",
    lastCheckAt: "",
    lastResult: "",
    supported: app.isPackaged || DEV_CONFIG,
  };

  function snapshot() {
    return {
      ...state,
      currentVersion: app.getVersion(),
      isPortable: isPortableBuild(),
      config: getConfig(),
    };
  }

  function emit(patch = {}) {
    Object.assign(state, patch);
    hooks.broadcastState?.(snapshot());
    return snapshot();
  }

  function persistResult(result) {
    const at = new Date().toISOString();
    state.lastCheckAt = at;
    state.lastResult = result;
    try {
      saveConfig({ lastCheckAt: at, lastResult: result });
    } catch {
      /* 忽略持久化失败 */
    }
  }

  /* ---------- 配置生效（代理 / Token / 更新源 / 通道） ---------- */

  function applyConfig() {
    const config = getConfig();
    try {
      if (config.token) process.env.GH_TOKEN = config.token;
      else delete process.env.GH_TOKEN;
    } catch {
      /* 忽略环境变量设置失败 */
    }
    // electron-updater 使用独立的 electron-updater 会话发请求，代理需要同时设置到该会话
    const sessions = [session.defaultSession];
    try {
      sessions.push(session.fromPartition("electron-updater", { cache: false }));
    } catch {
      /* 忽略分区会话创建失败 */
    }
    for (const ses of sessions) {
      if (!ses) continue;
      try {
        if (config.proxy && config.proxy.trim()) {
          ses.setProxy({ proxyRules: config.proxy.trim(), proxyBypassRules: "<local>" });
        } else {
          ses.setProxy({ mode: "system" });
        }
      } catch {
        /* 代理设置失败不影响检查 */
      }
    }
    if (!DEV_CONFIG) {
      try {
        autoUpdater.setFeedURL({
          provider: "github",
          owner: config.owner || DEFAULT_REPO.owner,
          repo: config.repo || DEFAULT_REPO.repo,
          // 填写 Token 时走私有仓库通道（可提高 API 限额，也支持私有仓库）
          ...(config.token ? { private: true, token: config.token } : {}),
        });
      } catch {
        /* 开发环境或配置异常时忽略，使用打包内置的 app-update.yml */
      }
    }
    autoUpdater.allowPrerelease = config.channel === "beta";
    autoUpdater.allowDowngrade = false;
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    if (DEV_CONFIG) autoUpdater.forceDevUpdateConfig = true;
  }

  /** 便携版直链下载使用的请求函数：填写代理时走 Electron 会话（遵循代理设置），否则用全局 fetch */
  function resolveFetch(config) {
    if (config.proxy && config.proxy.trim() && session.defaultSession?.fetch) {
      return (url, options) => session.defaultSession.fetch(url, options);
    }
    return (url, options) => fetch(url, options);
  }

  /* ---------- 自动检查调度 ---------- */

  function clearTimers() {
    for (const timer of timers) clearTimeout(timer);
    timers = [];
  }

  function scheduleAutoCheck() {
    clearTimers();
    const config = getConfig();
    if (!config.autoCheck || !state.supported) return;
    // 启动后延迟 15 秒静默检查一次
    timers.push(
      setTimeout(() => {
        check({ manual: false }).catch(() => {});
      }, 15000),
    );
    const interval = INTERVAL_MS[config.interval] || 0;
    if (interval > 0) {
      timers.push(
        setInterval(() => {
          if (["checking", "downloading"].includes(state.status)) return;
          check({ manual: false }).catch(() => {});
        }, interval),
      );
    }
  }

  /* ---------- electron-updater 事件 ---------- */

  function wireEvents() {
    autoUpdater.on("update-available", (info) => {
      const config = getConfig();
      const notes = parseReleaseNotes(info?.releaseNotes);
      const mandatory = /\[(重要|强制更新|mandatory)\]/i.test(notes);
      const skipped = !mandatory && info?.version === config.skippedVersion;
      persistResult(t("electron.updater.foundNew", { version: info?.version || "" }));
      emit({
        status: "available",
        version: String(info?.version || ""),
        releaseDate: info?.releaseDate ? String(info.releaseDate) : "",
        releaseNotes: notes,
        mandatory,
        skipped,
        error: "",
        percent: 0,
        transferred: 0,
        total: 0,
        bytesPerSecond: 0,
        manualReplace: false,
        filePath: "",
      });
    });

    autoUpdater.on("update-not-available", () => {
      persistResult(t("electron.updater.upToDate", { version: app.getVersion() }));
      emit({
        status: "not-available",
        version: "",
        releaseNotes: "",
        mandatory: false,
        skipped: false,
        error: "",
        message: t("electron.updater.upToDate", { version: app.getVersion() }),
      });
    });

    autoUpdater.on("download-progress", (progress) => {
      emit({
        status: "downloading",
        percent: Math.max(0, Math.min(100, Number(progress?.percent) || 0)),
        transferred: Number(progress?.transferred) || 0,
        total: Number(progress?.total) || 0,
        bytesPerSecond: Number(progress?.bytesPerSecond) || 0,
      });
    });

    autoUpdater.on("update-downloaded", (info) => {
      emit({
        status: "downloaded",
        version: String(info?.version || state.version || ""),
        filePath: String(info?.downloadedFile || ""),
        manualReplace: false,
        percent: 100,
        error: "",
      });
    });

    autoUpdater.on("error", (error) => {
      const message = friendlyError(error);
      persistResult(t("electron.updater.checkFailed", { message }));
      emit({ status: "error", error: message });
    });
  }

  /* ---------- 检查更新 ---------- */

  async function check({ manual = false } = {}) {
    if (!state.supported) {
      emit({ status: "dev", message: t("electron.updater.devMode") });
      return snapshot();
    }
    if (["checking", "downloading"].includes(state.status)) return snapshot();
    manualFlag = Boolean(manual);
    applyConfig();
    emit({
      status: "checking",
      manualCheck: manualFlag,
      error: "",
      skipped: false,
      message: "",
      percent: 0,
      transferred: 0,
      total: 0,
      bytesPerSecond: 0,
    });
    try {
      await autoUpdater.checkForUpdates();
    } catch (error) {
      const message = friendlyError(error);
      persistResult(t("electron.updater.checkFailed", { message }));
      emit({ status: "error", error: message });
    }
    return snapshot();
  }

  /* ---------- 下载：便携版走 GitHub Release 资源直链 ---------- */

  async function fetchRelease(version, config, fetcher) {
    const headers = {
      "User-Agent": "Firefly-Astro-Manager",
      Accept: "application/vnd.github+json",
    };
    if (config.token) headers.Authorization = `Bearer ${config.token}`;
    const candidates = [
      `${API_BASE}/repos/${config.owner}/${config.repo}/releases/tags/v${version}`,
      `${API_BASE}/repos/${config.owner}/${config.repo}/releases/tags/${version}`,
      `${API_BASE}/repos/${config.owner}/${config.repo}/releases/latest`,
    ];
    let lastError = null;
    for (const url of candidates) {
      try {
        const res = await fetcher(url, { headers });
        if (res.ok) return await res.json();
        if (res.status === 404) {
          lastError = new Error(t("electron.updater.releaseNotFoundWithUrl", { url }));
          continue;
        }
        if (res.status === 403) throw new Error("GitHub API 403 rate limit");
        lastError = new Error(`GitHub API ${res.status}`);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error(t("electron.updater.releaseNotFound"));
  }

  async function verifySha256(filePath, fileName, assets, headers, fetcher) {
    const sumAsset = (assets || []).find((item) => /sha256sums\.txt$/i.test(item.name || ""));
    if (!sumAsset?.browser_download_url) return; // 没有校验文件时跳过
    try {
      const res = await fetcher(sumAsset.browser_download_url, { headers });
      if (!res.ok) return;
      const text = await res.text();
      const line = text
        .split(/\r?\n/)
        .map((item) => item.trim())
        .find((item) => item.endsWith(fileName));
      if (!line) return;
      const expected = line.split(/\s+/)[0].toLowerCase();
      const hash = await new Promise((resolve, reject) => {
        const stream = fs.createReadStream(filePath);
        const crypto = require("node:crypto");
        const digest = crypto.createHash("sha256");
        stream.on("data", (chunk) => digest.update(chunk));
        stream.on("end", () => resolve(digest.digest("hex")));
        stream.on("error", reject);
      });
      if (hash !== expected) {
        fs.rmSync(filePath, { force: true });
        throw new Error(t("electron.updater.checksumMismatch"));
      }
    } catch (error) {
      if (/SHA256|校验失败|校驗失敗/.test(String(error?.message))) throw error;
    }
  }

  async function downloadPortable(version) {
    const config = getConfig();
    const fetcher = resolveFetch(config);
    const headers = { "User-Agent": "Firefly-Astro-Manager" };
    if (config.token) headers.Authorization = `Bearer ${config.token}`;
    const release = await fetchRelease(version, config, fetcher);
    const assets = release?.assets || [];
    const portable =
      assets.find((item) => /-portable\.exe$/i.test(item.name || "") && item.name.includes(version)) ||
      assets.find((item) => /-portable\.exe$/i.test(item.name || ""));
    if (!portable) throw new Error(t("electron.updater.portableMissing", { version }));
    const total = Number(portable.size) || 0;
    const dir = path.join(os.tmpdir(), "firefly-astro-manager-update");
    fs.mkdirSync(dir, { recursive: true });
    const filePath = path.join(dir, portable.name);
    emit({ status: "downloading", percent: 0, transferred: 0, total, bytesPerSecond: 0, error: "" });

    portableAbort = false;
    const downloadHeaders = { ...headers };
    const res = await fetcher(portable.browser_download_url, { headers: downloadHeaders });
    if (!res.ok || !res.body) throw new Error(t("electron.updater.downloadFailed", { status: res.status }));
    const stream = fs.createWriteStream(filePath);
    let transferred = 0;
    let lastTick = Date.now();
    let lastBytes = 0;
    let speed = 0;
    try {
      for await (const chunk of res.body) {
        if (portableAbort) throw new Error(t("electron.updater.cancelled"));
        if (!stream.write(chunk)) await once(stream, "drain");
        transferred += chunk.length;
        const now = Date.now();
        if (now - lastTick >= 400) {
          speed = Math.round(((transferred - lastBytes) * 1000) / (now - lastTick));
          lastTick = now;
          lastBytes = transferred;
          emit({
            status: "downloading",
            percent: total ? Math.min(100, (transferred / total) * 100) : 0,
            transferred,
            total,
            bytesPerSecond: speed,
          });
        }
      }
    } catch (error) {
      stream.destroy();
      fs.rmSync(filePath, { force: true });
      throw error;
    }
    await new Promise((resolve) => stream.end(resolve));
    await verifySha256(filePath, portable.name, assets, headers, fetcher);
    persistResult(t("electron.updater.downloadedNew", { version }));
    emit({
      status: "downloaded",
      version,
      filePath,
      manualReplace: true,
      percent: 100,
      transferred,
      total: total || transferred,
      bytesPerSecond: speed,
      error: "",
    });
  }

  async function download() {
    if (state.status !== "available") {
      return snapshot();
    }
    const version = state.version;
    if (isPortableBuild()) {
      try {
        await downloadPortable(version);
      } catch (error) {
        const message = friendlyError(error);
        emit({ status: "error", error: message });
        throw new Error(message);
      }
      return snapshot();
    }
    applyConfig();
    emit({ status: "downloading", percent: 0, transferred: 0, total: 0, bytesPerSecond: 0, error: "" });
    try {
      await autoUpdater.downloadUpdate();
    } catch (error) {
      const message = friendlyError(error);
      emit({ status: "error", error: message });
      throw new Error(message);
    }
    return snapshot();
  }

  /* ---------- 安装 / 手动替换 ---------- */

  function launchAfterQuit(filePath) {
    try {
      if (process.platform === "win32") {
        // 延迟 2 秒等旧进程退出并释放单实例锁
        spawn("cmd", ["/c", `timeout /t 2 /nobreak >nul & start "" "${filePath}"`], {
          detached: true,
          stdio: "ignore",
          windowsHide: true,
        }).unref();
      } else {
        spawn(filePath, [], { detached: true, stdio: "ignore" }).unref();
      }
    } catch {
      /* 忽略启动失败 */
    }
  }

  function install() {
    if (state.manualReplace) {
      if (state.filePath && fs.existsSync(state.filePath)) launchAfterQuit(state.filePath);
      app.quit();
      return true;
    }
    if (state.status !== "downloaded") return false;
    setImmediate(() => {
      try {
        autoUpdater.quitAndInstall(true, true);
      } catch {
        /* 忽略安装异常 */
      }
    });
    return true;
  }

  function launchNew() {
    if (!state.filePath || !fs.existsSync(state.filePath)) return false;
    launchAfterQuit(state.filePath);
    app.quit();
    return true;
  }

  function openFolder() {
    if (!state.filePath || !fs.existsSync(state.filePath)) return false;
    shell.showItemInFolder(state.filePath);
    return true;
  }

  /* ---------- 配置与跳过版本 ---------- */

  function setConfig(patch = {}) {
    const next = {};
    if (typeof patch.autoCheck === "boolean") next.autoCheck = patch.autoCheck;
    if (patch.interval && Object.prototype.hasOwnProperty.call(INTERVAL_MS, patch.interval)) {
      next.interval = patch.interval;
    }
    if (patch.channel === "stable" || patch.channel === "beta") next.channel = patch.channel;
    if (typeof patch.owner === "string") next.owner = patch.owner.trim() || DEFAULT_REPO.owner;
    if (typeof patch.repo === "string") next.repo = patch.repo.trim() || DEFAULT_REPO.repo;
    if (typeof patch.token === "string") next.token = patch.token.trim();
    if (typeof patch.proxy === "string") next.proxy = patch.proxy.trim();
    saveConfig(next);
    applyConfig();
    scheduleAutoCheck();
    emit({});
    return snapshot();
  }

  function skipVersion(version) {
    if (!version) return snapshot();
    saveConfig({ skippedVersion: String(version) });
    return emit({ skipped: true });
  }

  /* ---------- 初始化 ---------- */

  function init() {
    if (started) return;
    started = true;
    const config = getConfig();
    state.lastCheckAt = config.lastCheckAt || "";
    state.lastResult = config.lastResult || "";
    state.supported = app.isPackaged || DEV_CONFIG;
    wireEvents();
    applyConfig();
    scheduleAutoCheck();
  }

  return {
    init,
    getState: snapshot,
    getConfig,
    setConfig,
    check,
    download,
    install,
    launchNew,
    openFolder,
    skipVersion,
  };
}

module.exports = { createUpdater, DEFAULT_UPDATE_CONFIG, DEFAULT_REPO };
