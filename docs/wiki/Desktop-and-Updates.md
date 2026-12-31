# 桌面端与自动更新

[← 返回 Wiki 首页](./Home.md)

Firefly Astro Manager 桌面端基于 **Electron** 运行：主进程（`electron/main.cjs`）启动内嵌的 Express 服务（`server/index.js`），再在 `BrowserWindow` 中加载本地回环地址；预加载脚本（`electron/preload.cjs`）通过 `contextBridge` 暴露 `window.desktop`，供原生对话框、重启、主题/语言同步与自动更新调用。自动更新（`electron/updater.cjs`）基于 GitHub Release，安装版走 `electron-updater` 静默安装，便携版下载 `-portable.exe` 后由用户手动替换。

| 文件 | 职责 |
|---|---|
| `electron/main.cjs` | 单实例、数据目录注入、内嵌服务、窗口/菜单/托盘、关闭行为、IPC、退出清理 |
| `electron/preload.cjs` | 暴露 `window.desktop`（含 `update` 子对象） |
| `electron/updater.cjs` | 更新检查/下载/安装、便携版直链下载与校验、多语言错误提示 |
| `electron/i18n.cjs` | 主进程多语言（托盘/菜单/对话框/更新提示） |
| `electron-builder.yml` | 打包配置（NSIS 安装包 + 便携版 + GitHub 更新源） |
| `package.json` | 版本号唯一来源（`version`）、入口 `main: "electron/main.cjs"`、脚本与依赖 |

---

## 1. Electron 架构与生命周期

### 1.1 入口与单实例锁

- `APP_NAME = "Firefly Astro Manager"`，`APP_ID = "com.supermini233.fireflyastromanager"`；启动时调用 `app.setName(APP_NAME)` 与 `app.setAppUserModelId(APP_ID)`（与安装包 `appId` 一致，用于任务栏分组与 Windows 通知身份）。
- `app.requestSingleInstanceLock()` 获取单实例锁；未获取到时直接 `app.quit()`，后续逻辑全部在 `if (gotLock)` 分支中注册。
- 已运行实例收到 `second-instance` 事件时调用 `showMainWindow()` 唤回主窗口。
- `APP_ROOT = path.join(__dirname, "..")`：开发时为项目根目录，打包后为 `resources/app`。

### 1.2 启动流程（`bootstrap`）

`app.whenReady()` 后依次执行：`buildMenu()` → `registerIpc()` → `bootstrap()`，其中 `bootstrap` 步骤为：

1. 读取 `userData`，令 `dataDir = <userData>/data`。
2. 动态 `import` 服务端设置模块 `server/settings.js`，调用 `settingsModule.setDataDir(dataDir)` 注入数据目录（必须在加载其它服务端模块之前，保证 `settings.json`、`history/`、`trash/`、`backups/`、`themes/` 都落到可写的用户目录）。
3. 调用 `refreshElectronLocale()`：按 `settings.json` 的 `appearance.language` 刷新主进程语言与菜单。
4. 动态 `import` `server/index.js` 与 `server/lib/procs.js`。
5. 根据 `settings.web` 决定监听地址并启动内嵌服务（见 1.3）。
6. 读取 `desktop-config.json` 并同步开机自启注册表状态（`applyAutoLaunch(config.autoLaunch)`）。
7. `registerToastIdentity()` 注册 AUMID 友好名称；`createTray()` 创建托盘。
8. 计算 `startHidden = process.argv.includes("--hidden") && Boolean(tray)`，调用 `createWindow(serverHandle.url, { startHidden })`。
9. 创建更新模块 `createUpdater({ getUpdateConfig, saveUpdateConfig, broadcastState })` 并 `updater.init()`；`broadcastState` 通过 `mainWindow.webContents.send("update:state", state)` 推送状态。

若 `bootstrap()` 抛出异常（如内嵌服务启动失败），主进程弹 `dialog.showErrorBox(t("electron.startFailed"), stack)`（标题「启动失败」）后 `app.quit()`。

启动参数：

- `--hidden`：开机自启或手动传入时，若托盘可用则不显示主窗口，直接常驻托盘（窗口仍会创建并加载页面）。
- `AAM_UPDATE_API_BASE`、`AAM_UPDATE_DEV_CONFIG`、`PORTABLE_EXECUTABLE_FILE` / `PORTABLE_EXECUTABLE_DIR`：仅更新模块读取（见第 3 节）。

### 1.3 内嵌 Express 服务

- `getFreePort()`：在 `127.0.0.1` 上 `net.createServer().listen(0)` 探测系统分配的空闲端口后立即关闭并返回端口号，避免端口冲突。
- 未开启 Web 远程访问时：`host = "127.0.0.1"`，`port = await getFreePort()`（随机空闲端口，仅本机可访问）。
- 已开启远程访问（`settings.web.enabled` 为真）时：`host = web.host || "0.0.0.0"`，`port = Number(web.port) || 4322`（固定端口）。
- `serverModule.startServer({ port, host, dataDir })` 返回 `{ server, port, host, url, close() }`；其中 `url` 固定为 `http://127.0.0.1:<实际端口>/`，窗口加载该地址。
- 启动失败会 `reject`，由 `bootstrap` 的 `catch` 弹「启动失败」错误框并退出。

### 1.4 主窗口创建（`createWindow`）

| 选项 | 值 |
|---|---|
| 尺寸 | 读取 `window-state.json` 的 `width` / `height` / `x` / `y`；无文件时默认 `1360 × 880` |
| 最小尺寸 | `minWidth: 1080`、`minHeight: 680` |
| 显示时机 | `show: false`，非 `startHidden` 时在 `ready-to-show` 后 `show()`；`state.maximized` 为真则 `maximize()` |
| 背景色 | `themeWindowBackground()`：读取当前主题 `theme.json` 的 `preview.bg`（先查 `<userData>/data/themes/<id>`，再查 `<APP_ROOT>/themes/<id>`）；`appearance.mode === "system"` 时按 `nativeTheme.shouldUseDarkColors` 在 `systemDarkTheme` / `systemLightTheme` 中选择；读取失败回退 `#0f1115` |
| 标题 / 图标 | `title: APP_NAME`；`public/icon.png` 存在时作为窗口图标 |
| 菜单栏 | `autoHideMenuBar: true` |
| preload | `path.join(__dirname, "preload.cjs")` |
| 安全选项 | `contextIsolation: true`、`nodeIntegration: false`、`spellcheck: false` |

