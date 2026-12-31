const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  dialog,
  ipcMain,
  shell,
  clipboard,
  nativeImage,
  nativeTheme,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const net = require("node:net");
const { execFileSync } = require("node:child_process");
const { pathToFileURL } = require("node:url");
const { createUpdater, DEFAULT_UPDATE_CONFIG } = require("./updater.cjs");
const i18n = require("./i18n.cjs");
const t = i18n.t;

const APP_NAME = "Firefly Astro Manager";
const APP_ID = "com.supermini233.fireflyastromanager";
app.setName(APP_NAME);
// 与安装包 appId 一致，用于任务栏分组与 Windows 通知身份
app.setAppUserModelId(APP_ID);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

/** 应用根目录：开发时是项目目录，打包后是 resources/app */
const APP_ROOT = path.join(__dirname, "..");

let mainWindow = null;
let serverHandle = null;
let procsModule = null;
let settingsModule = null;
let serverModule = null;
let tray = null;
let trayHintShown = false;
let closePromptOpen = false;
/** 用户已确认退出（托盘退出 / 关闭时选择退出 / 菜单退出） */
let isQuitting = false;
/** before-quit 清理流程是否已启动 */
let cleanupStarted = false;

/* ---------------- 桌面配置（关闭行为、开机自启） ---------------- */

const DEFAULT_DESKTOP_CONFIG = {
  closeAction: "ask",
  autoLaunch: false,
  update: { ...DEFAULT_UPDATE_CONFIG },
};

/** 更新系统（主进程模块实例，在 bootstrap 中创建） */
let updater = null;

/** 读取主题清单中的窗口底色；主题不存在时回退深色 */
function themeWindowBackground() {
  try {
    const appearance = settingsModule?.getSettings?.().appearance || {};
    let id = appearance.theme || "dark";
    if (appearance.mode === "system") {
      id = nativeTheme.shouldUseDarkColors ? appearance.systemDarkTheme || "dark" : appearance.systemLightTheme || "light";
    }
    const dataDir = path.join(app.getPath("userData"), "data");
    const dirs = [path.join(dataDir, "themes", id), path.join(APP_ROOT, "themes", id)];
    for (const dir of dirs) {
      const manifestFile = path.join(dir, "theme.json");
      if (!fs.existsSync(manifestFile)) continue;
      const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
      const bg = manifest?.preview?.bg;
      if (typeof bg === "string" && /^#[0-9a-fA-F]{3,8}$/.test(bg)) return bg;
    }
  } catch {
    /* 忽略主题读取失败 */
  }
  return "#0f1115";
}

/** 按面板语言设置刷新主进程语言与菜单 */
function refreshElectronLocale(setting) {
  let language = setting;
  if (language === undefined) {
    try {
      language = settingsModule?.getSettings?.().appearance?.language || "auto";
    } catch {
      language = "auto";
    }
  }
  i18n.setLocaleSetting(language, app.getLocale());
  if (app.isReady()) buildMenu();
  if (tray) tray.setToolTip(APP_NAME);
  return i18n.getLocale();
}

function desktopConfigFile() {
  return path.join(app.getPath("userData"), "desktop-config.json");
}

function loadDesktopConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(desktopConfigFile(), "utf8"));
    const config = { ...DEFAULT_DESKTOP_CONFIG, ...(raw || {}) };
    if (!["ask", "tray", "quit"].includes(config.closeAction)) config.closeAction = "ask";
    config.autoLaunch = Boolean(config.autoLaunch);
    config.update = { ...DEFAULT_UPDATE_CONFIG, ...(raw?.update || {}) };
    return config;
  } catch {
    return { ...DEFAULT_DESKTOP_CONFIG, update: { ...DEFAULT_UPDATE_CONFIG } };
  }
}

function saveDesktopConfig(patch) {
  const current = loadDesktopConfig();
  const next = { ...current, ...(patch || {}) };
  if (patch && patch.update && typeof patch.update === "object") {
    next.update = { ...current.update, ...patch.update };
  }
  try {
    fs.mkdirSync(path.dirname(desktopConfigFile()), { recursive: true });
    fs.writeFileSync(desktopConfigFile(), JSON.stringify(next, null, 2));
  } catch {
    /* 忽略配置写入失败 */
  }
  return next;
}