`mainWindow` 被销毁后，`showMainWindow()` 会用 `serverHandle.url` 重新创建窗口；`closed` 事件中清空 `mainWindow` 引用。

### 1.5 应用菜单（`buildMenu`）

模板全部通过 `t("electron.menu.*")` 本地化：

- **文件**：重新加载界面（`CmdOrCtrl+R`，`webContents.reload()`）、打开数据目录（`shell.openPath(<userData>/data)`）、退出（`CmdOrCtrl+Q`，`quitApp()`）。
- **编辑**：撤销 / 重做 / 剪切 / 复制 / 粘贴 / 全选（原生 `role`）。
- **视图**：放大 / 缩小 / 重置缩放、切换全屏、开发者工具（`CmdOrCtrl+Shift+I`，`toggleDevTools()`）。
- **帮助**：检查更新（`showMainWindow()` 后 `updater.check({ manual: true })`）；关于（`dialog.showMessageBox`，消息为 `${APP_NAME} ${app.getVersion()}`，详情为 `electron.menu.aboutDetail`）。

### 1.6 托盘（`createTray` / `buildTrayMenu`）

- 图标候选：`public/tray.png` → `public/icon.png`；都不存在时 `tray` 为 `null`（此时关闭窗口即退出，不拦截）。
- 提示文字为 `APP_NAME`；`click` 与 `double-click` 调用 `showMainWindow()`；`right-click` 每次重新构建菜单再弹出，保证远程访问地址最新。
- 右键菜单项：
  1. 显示主界面（`showMainWindow()`）
  2. 在浏览器中打开（`shell.openExternal(serverHandle.url)`）
  3. 复制远程访问地址（仅当 `settings.web.enabled` 且能取到局域网 IPv4 时出现，子菜单每项为 `http://<address>:<web.port>/`，点击写入剪贴板）
  4. 分隔线
  5. 检查更新（先显示主窗口，再 `updater.check({ manual: true })`）
  6. 打开数据目录（`shell.openPath(<userData>/data)`）
  7. 分隔线
  8. `Firefly Astro Manager · by Supermini233`（禁用项）
  9. 退出（`quitApp()`）
- `hideToTray()`：保存窗口状态 → `mainWindow.hide()`；首次隐藏时通过 `tray.displayBalloon` 显示 `electron.tray.balloon` 气泡提示（仅一次）。

### 1.7 外部链接与导航拦截

- `setWindowOpenHandler`：任何新窗口请求都返回 `{ action: "deny" }`；目标为 `http(s)://` 时调用 `openExternal(url)` → `shell.openExternal`。
- `will-navigate`：以当前页面地址（去掉末尾 `/`）为前缀判断是否站内；站外跳转 `event.preventDefault()`，若为 `http(s)://` 则用系统浏览器打开。

### 1.8 关闭行为与 `desktop-config.json`

配置文件位置：`<userData>/desktop-config.json`（Windows 为 `%APPDATA%\Firefly Astro Manager\desktop-config.json`）。完整结构（默认值）：

```json
{
  "closeAction": "ask",
  "autoLaunch": false,
  "update": {
    "autoCheck": true,
    "interval": "6h",
    "channel": "stable",
    "owner": "huang233893",
    "repo": "Firefly-Astro-Manager",
    "token": "",
    "proxy": "",
    "skippedVersion": "",
    "lastCheckAt": "",
    "lastResult": ""
  }
}
```

- `closeAction` 仅接受 `ask` / `tray` / `quit`，非法值回退 `ask`；`autoLaunch` 转为布尔；`update` 段在读取时与 `DEFAULT_UPDATE_CONFIG` 合并，写入 `update` 补丁时做浅合并（`saveDesktopConfig({ update: patch })`）。
- 读取失败（首次启动文件不存在等）返回默认配置。
- `desktop:get-config` / `desktop:set-config` 返回的 payload 在配置之外附加两个运行时字段：`trayAvailable`（`Boolean(tray)`）与 `autoLaunchSupported`（`process.platform === "win32" || "darwin"`）。

窗口 `close` 事件处理顺序：

1. 先 `saveWindowState(win)` 保存窗口状态。
2. 若 `isQuitting || cleanupStarted` 为真（托盘退出 / 关闭时选择退出 / 菜单退出），放行关闭。
3. 若没有托盘（`!tray`），放行关闭（随后 `window-all-closed` 退出应用）。
4. 读取配置：`closeAction === "tray"` → `event.preventDefault()` 并 `hideToTray()`；`closeAction === "quit"` → 放行。
5. `closeAction === "ask"` → `event.preventDefault()` 并 `promptCloseAction(win)`：弹出询问对话框（复选框「记住我的选择」，按钮「隐藏到托盘」/「退出应用」/「取消」，`defaultId: 0`、`cancelId: 2`、`noLink: true`）；选择「取消」不做任何操作；勾选记住时把 `tray` 或 `quit` 写回 `closeAction`；否则执行隐藏到托盘或 `quitApp()`。同一时刻只允许一个询问框（`closePromptOpen` 保护）。

`window-all-closed`：若既非退出流程也没有托盘，或 `closeAction === "quit"`，调用 `quitApp()` 退出；否则应用继续在托盘常驻（内嵌服务与 Web 远程访问继续运行）。

### 1.9 窗口状态

- 文件：`<userData>/window-state.json`，内容为 `{ width, height, x, y, maximized }`。
- 保存时机：窗口 `close` 事件与 `hideToTray()`；若当前最大化则记录 `getNormalBounds()`，并写入 `maximized: true`。
- 读取时仅当 `width` / `height` 为有限数值才采用，否则回退 `{ width: 1360, height: 880 }`。

### 1.10 开机自启

`applyAutoLaunch(enabled)`：

- 仅 `win32` / `darwin` 生效；
- 调用 `app.setLoginItemSettings({ openAtLogin: Boolean(enabled), ... })`；
- Windows 下附加 `path: process.execPath`，`args`：已打包时为 `["--hidden"]`，开发时为 `[path.resolve(process.argv[1] || "."), "--hidden"]`；
- 调用时机：启动 `bootstrap` 时按配置同步一次；`desktop:set-config` 传入 `autoLaunch` 时立即应用并写盘。

### 1.11 退出清理（`before-quit`）

`before-quit` 触发时：置 `isQuitting = true`；若 `cleanupStarted` 已为真则直接返回（避免重复清理）；否则置 `cleanupStarted = true` 并：

1. 调用 `procsModule.killTaskIfRunning()` 结束仍在运行的 `astro dev` / `build` 子进程（Windows 下 `taskkill /PID <pid> /T /F`）。
2. 销毁托盘并置空。
3. 若存在 `serverHandle`：`event.preventDefault()` 延迟退出，调用 `handle.close()`，无论成功失败都在 `finally` 中 `app.exit(0)` 结束进程。

`quitApp()` 只做 `isQuitting = true; app.quit()`。`desktop:restart` 则是 `app.relaunch()` + `app.exit(0)`（立即重启）。

---

## 2. `window.desktop` 预加载 API

`electron/preload.cjs` 通过 `contextBridge.exposeInMainWorld("desktop", ...)` 暴露；仅在 Electron 窗口内存在，浏览器直接访问时 `window.desktop` 为 `undefined`（前端据此隐藏桌面专属功能）。所有方法均返回 `ipcRenderer.invoke` 的 Promise。

### 2.1 基础能力

| 方法 | 参数 | 返回 | IPC channel | 主进程行为 |
|---|---|---|---|---|
| `isDesktop` | —（属性，值 `true`） | `true` | — | 用于前端判断是否桌面环境 |
| `pickFolder(options?)` | `{ title?, defaultPath? }` | 选中目录路径字符串；取消/未选返回 `null` | `desktop:pick-folder` | 以当前窗口为父窗口调用 `dialog.showOpenDialog`，`properties: ["openDirectory"]`；标题默认 `electron.pickFolderTitle`（「选择博客根目录」），按钮 `electron.pickFolderButton`（「选择此目录」） |
| `openExternal(url)` | `url` | `true` | `desktop:open-external` | 仅 `http(s)://` 才调用 `shell.openExternal`，否则静默忽略 |
| `openPath(target)` | 路径字符串 | 成功 `true`，失败或无参数 `false` | `desktop:open-path` | `shell.openPath(String(target))`，返回 `error === ""` |
| `restart()` | — | `true` | `desktop:restart` | `isQuitting = true; app.relaunch(); app.exit(0)` 立即重启（用于「保存并重启应用」使 Web 远程访问配置生效） |
| `appInfo()` | — | `{ name, version, platform, isPackaged, userData, dataDir }` | `desktop:app-info` | 返回应用名、`app.getVersion()`、平台、是否打包、`userData` 与 `<userData>/data` |
| `getConfig()` | — | 桌面配置 payload（含 `closeAction`、`autoLaunch`、`update`、`trayAvailable`、`autoLaunchSupported`） | `desktop:get-config` | 读取 `desktop-config.json` 并附加运行时字段 |
| `setConfig(patch)` | `{ closeAction?, autoLaunch? }` | 更新后的桌面配置 payload | `desktop:set-config` | 仅接受合法 `closeAction` 与布尔 `autoLaunch`；写盘；若传入 `autoLaunch` 则调用 `applyAutoLaunch`；不处理 `update` 段（更新配置走 `update.setConfig`） |
| `setLocale(localeSetting)` | `"auto"` / `"zh-CN"` / `"zh-TW"` / `"en-US"`（缺省 `"auto"`） | 解析后的主进程 locale（如 `zh-CN`） | `desktop:set-locale` | `refreshElectronLocale(localeSetting \|\| "auto")`：更新 `electron/i18n.cjs` 当前语言、重建菜单、刷新托盘提示 |
| `setWindowBackground(color)` | 十六进制颜色字符串（`#rgb`~`#rrggbbaa`） | `true` | `desktop:set-window-background` | 校验 `/^#[0-9a-fA-F]{3,8}$/` 后调用 `mainWindow.setBackgroundColor(value)`，用于主题切换时同步窗口底色（对应主题 `preview.bg`） |

### 2.2 自动更新（`window.desktop.update`）

| 方法 | 参数 | 返回 | IPC channel | 主进程行为 |
|---|---|---|---|---|
| `getState()` | — | 更新状态快照或 `null` | `update:get-state` | `updater.getState()`（未初始化时为 `null`） |
| `check()` | — | 检查后的状态快照或 `null` | `update:check` | `updater.check({ manual: true })` |
| `download()` | — | 下载后的状态快照；便携版出错时 reject（错误消息为友好提示） | `update:download` | 未初始化时抛 `electron.updaterNotReady`（「更新模块尚未初始化」）；否则 `updater.download()` |
| `install()` | — | `true` / `false` | `update:install` | 便携版（`manualReplace`）启动临时目录中的新版并退出；安装版在 `downloaded` 状态调用 `autoUpdater.quitAndInstall(true, true)` |
| `launchNew()` | — | `true` / `false` | `update:launch-new` | 若 `filePath` 存在则延迟启动新版并 `app.quit()`；否则返回 `false` |
| `openFolder()` | — | `true` / `false` | `update:open-folder` | `shell.showItemInFolder(filePath)` 在资源管理器中定位已下载文件 |
| `setConfig(patch)` | `{ autoCheck?, interval?, channel?, owner?, repo?, token?, proxy? }` | 更新后的状态快照或 `null` | `update:set-config` | `updater.setConfig(patch)`：校验字段、写回 `desktop-config.json` 的 `update` 段、重新应用代理/Token/源/通道、重排自动检查定时器并广播状态 |
| `skip(version)` | 版本号字符串 | 更新后的状态快照或 `null` | `update:skip` | `updater.skipVersion(version)`：写入 `update.skippedVersion`，并将当前状态标记 `skipped: true` |
| `onState(callback)` | 回调 `(state) => void` | 取消订阅函数 | 监听 `update:state` | 主进程通过 `broadcastState` 主动推送完整状态快照 |