function applyAutoLaunch(enabled) {
  try {
    if (process.platform !== "win32" && process.platform !== "darwin") return;
    const options = { openAtLogin: Boolean(enabled) };
    if (process.platform === "win32") {
      options.path = process.execPath;
      // 开机自启时带 --hidden，启动后直接常驻托盘不弹窗口
      options.args = app.isPackaged ? ["--hidden"] : [path.resolve(process.argv[1] || "."), "--hidden"];
    }
    app.setLoginItemSettings(options);
  } catch {
    /* 忽略系统不支持的情况 */
  }
}

/* ---------------- 窗口状态 ---------------- */

function stateFile() {
  return path.join(app.getPath("userData"), "window-state.json");
}

function loadWindowState() {
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile(), "utf8"));
    if (raw && Number.isFinite(raw.width) && Number.isFinite(raw.height)) return raw;
  } catch {
    /* 首次启动没有窗口状态文件 */
  }
  return { width: 1360, height: 880 };
}

function saveWindowState(win) {
  if (!win || win.isDestroyed()) return;
  const bounds = win.isMaximized() ? win.getNormalBounds() : win.getBounds();
  try {
    fs.writeFileSync(
      stateFile(),
      JSON.stringify({ ...bounds, maximized: win.isMaximized() }, null, 2),
    );
  } catch {
    /* 忽略状态保存失败 */
  }
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

function openExternal(url) {
  if (!/^https?:\/\//i.test(String(url || ""))) return;
  shell.openExternal(url);
}

/* ---------------- 通知身份 ---------------- */

/**
 * 在 HKCU 注册 AUMID 的友好显示名与图标，
 * 避免 Windows 通知顶部直接显示原始 ID（如 electron.app.xxx）
 */
function registerToastIdentity() {
  if (process.platform !== "win32") return;
  try {
    const key = `HKCU\\Software\\Classes\\AppUserModelId\\${APP_ID}`;
    execFileSync("reg", ["add", key, "/v", "DisplayName", "/t", "REG_SZ", "/d", APP_NAME, "/f"], {
      stdio: "ignore",
      windowsHide: true,
    });
    const iconFile = path.join(APP_ROOT, "public", "icon.png");
    if (fs.existsSync(iconFile)) {
      execFileSync("reg", ["add", key, "/v", "IconUri", "/t", "REG_SZ", "/d", iconFile, "/f"], {
        stdio: "ignore",
        windowsHide: true,
      });
    }
  } catch {
    /* 注册失败不影响功能，系统会回退显示 AUMID */
  }
}

/* ---------------- 托盘 ---------------- */

function trayImage() {
  const candidates = [
    path.join(APP_ROOT, "public", "tray.png"),
    path.join(APP_ROOT, "public", "icon.png"),
  ];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const image = nativeImage.createFromPath(file);
    if (!image.isEmpty()) return image;
  }
  return null;
}

function remoteUrls() {
  try {
    const web = settingsModule?.getSettings?.().web || {};
    if (!web.enabled || !serverModule?.lanAddresses) return [];
    const port = Number(web.port) || 4322;
    return serverModule.lanAddresses().map((item) => `http://${item.address}:${port}/`);
  } catch {
    return [];
  }
}

function buildTrayMenu() {
  const items = [
    { label: t("electron.tray.show"), click: () => showMainWindow() },
    {
      label: t("electron.tray.openInBrowser"),
      click: () => {
        if (serverHandle?.url) shell.openExternal(serverHandle.url);
      },
    },
  ];
  const urls = remoteUrls();
  if (urls.length) {
    items.push({
      label: t("electron.tray.copyRemoteUrls"),
      submenu: urls.map((url) => ({
        label: url,
        click: () => clipboard.writeText(url),
      })),
    });
  }
  items.push(
    { type: "separator" },
    {
      label: t("electron.tray.checkUpdates"),
      click: () => {
        showMainWindow();
        updater?.check({ manual: true });
      },
    },
    { label: t("electron.tray.openDataDir"), click: () => shell.openPath(path.join(app.getPath("userData"), "data")) },
    { type: "separator" },
    { label: `${APP_NAME} · by Supermini233`, enabled: false },
    { label: t("electron.tray.quit"), click: () => quitApp() },
  );
  return Menu.buildFromTemplate(items);
}

function createTray() {
  if (tray) return;
  const icon = trayImage();
  if (!icon) return;
  try {
    tray = new Tray(icon);
  } catch {
    tray = null;
    return;
  }
  tray.setToolTip(APP_NAME);
  // 每次右键时重新构建菜单，保证「复制远程访问地址」等信息是最新的
  tray.on("right-click", () => tray?.popUpContextMenu(buildTrayMenu()));
  tray.on("click", () => showMainWindow());
  tray.on("double-click", () => showMainWindow());
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    if (serverHandle?.url) createWindow(serverHandle.url);
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function hideToTray() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  saveWindowState(mainWindow);
  mainWindow.hide();
  if (!trayHintShown && tray) {
    trayHintShown = true;
    try {
      tray.displayBalloon({
        title: APP_NAME,
        content: t("electron.tray.balloon"),
      });
    } catch {
      /* 部分系统不支持气泡提示，忽略 */
    }
  }
}

function quitApp() {
  isQuitting = true;
  app.quit();
}

/* ---------------- 菜单 ---------------- */

function buildMenu() {
  const template = [
    {
      label: t("electron.menu.file"),
      submenu: [
        {
          label: t("electron.menu.reloadUi"),
          accelerator: "CmdOrCtrl+R",
          click: () => mainWindow?.webContents.reload(),
        },
        {
          label: t("electron.menu.openDataDir"),
          click: () => shell.openPath(path.join(app.getPath("userData"), "data")),
        },
        { type: "separator" },
        {
          label: t("electron.menu.quit"),
          accelerator: "CmdOrCtrl+Q",
          click: () => quitApp(),
        },
      ],
    },
    {
      label: t("electron.menu.edit"),
      submenu: [
        { label: t("electron.menu.undo"), role: "undo" },
        { label: t("electron.menu.redo"), role: "redo" },
        { type: "separator" },
        { label: t("electron.menu.cut"), role: "cut" },
        { label: t("electron.menu.copy"), role: "copy" },
        { label: t("electron.menu.paste"), role: "paste" },
        { label: t("electron.menu.selectAll"), role: "selectAll" },
      ],
    },
    {
      label: t("electron.menu.view"),
      submenu: [
        { label: t("electron.menu.zoomIn"), role: "zoomIn" },
        { label: t("electron.menu.zoomOut"), role: "zoomOut" },
        { label: t("electron.menu.resetZoom"), role: "resetZoom" },
        { type: "separator" },
        { label: t("electron.menu.toggleFullscreen"), role: "togglefullscreen" },
        {
          label: t("electron.menu.devtools"),
          accelerator: "CmdOrCtrl+Shift+I",
          click: () => mainWindow?.webContents.toggleDevTools(),
        },
      ],
    },
    {
      label: t("electron.menu.help"),
      submenu: [
        {
          label: t("electron.menu.checkUpdates"),
          click: () => {
            showMainWindow();
            updater?.check({ manual: true });
          },
        },
        { type: "separator" },
        {
          label: t("electron.menu.aboutApp", { name: APP_NAME }),
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: "info",
              title: t("electron.menu.about"),
              message: `${APP_NAME} ${app.getVersion()}`,
              detail: t("electron.menu.aboutDetail"),
            });
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* ---------------- 主窗口 ---------------- */

function promptCloseAction(win) {
  if (closePromptOpen) return;
  closePromptOpen = true;
  dialog
    .showMessageBox(win, {
      type: "question",
      title: t("electron.closePrompt.title", { name: APP_NAME }),
      message: t("electron.closePrompt.message"),
      detail: t("electron.closePrompt.detail"),
      buttons: [t("electron.closePrompt.hideToTray"), t("electron.closePrompt.quit"), t("common.cancel")],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
      checkboxLabel: t("electron.closePrompt.remember"),
      checkboxChecked: false,
    })
    .then(({ response, checkboxChecked }) => {
      closePromptOpen = false;
      if (response === 2) return;
      const action = response === 0 ? "tray" : "quit";
      if (checkboxChecked) saveDesktopConfig({ closeAction: action });
      if (action === "tray") hideToTray();
      else quitApp();
    })
    .catch(() => {
      closePromptOpen = false;
    });
}

function createWindow(url, { startHidden = false } = {}) {
  const state = loadWindowState();
  const iconFile = path.join(APP_ROOT, "public", "icon.png");
  const win = new BrowserWindow({
    width: state.width,
    height: state.height,
    x: state.x,
    y: state.y,
    minWidth: 1080,
    minHeight: 680,
    show: false,
    backgroundColor: themeWindowBackground(),
    title: APP_NAME,
    icon: fs.existsSync(iconFile) ? iconFile : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  mainWindow = win;
  if (state.maximized) win.maximize();

  if (!startHidden) {
    win.once("ready-to-show", () => {
      win.show();
    });
  }

  // 外部链接交给系统浏览器，避免在应用窗口里跳走
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:\/\//i.test(target)) openExternal(target);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, target) => {
    const local = url.replace(/\/$/, "");
    if (!target.startsWith(local)) {
      event.preventDefault();
      if (/^https?:\/\//i.test(target)) openExternal(target);
    }
  });

  // 关闭窗口：按配置询问 / 隐藏到托盘 / 直接退出
  win.on("close", (event) => {
    saveWindowState(win);
    if (isQuitting || cleanupStarted) return;
    if (!tray) return; // 没有托盘时关闭即退出
    const config = loadDesktopConfig();
    if (config.closeAction === "tray") {
      event.preventDefault();
      hideToTray();
      return;
    }
    if (config.closeAction === "quit") return;
    event.preventDefault();
    promptCloseAction(win);
  });
  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null;
  });

  win.loadURL(url);
  return win;
}

/* ---------------- IPC ---------------- */

function desktopConfigPayload(config = loadDesktopConfig()) {
  return {
    ...config,
    trayAvailable: Boolean(tray),
    autoLaunchSupported: process.platform === "win32" || process.platform === "darwin",
  };
}

function registerIpc() {
  ipcMain.handle("desktop:pick-folder", async (event, options = {}) => {
    const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
    const result = await dialog.showOpenDialog(win, {
      title: options.title || t("electron.pickFolderTitle"),
      defaultPath: options.defaultPath || undefined,
      properties: ["openDirectory"],
      buttonLabel: t("electron.pickFolderButton"),
    });
    if (result.canceled || !result.filePaths.length) return null;
    return result.filePaths[0];
  });

  ipcMain.handle("desktop:open-external", async (event, url) => {
    openExternal(url);
    return true;
  });

  ipcMain.handle("desktop:open-path", async (event, target) => {
    if (!target) return false;
    const error = await shell.openPath(String(target));
    return error === "";
  });

  ipcMain.handle("desktop:restart", async () => {
    isQuitting = true;
    app.relaunch();
    app.exit(0);
    return true;
  });

  ipcMain.handle("desktop:app-info", async () => ({
    name: APP_NAME,
    version: app.getVersion(),
    platform: process.platform,
    isPackaged: app.isPackaged,
    userData: app.getPath("userData"),
    dataDir: path.join(app.getPath("userData"), "data"),
  }));

  ipcMain.handle("desktop:get-config", async () => desktopConfigPayload());

  ipcMain.handle("desktop:set-locale", async (event, localeSetting) => refreshElectronLocale(localeSetting || "auto"));

  ipcMain.handle("desktop:set-window-background", async (event, color) => {
    const value = String(color || "");
    if (mainWindow && !mainWindow.isDestroyed() && /^#[0-9a-fA-F]{3,8}$/.test(value)) {
      mainWindow.setBackgroundColor(value);
    }
    return true;
  });

  ipcMain.handle("desktop:set-config", async (event, patch = {}) => {
    const next = loadDesktopConfig();
    if (["ask", "tray", "quit"].includes(patch.closeAction)) next.closeAction = patch.closeAction;
    if (typeof patch.autoLaunch === "boolean") next.autoLaunch = patch.autoLaunch;
    const saved = saveDesktopConfig(next);
    if (patch.autoLaunch !== undefined) applyAutoLaunch(saved.autoLaunch);
    return desktopConfigPayload(saved);
  });

  /* ---------- 软件更新（GitHub Release） ---------- */
  ipcMain.handle("update:get-state", async () => updater?.getState() || null);
  ipcMain.handle("update:check", async () => (updater ? await updater.check({ manual: true }) : null));
  ipcMain.handle("update:download", async () => {
    if (!updater) throw new Error(t("electron.updaterNotReady"));
    return await updater.download();
  });
  ipcMain.handle("update:install", async () => (updater ? updater.install() : false));
  ipcMain.handle("update:launch-new", async () => (updater ? updater.launchNew() : false));
  ipcMain.handle("update:open-folder", async () => (updater ? updater.openFolder() : false));
  ipcMain.handle("update:set-config", async (event, patch = {}) => (updater ? updater.setConfig(patch) : null));
  ipcMain.handle("update:skip", async (event, version) => (updater ? updater.skipVersion(version) : null));
}

/* ---------------- 启动与退出 ---------------- */

async function bootstrap() {
  const userData = app.getPath("userData");
  const dataDir = path.join(userData, "data");

  // 先注入数据目录，再加载服务端模块，保证所有模块使用打包后的可写目录
  settingsModule = await import(pathToFileURL(path.join(APP_ROOT, "server", "settings.js")).href);
  settingsModule.setDataDir(dataDir);
  refreshElectronLocale();

  serverModule = await import(pathToFileURL(path.join(APP_ROOT, "server", "index.js")).href);
  procsModule = await import(pathToFileURL(path.join(APP_ROOT, "server", "lib", "procs.js")).href);

  // 开启远程访问时监听 0.0.0.0 + 固定端口；否则只监听本机回环 + 随机空闲端口
  const web = settingsModule.getSettings().web || {};
  let port;
  let host;
  if (web.enabled) {
    host = web.host || "0.0.0.0";
    port = Number(web.port) || 4322;
  } else {
    host = "127.0.0.1";
    port = await getFreePort();
  }
  serverHandle = await serverModule.startServer({ port, host, dataDir });

  // 同步开机自启注册表状态（默认关闭）
  const config = loadDesktopConfig();
  applyAutoLaunch(config.autoLaunch);

  // 注册通知友好名称，避免通知顶部显示 electron.app.xxx
  registerToastIdentity();
  createTray();
  const startHidden = process.argv.includes("--hidden") && Boolean(tray);
  createWindow(serverHandle.url, { startHidden });

  // 更新系统：使用桌面配置中的 update 段，状态广播给主窗口
  updater = createUpdater({
    getUpdateConfig: () => loadDesktopConfig().update,
    saveUpdateConfig: (patch) => saveDesktopConfig({ update: patch }).update,
    broadcastState: (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("update:state", state);
      }
    },
  });
  updater.init();
}

if (gotLock) {
  // 启动时先用系统语言，等读取到设置后再切换为用户选择的面板语言
  i18n.setLocaleSetting("auto", app.getLocale());

  app.on("second-instance", () => {
    showMainWindow();
  });

  app.whenReady().then(async () => {
    buildMenu();
    registerIpc();
    try {
      await bootstrap();
    } catch (error) {
      dialog.showErrorBox(t("electron.startFailed"), String(error?.stack || error?.message || error));
      app.quit();
    }
  });

  app.on("activate", () => {
    showMainWindow();
  });

  app.on("window-all-closed", () => {
    if (isQuitting || cleanupStarted) return;
    // 托盘不可用或用户选择了「直接退出」时，窗口关闭即退出应用
    if (!tray || loadDesktopConfig().closeAction === "quit") quitApp();
  });

  app.on("before-quit", (event) => {
    isQuitting = true;
    if (cleanupStarted) return;
    cleanupStarted = true;
    // 退出前结束仍在运行的 astro dev / build 子进程，再关闭内嵌服务
    try {
      procsModule?.killTaskIfRunning?.();
    } catch {
      /* 忽略清理异常 */
    }
    if (tray) {
      try {
        tray.destroy();
      } catch {
        /* 忽略托盘销毁异常 */
      }
      tray = null;
    }
    if (serverHandle) {
      event.preventDefault();
      const handle = serverHandle;
      serverHandle = null;
      handle
        .close()
        .catch(() => {})
        .finally(() => app.exit(0));
    }
  });
}