> `launchNew` 目前主要作为主进程保留能力；界面弹窗的「立即运行新版并退出」按钮调用的是 `update.install()`（便携版路径会执行同样的启动并退出逻辑）。

前端调用位置：`public/js/theme.js`（主题底色同步 `setWindowBackground`）、`public/js/app.js`（启动时 `setLocale`，存在 `window.desktop.update` 时动态加载 `update-ui.js` 并订阅更新状态）、`public/js/pages/appearance.js`（切换语言 `setLocale`、导入主题 `pickFolder`）、`public/js/pages/settings.js`（桌面与托盘卡片 `getConfig`/`setConfig`、选目录、保存并重启 `restart`）、`public/js/onboarding.js`（`pickFolder`）、`public/js/update-ui.js`（全部更新操作）。

---

## 3. 自动更新系统（`electron/updater.cjs`）

模块导出 `{ createUpdater, DEFAULT_UPDATE_CONFIG, DEFAULT_REPO }`，由主进程在窗口创建后实例化并 `init()`。模块加载时读取环境变量：

| 常量 | 来源 | 说明 |
|---|---|---|
| `DEFAULT_REPO` | 常量 | `{ owner: "huang233893", repo: "Firefly-Astro-Manager" }` |
| `API_BASE` | `AAM_UPDATE_API_BASE`（缺省 `https://api.github.com`，去掉末尾 `/`） | 便携版直链下载调用 GitHub API 的基础地址，可指向本地 mock |
| `DEV_CONFIG` | `AAM_UPDATE_DEV_CONFIG === "1"` | 开发模式下启用 `autoUpdater.forceDevUpdateConfig = true`（读取 `dev-app-update.yml`）并跳过 `setFeedURL` |
| `IS_PORTABLE` | 环境变量 `PORTABLE_EXECUTABLE_FILE` 或 `PORTABLE_EXECUTABLE_DIR` 任一存在 | electron-builder 便携版运行时注入，用于识别便携版 |

`state.supported = app.isPackaged || DEV_CONFIG`：既未打包又未启用开发配置时，检查更新会进入 `dev` 状态并提示「开发模式不检查更新（打包后可用）」。

### 3.1 配置默认值与持久化

`DEFAULT_UPDATE_CONFIG`：

| 字段 | 默认值 | 说明 |
|---|---|---|
| `autoCheck` | `true` | 是否开启自动检查 |
| `interval` | `"6h"` | 自动检查周期：`startup`（仅启动检查）/ `6h` / `daily` / `weekly` |
| `channel` | `"stable"` | 更新通道：`stable` / `beta`（`beta` 时 `autoUpdater.allowPrerelease = true`） |
| `owner` | `"huang233893"` | 更新源 GitHub 仓库所有者 |
| `repo` | `"Firefly-Astro-Manager"` | 更新源仓库名 |
| `token` | `""` | GitHub Token（提升 API 限额 / 支持私有仓库） |
| `proxy` | `""` | HTTP 代理地址（如 `http://127.0.0.1:7890`） |
| `skippedVersion` | `""` | 用户跳过不再提示的版本号 |
| `lastCheckAt` | `""` | 最近一次检查的 ISO 时间（持久化） |
| `lastResult` | `""` | 最近一次检查结果文本（持久化，用于设置页展示） |

持久化位置：`%APPDATA%\Firefly Astro Manager\desktop-config.json` 的 `update` 段。主进程注入的 `getUpdateConfig` 读取该段并与默认值合并；`saveUpdateConfig(patch)` 浅合并写回。`persistResult(result)` 每次检查结束（发现新版本 / 已是最新 / 检查失败）时更新 `lastCheckAt`、`lastResult` 并写盘。

`setConfig(patch)` 的校验规则：

- `autoCheck` 仅接受布尔值；
- `interval` 必须是 `INTERVAL_MS` 的键（`startup` / `6h` / `daily` / `weekly`）；
- `channel` 仅接受 `stable` / `beta`；
- `owner` / `repo` 为字符串时 `trim()`，为空则回退默认值；
- `token` / `proxy` 为字符串时 `trim()`。

写入后立即 `applyConfig()`、`scheduleAutoCheck()`、`emit({})` 并返回最新快照。

### 3.2 `update:state` 状态结构

`getState()` / `update:state` 推送的是 `snapshot()`：状态字段 + 实时的 `currentVersion`、`isPortable` 与当前 `config`。

| 字段 | 类型 | 说明 |
|---|---|---|
| `status` | string | 状态值：`idle`、`checking`、`available`、`not-available`、`downloading`、`downloaded`、`error`、`dev` |
| `currentVersion` | string | `app.getVersion()`（每次快照实时读取） |
| `version` | string | 新版本号（`available` / `downloading` / `downloaded` 时有值） |
| `releaseDate` | string | 发布时间（来自 `update-available` 事件） |
| `releaseNotes` | string | 更新说明（字符串 / 数组 / 对象经 `parseReleaseNotes` 归一为字符串） |
| `mandatory` | boolean | 是否强制更新 |
| `skipped` | boolean | 当前版本是否被用户跳过 |
| `percent` / `transferred` / `total` / `bytesPerSecond` | number | 下载进度（百分比 0-100、已下载字节、总字节、速度） |
| `error` | string | 友好错误信息 |
| `manualCheck` | boolean | 本次检查是否由用户手动触发 |
| `isPortable` | boolean | 是否便携版 |
| `manualReplace` | boolean | 下载完成后是否需要手动替换（便携版为 `true`） |
| `filePath` | string | 已下载更新包的完整路径（便携版为临时目录文件） |
| `lastCheckAt` / `lastResult` | string | 最近检查时间与结果 |
| `supported` | boolean | 当前环境是否支持更新检查 |
| `message` | string | 部分状态附带的提示（`dev` 的开发模式提示、`not-available` 的已是最新提示；`check()` 开始新检查时清空） |
| `config` | object | 当前合并后的更新配置 |

`emit(patch)` 将补丁合并进内部 `state` 后调用 `broadcastState(snapshot())`，再返回快照。

### 3.3 检查策略与调度

- `init()`：防止重复初始化（`started` 标志）；从配置恢复 `lastCheckAt` / `lastResult`；计算 `supported`；绑定 `electron-updater` 事件；`applyConfig()`；`scheduleAutoCheck()`。
- `scheduleAutoCheck()`：先清除已有定时器；若 `!config.autoCheck || !state.supported` 则不再安排。否则：
  - 启动后 **15 秒**静默检查一次（`check({ manual: false })`）；
  - 当 `interval` 对应毫秒数大于 0 时（`6h` = 6 小时、`daily` = 24 小时、`weekly` = 7 天），用 `setInterval` 周期性检查；若当前状态为 `checking` 或 `downloading` 则跳过该次触发。`startup` 对应 0，仅保留启动后的 15 秒检查。
- `check({ manual })`：不支持时发 `status: "dev"`；处于 `checking` / `downloading` 时直接返回当前快照（不并发）；否则置 `manualCheck`、`applyConfig()`、发出 `status: "checking"`（重置进度与错误），调用 `autoUpdater.checkForUpdates()`；抛错或 `error` 事件都转成友好错误并 `emit({ status: "error" })`。
- 手动触发入口：设置页「软件更新」→「立即检查」、菜单「帮助 → 检查更新」、托盘右键「检查更新」（均走 `update:check` → `manual: true`，后两者先显示主窗口）。

### 3.4 更新源、Token、代理与通道（`applyConfig`）

- **Token**：配置了 `token` 时写入 `process.env.GH_TOKEN`，否则删除该变量。`setFeedURL` 中填了 Token 会附加 `private: true, token`（走私有仓库通道并提升限额）。
- **代理**：同时应用于 `session.defaultSession` 与 `session.fromPartition("electron-updater", { cache: false })`（`electron-updater` 使用独立会话请求）：`proxy` 非空时 `setProxy({ proxyRules: proxy, proxyBypassRules: "<local>" })`，为空时 `setProxy({ mode: "system" })` 跟随系统代理。
- **更新源**：非 `DEV_CONFIG` 时调用 `autoUpdater.setFeedURL({ provider: "github", owner, repo, ...(token ? { private: true, token } : {}) })`；异常时静默忽略，回退打包内置的 `resources/app-update.yml`（由 electron-builder 根据 `publish` 配置生成）。
- **通道与开关**：`allowPrerelease = (channel === "beta")`、`allowDowngrade = false`、`autoDownload = false`、`autoInstallOnAppQuit = false`；`DEV_CONFIG` 时额外 `forceDevUpdateConfig = true`。
- **便携版直链请求函数** `resolveFetch(config)`：配置了代理且 `session.defaultSession.fetch` 可用时使用 `session.defaultSession.fetch`（遵循代理设置），否则使用全局 `fetch`。

### 3.5 `electron-updater` 事件与安装版流程

`wireEvents()` 绑定：

| 事件 | 处理 |
|---|---|
| `update-available` | 归一化更新说明；用正则 `/\[(重要\|强制更新\|mandatory)\]/i` 判断 `mandatory`；`skipped = !mandatory && version === config.skippedVersion`；持久化结果「发现新版本 v…」；发出 `status: "available"` 并清空下载进度、`manualReplace: false` |
| `update-not-available` | 持久化「已是最新版本 v…」；发出 `status: "not-available"` 与 `message` |
| `download-progress` | 发出 `status: "downloading"` 及 `percent`（钳制 0-100）、`transferred`、`total`、`bytesPerSecond` |
| `update-downloaded` | 发出 `status: "downloaded"`，`filePath = info.downloadedFile`、`manualReplace: false`、`percent: 100` |
| `error` | 经 `friendlyError` 转换并持久化「检查更新失败：…」；发出 `status: "error"` |

安装版（非便携）下载与安装：

1. `download()` 仅在 `status === "available"` 时执行；`applyConfig()` 后置 `downloading`，调用 `autoUpdater.downloadUpdate()`；进度由 `download-progress` 事件推送；失败时 `emit({ status: "error" })` 并 `throw new Error(message)`（IPC 端会 reject）。
2. 下载完成弹窗「立即重启并安装」→ `update.install()` → 状态为 `downloaded` 时在 `setImmediate` 中调用 `autoUpdater.quitAndInstall(true, true)`（静默安装并重启）；返回值仍为 `true`。

### 3.6 便携版识别与手动替换流程

便携版通过 `PORTABLE_EXECUTABLE_FILE` / `PORTABLE_EXECUTABLE_DIR` 环境变量识别；**检查仍使用 `electron-updater`**，但下载改为直连 GitHub Release 资源：

1. **获取 Release**（`fetchRelease`）：请求头 `User-Agent: Firefly-Astro-Manager`、`Accept: application/vnd.github+json`，配置了 `token` 时附加 `Authorization: Bearer <token>`。按顺序尝试：
   1. `${API_BASE}/repos/<owner>/<repo>/releases/tags/v<version>`
   2. `${API_BASE}/repos/<owner>/<repo>/releases/tags/<version>`
   3. `${API_BASE}/repos/<owner>/<repo>/releases/latest`
   
   404 时继续尝试下一个地址并记录 `electron.updater.releaseNotFoundWithUrl`；403 直接抛出 `GitHub API 403 rate limit`；其它状态记录 `GitHub API <status>`。
2. **匹配资源**：在 `release.assets` 中优先找文件名匹配 `/-portable\.exe$/i` 且包含版本号的项，其次找任意 `-portable.exe`；都没有则报错 `electron.updater.portableMissing`（「Release v{version} 中没有便携版更新包」）。
3. **下载到临时目录**：`path.join(os.tmpdir(), "firefly-astro-manager-update")`（Windows 即 `%TEMP%\firefly-astro-manager-update\`），文件名为资源原名 `Firefly-Astro-Manager-<version>-portable.exe`；流式写入，约每 400 ms 计算一次速度并 `emit` 下载进度；可被中止（`portableAbort`，错误消息 `electron.updater.cancelled`「已取消下载」）；异常时销毁流并删除半成品文件。
4. **SHA256 校验**（`verifySha256`）：在 assets 中查找名称匹配 `/sha256sums\.txt$/i` 的校验文件并下载；按行查找以当前文件结尾的行，取第一列作为期望哈希，流式计算下载文件 SHA256；不匹配时删除文件并抛出 `electron.updater.checksumMismatch`（「更新包校验失败（SHA256 不匹配）」）。若没有校验文件或其中没有该文件条目，则跳过校验；校验文件请求失败等其它异常不阻断流程。
5. **完成状态**：持久化「已下载新版本 v{version}」，发出 `status: "downloaded"`、`manualReplace: true`、`filePath`。
6. **手动替换 / 立即运行**：
   - 弹窗（`update.downloadedPortableTitle`）展示文件路径与替换说明，按钮为「打开所在文件夹」（`update.openFolder()` → `shell.showItemInFolder`）、「稍后」、「立即运行新版并退出」（`update.install()`）。
   - `install()` 在 `manualReplace` 为真时，若 `filePath` 存在则 `launchAfterQuit(filePath)` 并 `app.quit()`。Windows 下通过 `cmd /c timeout /t 2 /nobreak >nul & start "" "<filePath>"` 延迟 2 秒启动，等旧进程退出并释放单实例锁；非 Windows 直接 `spawn(filePath, [], { detached: true })`。
   - 也可打开文件夹后手动把新版 `-portable.exe` 复制到原便携版所在位置覆盖旧文件。

### 3.7 强制更新与跳过版本

- **强制更新标记**：正则 `/\[(重要|强制更新|mandatory)\]/i` 匹配更新说明（Release 正文），命中时 `mandatory: true`。渲染进程在弹窗中展示「重要更新」徽标与 `update.mandatoryHint` 提示，**不提供**「跳过此版本」与「稍后提醒」按钮，仅保留「立即下载」；即使该版本曾被跳过，`available` 状态仍会弹窗（`!state.skipped || state.mandatory`）。
- **跳过版本**：`skip(version)` 将版本号写入 `update.skippedVersion` 并发出 `skipped: true`。`update-available` 时仅当非强制且版本号与 `skippedVersion` 完全相等才标记 `skipped: true`。
  - 自动检查（`manualCheck: false`）遇到已跳过版本：状态为 `available` 但 `skipped: true`，前端不弹窗也不提示（顶栏徽标同时隐藏），仅设置页仍可看到状态与「下载更新」。
  - 手动检查遇到已跳过版本：不弹更新弹窗，改为 toast 提示 `update.skippedInfo`（已跳过该版本）；设置页卡片仍可手动下载。
- **预发布通道**：`channel: "beta"` 时允许预发布版本（`allowPrerelease = true`），`stable` 时仅正式版；同时 `allowDowngrade = false` 不允许降级。

### 3.8 渲染进程交互流程（`public/js/update-ui.js`）

1. `app.js` 启动时若存在 `window.desktop.update`，动态导入 `update-ui.js` 并调用 `initUpdateUI()`：订阅 `onState` 并拉取一次 `getState()` 作为初始状态。网页版不加载更新逻辑，设置页显示 `webUpdateCard()`（仅通过 `GET /api/app/version` 展示当前版本）。
2. 每次状态变化：更新顶栏徽标（`available` 且未被跳过/或强制更新 → 新版本徽标；`downloading` → 百分比；`downloaded` → 就绪徽标），并处理弹窗/提示：
   - `available`：满足显示条件时对同一版本只弹一次更新弹窗（非强制提供「跳过此版本」「稍后提醒」「立即下载」；强制提供「立即下载」），并显示安装版 / 便携版对应提示（`update.installerHint` / `update.portableHint`）。
   - `not-available` / `dev` / `error`：仅在 `manualCheck` 时弹 toast（已是最新 / 开发模式 / 检查失败）。
   - `downloaded`：按 `${version}-${manualReplace ? "portable" : "installer"}` 去重，只弹一次完成弹窗（便携版为手动替换弹窗，安装版为「立即重启并安装」）。
3. 设置页「软件更新」卡片（`updateCard`）：展示状态文本、进度条、更新说明折叠区、已下载文件路径、最近检查时间/结果；提供「立即检查」「下载更新」「跳过此版本」「打开所在文件夹」「立即运行新版并退出」「重启并安装」等按钮，以及配置表单（自动检查开关、检查周期、更新通道、高级设置中的 `owner`/`repo`/`token`/`proxy`）和「保存设置」。

### 3.9 错误处理与友好提示（i18n key）

`friendlyError(error)` 按错误文本/错误码归类，返回 `electron.updater.*` 语言包文案：

| 匹配条件 | i18n key | 中文提示（zh-CN） |
|---|---|---|
| 匹配 `sha512` / `checksum` / `integrity` | `electron.updater.checksumIncomplete` | 更新包校验失败，可能下载不完整，请重试 |
| 匹配 `403` / `rate limit` | `electron.updater.rateLimited` | GitHub 接口访问受限（可能是请求过于频繁），请稍后再试或填写 GitHub Token |
| 匹配 `404` / `not found` / `HttpError: 404` | `electron.updater.releaseNotFoundHint` | 未找到 Release（请确认仓库已发布版本） |
| 匹配 `ENOTFOUND` / `EAI_AGAIN` / `ETIMEDOUT` / `ECONNREFUSED` / `ECONNRESET` / `net::`（文本或 `code`） | `electron.updater.networkFailed` | 网络连接失败，无法访问 GitHub，请检查网络或代理设置 |
| 其它 | 原始错误文本；为空时 `electron.updater.checkFailedShort` | 检查更新失败 |

其它更新相关 key：`electron.updater.foundNew`（发现新版本 v…）、`upToDate`（已是最新版本 v…）、`checkFailed`（检查更新失败：{message}）、`downloadedNew`（已下载新版本 v…）、`downloadFailed`（下载更新包失败：HTTP {status}）、`portableMissing`（Release v… 中没有便携版更新包）、`checksumMismatch`（更新包校验失败（SHA256 不匹配））、`cancelled`（已取消下载）、`devMode`（开发模式不检查更新（打包后可用））、`releaseNotFound` / `releaseNotFoundWithUrl`、以及 `electron.updaterNotReady`（更新模块尚未初始化，位于 `electron.*` 命名空间）。

### 3.10 主进程多语言（`electron/i18n.cjs`）

- 语言包目录：`path.join(__dirname, "..", "public", "locales")`，读取 `zh-CN.json` / `zh-TW.json` / `en-US.json`（扁平 key，与前端共用同一套文件）；`DEFAULT_LOCALE = "zh-CN"`，`SUPPORTED = ["zh-CN", "zh-TW", "en-US"]`，读取结果按 locale 缓存在 `Map` 中。
- `normalizeLocale(tag)`：小写并把 `_` 归一为 `-`；`zh-tw` / `zh-hk` / `zh-mo` 或包含 `hant` → `zh-TW`；其它 `zh*` → `zh-CN`；`en*` → `en-US`；其余返回 `null`。
- `resolveLocale(setting, systemLocale)`：`setting` 在 `SUPPORTED` 中直接使用（面板里保存的 `"auto"` 不在其中，因此会走系统语言）；否则用 `normalizeLocale(systemLocale)`，再回退 `zh-CN`。
- `setLocaleSetting(setting, systemLocale)`：解析并设置当前语言，加载当前语言目录与简体中文回退目录；返回当前 locale。
- `t(key, params)`：支持 `params.count` 为数字时的复数 key（`${key}.${Intl.PluralRules(current).select(count)}` → `${key}.other`）；当前语言缺失时回退简体中文；两边都缺失时返回 key 本身；支持 `{name}` 占位符插值。
- 使用方式：
  - 启动时先 `i18n.setLocaleSetting("auto", app.getLocale())` 以系统语言构建初始菜单；
  - `refreshElectronLocale()` 读取 `settings.appearance.language` 后重新 `setLocaleSetting`、重建应用菜单并刷新托盘提示；
  - 托盘菜单项、关闭询问对话框、关于对话框、选文件夹对话框、「启动失败」错误框、更新提示均通过 `t("electron.*")` 取文案；
  - `getLocale()` 返回当前语言，供 `desktop:set-locale` 返回值与调试。

---

## 4. 打包与分发配置

`package.json` 关键信息：`name: "firefly-astro-manager"`、`version: "1.2.0"`、`private: true`、`type: "module"`、`main: "electron/main.cjs"`、`engines.node >= 20`；生产依赖包含 `electron-updater ^6.8.11` 等，开发依赖为 `electron ^45.8.3` 与 `electron-builder ^26.18.0`；`npm run desktop` 即 `electron .`，`npm run dist` 为 `electron-builder --win --publish never`。版本号唯一来源是 `package.json` 的 `version`，`app.getVersion()` 在关于菜单与更新状态中实时读取。

### 4.1 `electron-builder.yml` 拆解

| 配置项 | 值 | 说明 |
|---|---|---|
| `appId` | `com.supermini233.fireflyastromanager` | 与主进程 `APP_ID` / AUMID 一致 |
| `productName` | `Firefly Astro Manager` | 安装目录与 `%APPDATA%` 目录名来源 |
| `copyright` | `Copyright © 2026 Supermini233` | 版权信息 |
| `directories.output` | `release` | 打包产物输出目录 |
| `directories.buildResources` | `build` | 图标等构建资源目录 |
| `asar` | `false` | 不使用 asar：服务端 ESM 模块、静态资源与子进程调用在解包目录下最稳定 |
| `files` | 包含 `electron/**/*`、`server/**/*`、`public/**/*`、`themes/**/*`、`package.json`；排除 `data/**`、`scripts/**`、`release/**`、`.trae/**`、`*.log` | 仅打包运行所需代码与资源；生产依赖由 electron-builder 自动纳入 |
| `win.icon` | `build/icon.ico` | 应用图标（多尺寸 16~256） |
| `win.target` | `nsis`（x64）+ `portable`（x64） | 同时产出安装包与单文件便携版 |
| `win.artifactName` | `Firefly-Astro-Manager-${version}-setup.${ext}` | NSIS 安装包命名 |
| `nsis.oneClick` | `false` | 非一键安装，显示安装向导 |
| `nsis.perMachine` | `false` | 默认按当前用户安装（无需管理员） |
| `nsis.allowToChangeInstallationDirectory` | `true` | 可选择安装目录 |
| `nsis.createDesktopShortcut` | `true` | 创建桌面快捷方式 |
| `nsis.createStartMenuShortcut` | `true` | 创建开始菜单快捷方式 |
| `nsis.shortcutName` | `Firefly Astro Manager` | 快捷方式名称 |
| `nsis.uninstallDisplayName` | `Firefly Astro Manager` | 卸载项显示名 |
| `nsis.deleteAppDataOnUninstall` | `false` | 卸载时保留用户数据（`%APPDATA%` 下的设置、数据目录等） |
| `portable.artifactName` | `Firefly-Astro-Manager-${version}-portable.${ext}` | 便携版命名 |
| `publish` | `provider: github`、`owner: huang233893`、`repo: Firefly-Astro-Manager`、`releaseType: release` | 更新源；打包时自动生成 `latest.yml`、blockmap 与 `resources/app-update.yml` |

### 4.2 产物清单与命名

| 产物（位于 `release/`） | 说明 |
|---|---|
| `Firefly-Astro-Manager-<版本>-setup.exe` | NSIS 安装版（推荐）：可选安装目录、创建桌面与开始菜单快捷方式、可从系统卸载，支持自动更新后静默安装 |
| `Firefly-Astro-Manager-<版本>-setup.exe.blockmap` | 安装版增量更新用 blockmap |
| `Firefly-Astro-Manager-<版本>-portable.exe` | 单文件便携版：双击即用，无需安装；更新时下载新版后提示手动替换 |
| `win-unpacked/Firefly Astro Manager.exe` | 免安装解包目录，便于调试 |
| `latest.yml` | `electron-updater` 更新清单（版本、安装包地址、sha512、大小、发布日期） |
| `SHA256SUMS.txt` | 发布产物 SHA256 校验文件（便携版下载后校验用，由发布流程生成） |

发布与上传流程（`npm run release` / `npm run upload` 等）见 [开发与发布](./Development-and-Release.md)。

### 4.3 安装版与便携版差异

| 维度 | 安装版（NSIS） | 便携版（portable） |
|---|---|---|
| 安装方式 | 安装向导，写入本地程序目录，生成快捷方式与卸载项 | 单文件 exe，双击即用，无需安装 |
| 识别方式 | 非便携（环境变量不存在） | 运行时存在 `PORTABLE_EXECUTABLE_FILE` / `PORTABLE_EXECUTABLE_DIR` |
| 更新检查 | `electron-updater` 读取 `app-update.yml` | 同样走 `electron-updater` 检查（状态一致） |
| 更新下载 | `autoUpdater.downloadUpdate()`（安装包） | 通过 GitHub API 直链下载 `-portable.exe` 到 `%TEMP%\firefly-astro-manager-update\` 并校验 `SHA256SUMS.txt` |
| 更新安装 | 「立即重启并安装」→ `quitAndInstall(true, true)` 静默安装并重启 | 弹窗提示手动替换：「打开所在文件夹 / 稍后 / 立即运行新版并退出」，`manualReplace: true` |
| 数据位置 | `%APPDATA%\Firefly Astro Manager\...`（不写安装目录） | 同样使用 `%APPDATA%\Firefly Astro Manager\...`（与 exe 所在位置无关） |

### 4.4 应用数据位置

Windows 下 `userData` 为 `%APPDATA%\Firefly Astro Manager`（由 `productName` / `app.setName` 决定），主要文件：

- `data/`：`settings.json`、`history/`、`trash/`、`backups/`、`themes/`、任务日志等业务数据（网页版位于项目 `data/`，两者不互通）；
- `desktop-config.json`：关闭行为、开机自启与 `update` 更新配置；
- `window-state.json`：窗口尺寸、位置与是否最大化；
- Electron 自身的缓存与日志目录。

---

## 5. 桌面端排障要点

| 现象 | 原因与处理 |
|---|---|
| 启动后弹出「启动失败」错误框并退出 | `bootstrap()` 抛错（如加载服务端模块失败，或内嵌服务监听失败）。开启 Web 远程访问后使用固定端口（默认 4322），若端口被占用会导致 `startServer` 失败，可在 `settings.json` 中修改 `web.port` 或关闭 `web.enabled` 后重试；错误框的详情为完整堆栈。 |
| 面板自身端口是否需要配置 | 未开启远程访问时主进程自动用 `getFreePort()` 在 `127.0.0.1` 选取空闲端口，无需配置；开启远程访问后监听 `web.host || 0.0.0.0` 的固定端口，修改后需「保存并重启应用」（`desktop:restart`）生效。 |
| 关闭窗口后程序仍在运行 | 配置的关闭行为为 `ask`（选择隐藏到托盘）或 `tray`，应用常驻托盘且内嵌服务继续运行；从托盘右键「退出」或菜单「文件 → 退出」可完全退出（会结束运行中的 astro 子进程并关闭内嵌服务）。可在「设置 → 桌面与托盘」改回 `quit`。 |
| 托盘图标不显示 / 没有关闭询问 | 仅当 `public/tray.png` 或 `public/icon.png` 可读取到有效图标时才会创建托盘；无托盘时关闭窗口即退出，不拦截。设置页会显示 `trayAvailable` 对应的可用性提示。 |
| 数据目录位置 | 桌面版数据在 `%APPDATA%\Firefly Astro Manager\data`，与网页版项目下 `data/` 不互通；菜单/托盘「打开数据目录」可直接打开。 |
| 开机自启未生效 | 仅 Windows / macOS 支持（`autoLaunchSupported`）；Windows 写入启动项时带 `--hidden`，启动后若托盘可用则直接常驻托盘不显示窗口。 |
| 更新提示「未找到 Release」 | 仓库尚无 Release 或 `owner/repo` 填错；`friendlyError` 将 404 映射为 `electron.updater.releaseNotFoundHint`，可在设置页「高级设置」改为正确仓库，或先发布首个版本。 |
| 更新检查失败 / 触发限流 | 403 或 `rate limit` 会提示 `electron.updater.rateLimited`；在「软件更新 → 高级设置」填写 GitHub Token（写入 `process.env.GH_TOKEN` 并以 `private: true` 配置 feed）可提升限额。 |
| 网络超时 / 代理问题 | 在高级设置填写 HTTP 代理（同时应用到默认会话与 `electron-updater` 独立会话，便携版直链下载通过 `session.defaultSession.fetch` 走代理）；网络错误映射为 `electron.updater.networkFailed`。 |
| 便携版下载失败或校验失败 | 404/403/网络错误/缺少资源（`portableMissing`）/SHA256 不匹配（`checksumMismatch`，会删除已下载文件）均会转为友好提示；下载中断产生的半成品会被清理，可重试。 |
| 便携版更新后如何替换 | 下载完成后点击「打开所在文件夹」，将 `Firefly-Astro-Manager-<版本>-portable.exe` 复制到原便携版位置覆盖旧文件；或直接点「立即运行新版并退出」，程序会在 2 秒后从临时目录启动新版，旧进程先退出以释放单实例锁。 |
| 更新检查一直提示开发模式 | 仅在已打包应用或设置了 `AAM_UPDATE_DEV_CONFIG=1` 时可用（`state.supported`）；源码 `npm run desktop` 默认不检查更新。 |
| 启动时报找不到 `electron.exe` | 若 `node_modules\electron\dist\electron.exe` 不存在（postinstall 被跳过或下载失败），执行 `node node_modules/electron/install.js` 重新下载；国内可先设置 `ELECTRON_MIRROR`。 |
| 外部链接在应用内打开 | 主进程会拦截新窗口与站外导航并交给系统浏览器；若仍异常，检查地址是否以 `http://` / `https://` 开头。 |

---

## 相关页面

- [开发与发布](./Development-and-Release.md)（打包命令、发布脚本、版本号管理与产物上传）
- [架构总览](./Architecture.md)
- [返回首页](./Home.md)
