# 开发与发布

[← 返回 Wiki 首页](./Home.md)

本页说明 Firefly Astro Manager（v1.2.0）的本地开发环境、npm 脚本、`scripts/` 目录下各自动化脚本的行为，以及发布新版本的完整流程与注意事项。所有命令与参数均以仓库内实际脚本（`package.json`、`scripts/*.mjs`、`electron-builder.yml`）为准。

---

## 1. 开发环境要求

| 项目 | 要求 |
|---|---|
| 操作系统 | Windows 10 / 11 x64（打包目标仅为 `win x64`） |
| Node.js | ≥ 20（`package.json` 的 `engines.node` 声明 `>=20`） |
| npm | 随 Node 自带即可 |
| git | 已安装且在 PATH 中（上传助手与目标博客的 Git 功能依赖） |
| Electron | 由 devDependencies `electron ^45.8.3` 提供，仅源码运行 / 打包需要 |

依赖安装（`package.json` 中 `"type": "module"`，`"main": "electron/main.cjs"`）：

```powershell
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
npm install
```

**国内镜像环境变量**

- `ELECTRON_MIRROR`：加速下载 Electron 运行时（`npm install` 与打包时使用）
- `ELECTRON_BUILDER_BINARIES_MIRROR`：加速下载 electron-builder 的 nsis / 7zip / winCodeSign 等工具（首次打包使用）

```powershell
$env:ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/"
```

**Electron 运行时可恢复**：若 `node_modules\electron\dist\electron.exe` 不存在（postinstall 被跳过或下载失败），执行：

```powershell
node node_modules/electron/install.js
```

> 说明：`scripts/release.mjs` 在调用打包子进程时会自动注入 `CSC_IDENTITY_AUTO_DISCOVERY=false`，但不会设置镜像变量；直接执行 `npm run dist` 时需自行设置 `CSC_IDENTITY_AUTO_DISCOVERY=false` 与镜像变量。

---

## 2. 本地开发方式

### 2.1 网页模式：`npm start`（等同 `npm run dev`）

执行 `node server/index.js`，入口直接运行 `server/index.js` 中的 `resolveListenOptions()` 与 `startServer()`：

- **数据目录**：项目根目录下的 `data/`（`server/settings.js` 默认 `DATA_DIR = <项目根>/data`），包含 `settings.json`、`history/`、`trash/`、`backups/`、`themes/` 等。
- **监听地址与端口**（`resolveListenOptions()`）：
  - 未开启 Web 远程访问（默认）：监听 `127.0.0.1`，端口取 `process.env.PORT || settings.port || 4322`，默认访问 `http://127.0.0.1:4322/`。
  - 已开启 Web 远程访问（`settings.web.enabled = true`）：监听 `web.host`（默认 `0.0.0.0`）与 `web.port`（默认 `4322`），远程请求需要登录；修改远程访问设置后需要重启服务生效。
- **启动输出**：终端会打印面板地址、监听地址（开启远程时还会列出局域网地址）、当前博客目录、数据目录。
- **优雅退出**：`Ctrl+C`（SIGINT / SIGTERM）时关闭 HTTP 服务后退出。

### 2.2 桌面开发模式：`npm run desktop`

执行 `electron .`，由 `electron/main.cjs` 启动：

- 单实例锁（`app.requestSingleInstanceLock()`），`app.setName("Firefly Astro Manager")`，设置 AppUserModelId `com.supermini233.fireflyastromanager`。
- **数据目录**：`path.join(app.getPath("userData"), "data")`，在 Windows 下即 `%APPDATA%\Firefly Astro Manager\data`；主进程先调用 `settingsModule.setDataDir(dataDir)` 再加载服务端模块与 `startServer({ port, host, dataDir })`。
- **端口**：未开启远程访问时由 `getFreePort()` 自动选择随机空闲端口（仅绑定 `127.0.0.1`）；开启远程访问时使用 `web.host` / `web.port`（默认 `0.0.0.0:4322`）。
- 窗口直接加载内嵌服务 URL；支持 `--hidden` 参数启动时常驻托盘不显示窗口。
- 桌面配置保存在 `%APPDATA%\Firefly Astro Manager\desktop-config.json`（关闭行为、开机自启、更新配置），窗口状态在 `window-state.json`。

### 2.3 本地打包：`npm run dist`

```powershell
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
$env:ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/"
$env:CSC_IDENTITY_AUTO_DISCOVERY="false"
npm run dist
```

- 实质命令：`electron-builder --win --publish never`（只本地构建，不发布；上传由发布脚本完成）。
- 产物输出到 `release/`（`electron-builder.yml` 的 `directories.output: release`、`buildResources: build`）。
- 仅构建免安装目录（调试用，非 npm 脚本）：`npx electron-builder --win --dir`，产物在 `release\win-unpacked\`。

### 2.4 开发数据目录与打包数据目录对比

| 运行方式 | 数据目录 | 说明 |
|---|---|---|
| 网页模式 `npm start` / `npm run dev` | `<项目根>\data\` | 开发时直接读写项目内目录（已 gitignore） |
| 桌面模式 `npm run desktop` | `%APPDATA%\Firefly Astro Manager\data\` | 主进程注入 `userData/data` |
| 安装版 / 便携版（打包后） | `%APPDATA%\Firefly Astro Manager\data\` | 不写安装目录，避免权限问题；`deleteAppDataOnUninstall: false` |

> 网页模式与桌面模式的数据互不互通（博客目录、历史版本、回收站、备份、主题各自独立）。

---

## 3. npm scripts 总表

| 脚本 | 实质命令 | 说明 |
|---|---|---|
| `npm start` | `node server/index.js` | 网页模式启动 Express 服务（默认 `http://127.0.0.1:4322/`） |
| `npm run dev` | `node server/index.js` | 与 `start` 完全相同 |
| `npm run desktop` | `electron .` | Electron 桌面开发模式 |
| `npm run dist` | `electron-builder --win --publish never` | 本地打包 NSIS 安装包 + 便携版到 `release/` |
| `npm run release -- <参数>` | `node scripts/release.mjs` | 升级版本 → 打包 → 校验产物 → 生成 `SHA256SUMS.txt` → 创建/复用 Release 并上传 |
| `npm run upload -- <参数>` | `node scripts/publish.mjs` | 上传助手：安全校验后提交推送源码 / 调用 release 发布 |
| `npm run ver -- <命令>` | `node scripts/version.mjs` | 查看 / 升级 / 指定 / 校验版本号 |

项目**没有** `lint`、`format`、`test` 等 npm 脚本，也没有额外的构建脚本（前端无构建步骤，图标生成脚本需直接用 `node scripts/make-icons.mjs` 执行）。

---

## 4. 脚本逐个详解

### 4.1 `scripts/version.mjs` —— 版本号统一管理

- **唯一来源**：`package.json` 的 `version` 字段。
- **同步目标**：写入版本时同步更新 `package-lock.json` 的顶层 `version` 与 `packages[""].version`（若文件存在）。
- **语义化版本校验**：正则 `/^\d+\.\d+\.\d+(-[\w.]+)?$/`，允许预发布后缀（如 `1.2.0-beta.1`），不接受 `v` 前缀。
- **导出函数**（供 `release.mjs`、`publish.mjs` 复用）：`ROOT`、`PKG_FILE`、`LOCK_FILE`、`readVersion()`、`readLockVersion()`、`bumpVersion(current, spec)`、`writeVersion(next)`。

| 命令 | 行为 |
|---|---|
| `npm run ver`（默认 `show`） | 先做一致性校验（`package-lock.json` 存在且版本不同则报错）；打印 `当前版本：vX.Y.Z` 与版本来源 |
| `npm run ver -- patch` | 补丁位 +1（`1.0.0 → 1.0.1`） |
| `npm run ver -- minor` | 次版本 +1、补丁归零（`1.0.0 → 1.1.0`） |
| `npm run ver -- major` | 主版本 +1、其余归零（`1.0.0 → 2.0.0`） |
| `npm run ver -- set 1.1.0` | 指定版本号（同样经过格式校验；与当前版本相同则提示未变化） |
| `npm run ver -- check` | 校验 `package.json` 与 `package-lock.json` 版本一致，不一致时报错并提示执行 `npm run ver -- set <版本>` |

- `patch/minor/major` 通过按 `.` 拆分并转数字计算，位数不足补 0；不支持在带预发布后缀的版本上直接递增（会按数字段解析）。
- 写入时以 2 空格缩进 + 末尾换行回写 JSON；返回实际修改的文件列表并打印 `版本已更新：v旧 → v新（已同步：…）`。
- 出错时输出 `[版本管理] <信息>` 并以退出码 1 结束。

### 4.2 `scripts/release.mjs` —— 发布新版本到 GitHub Release

用于完整自动化发布，流程按源码顺序如下：

1. **读取发布配置**：从 `electron-builder.yml` 提取 `owner` 与 `repo`（当前为 `huang233893/Firefly-Astro-Manager`），缺少则报错终止。
2. **计算目标版本**：
   - 版本规格 `spec` 取第一个位置参数（`positionals[0]`）或 `--version <值>`，交给 `bumpVersion(originalVersion, spec)`。
   - 标签固定为 `v<version>`。
3. **解析参数与更新说明**：
   - 标志：`--dry-run`、`--skip-build`、`--prerelease`。
   - `--notes-file <文件>`：相对项目根目录（`path.resolve(ROOT, file)`）读取并 `trim()`。
   - `--notes <文本>`。
   - 优先级：`--notes-file` 内容 → `--notes` → 默认 `Firefly Astro Manager v<version>`。
4. **Token 检查**：`dryRun` 之外必须有 `GH_TOKEN` 或 `GITHUB_TOKEN` 环境变量，否则报错（并提示可先加 `--dry-run`）。
5. **写入版本号**：调用 `writeVersion(version)` 同步 `package.json` 与 `package-lock.json`。
6. **构建**：未指定 `--skip-build` 时执行 `npm run dist`（`spawnSync` + `shell: true`，工作目录为项目根，子进程环境注入 `CSC_IDENTITY_AUTO_DISCOVERY=false`）；指定 `--skip-build` 时跳过，直接使用 `release/` 已有产物。
7. **校验产物并生成校验文件**：
   - 必须存在：`release/Firefly-Astro-Manager-<version>-setup.exe`、`release/Firefly-Astro-Manager-<version>-portable.exe`、`release/latest.yml`，缺失则报错。
   - 上传资产列表：上述三个文件 + 以 `Firefly-Astro-Manager-<version>-` 开头的 `.blockmap` 文件；`SHA256SUMS.txt` 不纳入（每次重新生成，见下）。
   - 生成 `release/SHA256SUMS.txt`：对资产中的 `.exe` / `.yml` 文件（即安装包、便携版、`latest.yml`，不含 `.blockmap`）逐行输出 `<sha256小写十六进制>  <文件名>`，末尾换行。
   - 打印每个产物及大小（MB）与更新说明。
8. **`--dry-run` 行为**：打印发布产物与更新说明后，打印 `--dry-run：不上传，恢复版本号`，调用 `writeVersion(originalVersion)` 还原两个文件并返回；不会请求 GitHub API。注意它会真实执行构建并重写 `release/SHA256SUMS.txt`。
9. **创建或复用 Release**：
   - `POST /repos/{owner}/{repo}/releases`，请求体：`tag_name: v<version>`、`name: v<version>`、`body: notes`、`draft: false`、`prerelease`。
   - 返回 **HTTP 422**（标签已存在）时：`GET /releases/tags/v<version>` 复用已有 Release，并 `PATCH` 更新 `name` / `body` / `prerelease`，打印「Release 已存在，改为覆盖上传资源」。
   - 其他失败状态直接抛错，输出 `创建 Release 失败（HTTP xxx）：<响应>`。
10. **覆盖并上传资产**：遍历资产，若 Release 中已有同名资产则 `DELETE /releases/assets/{id}` 后重新上传；上传地址为 `upload_url` 去掉 `{?name,label}` 模板后拼接 `?name=<编码文件名>`。`.yml` / `.txt` 使用 `text/plain; charset=utf-8`，其余使用 `application/octet-stream`，并带 `Authorization: Bearer <token>`、`User-Agent: Firefly-Astro-Manager-Release`、`Accept: application/vnd.github+json`。每个文件上传成功后打印大小。
11. **完成输出**：打印 `发布完成：<html_url>` 与 `更新源：owner/repo，标签 v<version>`。
12. **失败回滚版本号**：第 5 步之后的构建、产物校验、API 调用、上传任一环节抛错，都会在 `catch` 中调用 `writeVersion(originalVersion)` 同时恢复 `package.json` 与 `package-lock.json` 版本，再输出 `发布失败：<信息>` 并以退出码 1 结束。

> 提示：脚本按「第一个非 `--` 开头参数」识别版本 / 升级类型；`--notes` 的文本值同样会被视作位置参数，因此务必把版本参数放在最前面（如 `patch --notes "说明"`），否则可能把说明文本当作版本规格导致格式校验失败。另外，进程被强杀（如直接关终端）时 `catch` 不会执行，需要手动执行 `npm run ver -- set <旧版本>` 恢复。

### 4.3 `scripts/publish.mjs` —— 上传助手（推荐入口）

对 `release.mjs` 与 git 推送的安全封装，目标仓库**硬编码**为 `huang233893/Firefly-Astro-Manager`（`EXPECTED_OWNER` / `EXPECTED_REPO` / `EXPECTED_REMOTE`），绝不操作其他仓库。

**安全校验（`repo` / `release` / `all` 与交互菜单执行前都会先跑）**

| 校验 | 内容 | 失败处理 |
|---|---|---|
| 软件项目识别 | `package.json` 存在且可解析，`name === "firefly-astro-manager"`；关键文件 `electron-builder.yml`、`electron/updater.cjs`、`scripts/release.mjs` 必须存在 | 打印 `[已终止] …` 并退出码 1 |
| 防误判博客目录 | 若同时存在 `astro.config.mjs` 与 `src/content`，视为 Astro 博客项目目录 | 终止 |
| git 仓库 | `git rev-parse --is-inside-work-tree` 必须为 `true`，否则提示先 `git init -b main` | 终止 |
| origin 远端 | 无 `origin` 时自动添加 `https://github.com/huang233893/Firefly-Astro-Manager.git`；有则归一化（`git@github.com:` / `ssh://git@github.com/` 转 https、去 `.git`、转小写）后必须与软件仓库一致 | 不一致时终止并给出 `git remote set-url origin …` 命令 |
| 暂存文件检查（仅 `repo` 上传时，`git add -A` 之后） | 拒绝 `node_modules/`、`release/`、`data/`、`.trae/`、任意路径下的 `dev-app-update.yml`、`*.log`（忽略大小写） | 先 `git reset -q` 取消暂存，再列出违规文件并终止 |

**Token 处理**

- 只在进程内存与传给子进程的环境变量中使用，不写入任何文件、不打印。
- 来源优先级：环境变量 `GH_TOKEN` → 环境变量 `GITHUB_TOKEN` → 被忽略的 `.trae/gh-token.txt` → 交互式终端隐藏输入（回显 `*`，不保存；非 TTY 下无法输入）。
- 仅在需要真正上传（未带 `--dry-run`）时解析 Token；缺少时终止并说明三种提供方式。
- `release` / `all` 执行时把解析到的 Token 以 `GH_TOKEN` 传给 `scripts/release.mjs` 子进程（`spawnSync(process.execPath, [release.mjs, ...args])`）。

**子命令与参数**

| 用法 | 行为 |
|---|---|
| `npm run upload`（无子命令） | 交互式终端下进入菜单；非交互环境打印帮助。菜单项：`1` 上传源码仓库、`2` 发布 Release、`3` 先上传源码再发布 Release、`0` 退出。选项 2 / 3 会依次询问版本号或升级类型（留空默认 `patch`）、更新说明（可留空）、是否跳过构建（输入 `y` 跳过）；选项 1 / 3 会询问提交说明 |
| `npm run upload -- repo` | `git add -A` → 暂存检查 → `git commit -m <说明>` → `git push -u origin <当前分支>`（默认分支 `main`，非 `main` 时会提示但仍推送当前分支） |
| `npm run upload -- release <版本规格> [参数]` | 把 `release` 之后的参数（去掉 `--yes`、`--message`）原样传给 `scripts/release.mjs` |
| `npm run upload -- all <版本规格> [参数]` | 先执行源码上传，再执行 Release 发布 |
| `npm run upload -- help` / `--help` / `-h` | 打印横幅与用法 |

**全部可用 flag**

| Flag | 适用 | 说明 |
|---|---|---|
| `--message "提交说明"`（也支持 `--message=…`） | `repo`、`all` | 自定义 git 提交说明；默认 `chore: 更新 Firefly Astro Manager 源码` |
| `--yes` | `repo`、`release`、`all` | 跳过交互确认（非交互环境下必须提供；否则终止） |
| `--dry-run` | `repo`、`release`、`all` | `repo`：只打印改动文件，不执行 `git add / commit / push`；`release`：自动追加 `--dry-run` 传给 `release.mjs`（不取 Token、不确认、只构建并恢复版本） |
| `--notes "更新说明"` | `release`、`all` | 透传给 `release.mjs` |
| `--notes-file <文件>` | `release`、`all` | 透传给 `release.mjs` |
| `--version <版本>` | `release`、`all` | 透传给 `release.mjs` |
| `--prerelease` | `release`、`all` | 透传给 `release.mjs`，标记为预发布 |
| `--skip-build` | `release`、`all` | 透传给 `release.mjs`，跳过构建 |
| `--help` / `-h` | 任意 | 打印帮助 |

参数解析规则（`parseArgs`）：`--key=value` 形式对任意 flag 生效；需要取值的选项为 `--message`、`--notes`、`--notes-file`、`--version`；第一个非 `--` 参数作为子命令（`repo` / `release` / `all` / `help`）。

**确认与交互**

- `repo`：若暂存区有文件，非 `--yes` 时要求交互输入 `YES`（不区分大小写）才继续，取消时会 `git reset -q` 且不提交不推送；若暂存区为空则提示「没有需要提交的改动，将直接推送已有提交」，同样会请求确认并推送。
- `release` / `all` 的 Release 阶段：需要真正上传且未带 `--yes` 时要求交互输入 `YES`，取消则不执行发布。
- 交互式 Token 输入支持 Ctrl+C（退出码 130）、退格删字符，输入内容以 `*` 显示。
- 首次推送网络异常（`Connection was reset` / `unable to access` / `Failed to connect` / `timed out` / `Recv failure`）时自动改用 `-c http.version=HTTP/1.1` 重试一次。

### 4.4 `scripts/make-icons.mjs` —— 图标生成

- **运行方式**：直接执行 `node scripts/make-icons.mjs`（不是 npm 脚本）；纯 Node 实现，不依赖任何图形库或新增依赖。
- **绘制逻辑**：在 0..1 归一化坐标下程序化绘制（`shade(x, y)`），4× 超采样抗锯齿；设计元素为深蓝夜空渐变圆角背景、左上柔光、右下紫调、细描边、三颗四角星（Astro）、带渐变的字母 F（Firefly）、F 顶横杠右端的萤火虫光点与光晕、三点渐小的飞行光迹、右下角 5×7 像素字 `233`（作者 Supermini233 标识）。
- **编码**：自实现 PNG 编码（IHDR/IDAT/IEND + `zlib.deflateSync`，RGBA 8bit）与 ICO 编码（内嵌 PNG，支持多尺寸）。
- **输出文件**：

| 文件 | 说明 |
|---|---|
| `build/icon.ico` | 多尺寸 ICO：16 / 24 / 32 / 48 / 64 / 128 / 256，全部内嵌 PNG |
| `build/icon.png` | 256×256 |
| `public/icon.png` | 256×256 |
| `public/icon-180.png` | 180×180（iOS 主屏幕 / PWA） |
| `public/icon-192.png` | 192×192（PWA） |
| `public/icon-512.png` | 512×512（PWA） |
| `public/tray.png` | 32×32（系统托盘图标） |

- 运行时会先 `mkdirSync` 创建 `build/` 与 `public/`，逐尺寸打印 `rendered <尺寸>`，结束打印汇总行。
- 打包配置 `electron-builder.yml` 的 `win.icon` 指向 `build/icon.ico`，Electron 托盘使用 `public/tray.png`。

### 4.5 `scripts/selftest.mjs` —— 接口回归自测

- **前置条件**：先启动服务（如 `npm start`），并且当前服务已选择博客目录；脚本面向本机联调环境，写死了以下约定：
  - 目标博客目录 `BLOG = D:\Astroblogtest`（用于发现测试、文章读写测试与最终残留检查）；
  - 临时 git 仓库目录 `TMP_GIT = <项目根>\.trae\tmpgit`；
  - 仪表盘断言文章总数恰为 **84**；
  - 默认外观为 `theme: "dark"`、`mode: "manual"`（脚本结束前会恢复）；
  - 结束检查博客根目录无 `.git` 目录、无 `public/uploads`、无 `__selftest__` 残留。
- **服务地址配置**：支持环境变量 `BASE`，默认 `http://127.0.0.1:4322/api`；脚本用 `BASE.replace(/\/api\/?$/, "")` 推导 `ORIGIN` 用于访问 `/theme-assets/...` 与页面 HTML。除 `BASE` 外无其他配置项（博客目录不可通过环境变量修改）。
- **运行**：`node scripts/selftest.mjs`（不是 npm 脚本）。
- **结果**：逐项打印 `PASS` / `FAIL`，段标题 `== 段落 ==`；结束时打印 `===== 自测结果：X 通过 / Y 失败 =====`，有失败时列出失败项，并以退出码 1 结束（全部通过为 0）。静态 `check()` 调用 64 处，加上循环展开共 **69 项检查**。
- **测试分段与覆盖范围**（共 11 段）：

| 分段 | 覆盖内容 |
|---|---|
| 健康检查与仪表盘 | `GET /health`、`/dashboard`（文章总数 84）、`/validate`、`/media`、`/backups`、`/run/status`（非 running） |
| 自动发现博客目录 | `GET /discover` 返回 200、包含 `D:\Astroblogtest`、识别 Firefly 特征、文章数量 > 0 |
| 文章新建 / 保存 | `POST /posts`（201）、读取新建文章、`published` 带 `+08:00`、多行 `description` 换行保留；`PUT /posts` 模拟编辑器保存（`updated` 留空不写入该字段）、时间更新为 `19:40+08:00`、frontmatter 字段顺序 `title → published → description` |
| 历史版本整体恢复 | `GET /posts/history`、`GET /posts/history/one`、`POST /posts/history/restore` 后文件与历史原文完全一致、正文与日期字段正确 |
| 删除测试文章 | `DELETE /posts` 永久删除，并 `rm -rf` 测试目录 `src/content/posts/__selftest__` 后确认不存在 |
| 配置中心顶层数组导出 | `/configs` 列表包含 `friendsConfig.ts › friendsConfig`、`devicesConfig.ts › devicesConfig`、`booknavConfig.ts › booknavConfig`、`fontConfig.ts › fontsList`；`friendsConfig` 为可编辑数组且含条目；`siteConfig.ts` 对象导出仍正常 |
| 内容集合固定页 | `POST /collections/spec` 允许 `.mdx` 创建临时页，随后 `DELETE` 删除 |
| 图片上传大小限制 | 超过 15MB 的 base64 图片返回 HTTP 400（非 413），错误提示包含 `15MB` |
| Git 空仓库分支回退 | 在 `.trae/tmpgit` 初始化空仓库并切换 `blogRoot`，`/git/status` 返回 `initialized=true` 且分支 `main`；随后删除临时目录并切回 `D:\Astroblogtest`，确认最近博客列表已清理临时目录 |
| 多语言与自定义主题 | 三份语言包 `zh-CN` / `zh-TW` / `en-US` 存在且 key 数量与内容完全对齐；`/appearance` 默认值；官方主题 `dark` / `light`、主题样式 `/theme-assets/dark/theme.css` 可公开访问且含 `--accent`、首页注入首屏主题样式；拒绝不支持语言与不存在主题（400）；切换 `mode: "system"` 后首页注入双主题媒体查询；复制 `light` 为 `selftest-theme`（201）、样式可访问、官方主题不可删除（400）、删除自定义主题后资源 404；恢复原始外观；`X-AAM-Lang` 请求头使 404 错误文案本地化（en-US）且配置中心字段标签随请求语言变化 |
| 博客保持原样 | 文章总数仍为 84、无 `.git` 目录、无 `__selftest__` 残留、无 `public/uploads` |

> 注意：`selftest.mjs` 会真实写入并删除 `D:\Astroblogtest` 中的测试文章、临时固定页与 `.trae/tmpgit`，并临时切换 `blogRoot`、复制/删除自定义主题、修改后恢复外观设置。请只在指定的测试博客上运行，不要指向正式博客；若中途失败，部分清理步骤可能未执行，需手动检查 `__selftest__` 目录与 `blogRoot` 设置。

---

## 5. 发布新版本完整清单

### 5.1 准备工作

- [ ] 确认工作区改动已自测通过（`node scripts/selftest.mjs`，按需覆盖改动相关接口）。
- [ ] 查看与确认当前版本：`npm run ver`、`npm run ver -- check`。
- [ ] 准备 GitHub Token（细粒度 PAT 需 `Contents: Read and write`，或经典 Token 勾选 `repo`），设置 `$env:GH_TOKEN="…"`，或写入被忽略的 `.trae/gh-token.txt`。
- [ ] 确认 `git status` 中不含不应提交的 `data/`、`release/`、`.trae/`、日志等（已被 `.gitignore` 忽略，上传助手还会二次拦截）。

### 5.2 方式一：上传助手（推荐）

```powershell
# 交互式菜单（上传源码仓库 / 发布 Release / 两者）
npm run upload

# 只上传源码仓库
npm run upload -- repo
npm run upload -- repo --message "feat: 新增功能" --yes

# 只发布 Release（自动计算版本 → 构建 → 校验 → 上传）
npm run upload -- release patch --notes "修复若干问题"
npm run upload -- release minor --notes "新增功能…" --yes
npm run upload -- release 1.3.0 --notes-file notes.md
npm run upload -- release 1.3.0-beta.1 --prerelease --notes "测试版"
npm run upload -- release 1.3.0 --skip-build --notes "使用已有产物发布"

# 先上传源码仓库，再发布 Release
npm run upload -- all patch --notes "更新说明" --yes

# 预览（不提交、不推送、不构建上传）
npm run upload -- repo --dry-run
npm run upload -- release patch --dry-run
```

### 5.3 方式二：直接使用发布脚本

```powershell
$env:GH_TOKEN="ghp_xxx"

# 升级类型
npm run release -- patch --notes "更新说明"
npm run release -- minor --notes "新增功能…"
npm run release -- major --notes "重大版本"

# 指定版本号
npm run release -- 1.3.0 --notes "更新说明"

# 预发布版本（安装版/便携版可使用 -beta.N 等后缀；标签为 v1.3.0-beta.1）
npm run release -- 1.3.0-beta.1 --prerelease --notes-file notes.md

# 使用已有产物（不重新构建）
npm run release -- patch --skip-build --notes "更新说明"

# 只构建并打印发布计划，不上传、自动恢复版本号（无需 Token）
npm run release -- patch --dry-run
```

### 5.4 更新说明与强制更新标记

Release 正文即更新说明（`--notes-file` → `--notes` → 默认 `Firefly Astro Manager v<标签>`）。更新说明中包含以下任一标记时，桌面端会把该版本识别为强制更新，弹窗标记「重要更新」且不提供「跳过此版本」（详见 [桌面端与自动更新](./Desktop-and-Updates.md)）：

- `[重要]`
- `[强制更新]`
- `[mandatory]`

示例：

```powershell
npm run release -- minor --notes "[重要] 修复配置保存问题，建议所有用户更新"
```

### 5.5 发布后验证

- [ ] 打开终端输出的 `发布完成：https://github.com/huang233893/Firefly-Astro-Manager/releases/tag/v<版本>`。
- [ ] 确认 Release 包含：`Firefly-Astro-Manager-<版本>-setup.exe`、`Firefly-Astro-Manager-<版本>-portable.exe`、`latest.yml`、对应 `.blockmap`、`SHA256SUMS.txt`。
- [ ] 确认 `latest.yml` 中的 `version`、`path`、`sha512`、`releaseDate` 为新版本，且标签与 `package.json` 版本一致（`npm run ver -- check`）。
- [ ] 确认 `SHA256SUMS.txt` 含安装包、便携版与 `latest.yml` 三行校验值。
- [ ] 如标记了 `--prerelease`：确认 Release 显示为 Pre-release，正式通道不会收到该版本（beta 通道可见）。
- [ ] 在旧版桌面端「设置 → 软件更新」手动检查更新，确认可检测到新版本并正确展示更新说明。

---

## 6. 版本号管理规则

- **唯一来源**：`package.json` 的 `version` 字段。禁止手工只改某一处；推荐始终通过 `npm run ver -- <命令>` 或发布脚本修改。
- **自动同步**：`scripts/version.mjs` 的 `writeVersion()` 会同时更新 `package-lock.json` 的顶层 `version` 与 `packages[""].version`；`release.mjs` 与 `publish.mjs` 复用同一套函数。
- **自动读取版本的位置**（无需手改）：

| 位置 | 读取方式 |
|---|---|
| Electron 主进程 | `app.getVersion()`：关于菜单（`electron/main.cjs`）、更新状态与「已是最新版本」提示（`electron/updater.cjs`）、`desktop:app-info` IPC |
| 网页版接口 | `GET /api/app/version` 即时读取 `package.json`（设置页「软件更新」等处展示用） |
| 侧边栏/页脚版本 | 前端 `public/js/app.js` 请求 `/app/version` 后写入 `#footVersion`（`v<版本>`，读取失败保持占位） |
| 打包产物名 | `electron-builder.yml` 的 `${version}`：`Firefly-Astro-Manager-<版本>-setup.exe`、`Firefly-Astro-Manager-<版本>-portable.exe` |
| 更新清单 | `release/latest.yml`（由 electron-builder 按版本生成） |
| 发布脚本 | `scripts/release.mjs` 读取当前版本并用 `bumpVersion()` 计算目标版本、校验产物文件名 |

- **一致性校验**：`npm run ver -- check` 与 `show` 会检查 `package.json` 与 `package-lock.json` 是否一致，不一致直接报错并提示 `npm run ver -- set <版本>` 同步。
- **发布失败回滚**：`release.mjs` 在写入新版本后若构建 / 校验 / 上传失败，会同时恢复 `package.json` 与 `package-lock.json` 的原版本号。

---

## 7. 代码结构与开发约定

以下为项目实际遵循的结构与风格约定（基于仓库现状总结）：

### 7.1 目录与模块格式

- **前端无构建**：`public/` 下为原生 HTML / CSS / ES Module（`public/js/*.js` + `public/js/pages/*.js`），无打包器、无转译步骤，改完刷新即可。
- **服务端 ESM**：`package.json` 声明 `"type": "module"`；`server/` 全部为 ESM（`import` / `export`），入口 `server/index.js` 导出 `startServer({ port, host, dataDir })` 并支持直接运行。
- **Electron 主进程用 CJS**：`electron/main.cjs`、`electron/preload.cjs`、`electron/updater.cjs`、`electron/i18n.cjs` 均为 `.cjs`；主进程通过 `import()` 动态加载 ESM 服务端模块。
- **脚本用 ESM**：`scripts/*.mjs` 直接复用 `node:` 内置模块与全局 `fetch`，不引入第三方依赖。

### 7.2 打包相关约定（`electron-builder.yml`）

- `appId: com.supermini233.fireflyastromanager`，`productName: Firefly Astro Manager`，`directories.output: release`，`directories.buildResources: build`。
- `asar: false`：不打包成 asar，保证服务端 ESM 模块、静态资源与子进程调用在解包目录下稳定运行。
- `files` 白名单：`electron/**/*`、`server/**/*`、`public/**/*`、`themes/**/*`、`package.json`；排除 `data/**`、`scripts/**`、`release/**`、`.trae/**`、`*.log`。
- Windows 目标：`nsis`（x64）与 `portable`（x64）；NSIS `oneClick: false`、`perMachine: false`、`allowToChangeInstallationDirectory: true`、创建桌面与开始菜单快捷方式、`deleteAppDataOnUninstall: false`。
- `publish`：`provider: github`、`owner: huang233893`、`repo: Firefly-Astro-Manager`、`releaseType: release`；`npm run dist` 固定 `--publish never`，上传由脚本完成。

### 7.3 多语言（i18n）约定

- 三份语言包 `public/locales/zh-CN.json`、`zh-TW.json`、`en-US.json` 为扁平 key，**三份 key 必须完全对齐**（`selftest.mjs` 会校验数量与排序后的 key 列表一致），缺失时回退简体中文。
- 新增文案需要同时改三份语言包；新增语言还需在 `public/js/i18n.js` 的 `SUPPORTED_LOCALES` / `LANGUAGE_OPTIONS`、`server/lib/i18n.js` 的 `SUPPORTED_LOCALES`、`server/settings.js` 的 `SUPPORTED_LANGUAGES` 中登记，桌面端托盘/菜单/对话框文案由 `electron/i18n.cjs` 提供。
- 服务端按请求头 `X-AAM-Lang` 通过 `AsyncLocalStorage` 本地化错误信息与配置中心字段标签（见 `server/lib/i18n.js`）。

### 7.4 主题约定

- 官方主题在 `themes/dark`、`themes/light`，用户自定义主题在数据目录 `themes/<id>/`，每个主题包含 `theme.json` 与 `theme.css`（id 需匹配 `^[a-z0-9][a-z0-9-]{1,39}$` 且与目录名一致）。
- `public/css/app.css` 只保留布局结构与 `var(--token)` 引用，视觉值集中在主题 CSS 中；新增组件样式时优先使用既有令牌，半透明派生色使用 `color-mix(in srgb, var(--token) N%, transparent)`。
- 主题资源通过 `/theme-assets/:id/*` 公开提供，仅允许主题目录内文件，防止目录穿越。

### 7.5 路径安全与数据安全约定

- 服务端对博客内文件的读写通过 `server/lib/fsx.js` 做路径归一化与边界校验，接口传入的相对路径需限制在目标博客根目录（或对应内容子目录）内；主题资源同样做目录边界校验与主题 id 正则校验。
- 用户数据只写数据目录（网页模式 `data/`，桌面 `%APPDATA%\Firefly Astro Manager\data`），不写安装目录；`data/`、`release/`、`.trae/`、`node_modules/`、日志均在 `.gitignore` 中，且被上传助手列为禁止暂存。
- 敏感信息（GitHub Token、远程访问密码）不明文写入仓库文件；Token 在 `publish.mjs` 中仅内存使用、不打印不保存，远程密码以 `scrypt` 加盐哈希存储。

### 7.6 依赖与脚本约定

- **不随意新增依赖**：现有运行时依赖为 `electron-updater`、`express`、`gray-matter`、`js-yaml`、`marked`、`pinyin-pro`、`qrcode`、`typescript`；开发依赖仅 `electron`、`electron-builder`。图标生成、发布、自测脚本全部只用 Node 内置模块与 `fetch` 实现，可参照此风格。
- **回归自测**：修改接口或核心逻辑后运行 `node scripts/selftest.mjs`，并按其风格补充对应 `check()` 断言。
- **发布相关脚本的行为变更需同时更新帮助文案与 README/本 Wiki**。

### 7.7 关于 lint / 格式化 / CI

项目**没有**配置 ESLint、Prettier、EditorConfig 等 lint / 格式化工具，也**没有** `.github/workflows` 或其他 CI 配置。代码风格依靠现有代码一致性与上述约定人工保持；唯一自动化检查是 `scripts/selftest.mjs` 与 `scripts/version.mjs` 的版本一致性校验。

---

## 8. 发布排障与注意事项

| 问题 | 原因与处理 |
|---|---|
| 报错「缺少 GH_TOKEN / GITHUB_TOKEN 环境变量」 | `release.mjs` 在非 `--dry-run` 时必须提供 Token。设置 `$env:GH_TOKEN="…"`（或 `GITHUB_TOKEN`），或改走 `npm run upload -- release …`（支持 `.trae/gh-token.txt` 与交互输入） |
| 上传返回 HTTP 401 / 403 / 404 | Token 无效、权限不足或仓库错误。细粒度 Token 需在仓库权限中开启 **Contents: Read and write**（经典 Token 需 `repo` 权限）；`electron-builder.yml` 中的 `publish.owner/repo` 也决定了 API 请求目标 |
| 触发 GitHub API 限流（403 rate limit） | 未认证请求限额很低；务必使用 Token（认证后限额更高）。重复调试可先用 `--dry-run`（不调用 GitHub API），或 `--skip-build` 避免重复构建 |
| 打包慢 / 下载 Electron 或 NSIS 工具超时 | 设置 `ELECTRON_MIRROR` 与 `ELECTRON_BUILDER_BINARIES_MIRROR` 后重试（`release.mjs` 会继承当前环境变量）；若 `electron.exe` 缺失，执行 `node node_modules/electron/install.js` |
| 打包提示未签名 | 未配置代码签名证书属正常现象。`release.mjs` 自动注入 `CSC_IDENTITY_AUTO_DISCOVERY=false` 跳过证书发现；手动 `npm run dist` 时自行设置该变量 |
| 报错「缺少构建产物：release/…」 | `--skip-build` 时 `release/` 中缺少与目标版本匹配的 `setup.exe` / `portable.exe` / `latest.yml`。先去掉 `--skip-build` 重新构建，或确认版本号一致 |
| 重复发布同一版本 | 创建 Release 返回 422 时会复用已有标签的 Release，更新标题、正文与 `prerelease` 标记，并逐个删除同名资源后重新上传（所以旧资源会被覆盖；不同版本应使用新标签） |
| 发布失败后版本号是否变化 | 构建、校验、上传失败时脚本会自动把 `package.json` 与 `package-lock.json` 恢复到原版本；但 `release/` 中已构建出的新版本产物与 `SHA256SUMS.txt` 不会自动清理，重新发布前建议确认或用 `--skip-build` 前重新构建。若进程被强杀，请手动 `npm run ver -- set <旧版本>` |
| `--notes` 文本被当成版本号导致格式错误 | 第一个非 `--` 参数会被当作版本或升级类型；把 `patch` / 版本号放在最前，例如 `npm run release -- patch --notes "更新说明"` |
| 上传助手报「当前目录不是 git 仓库」/ origin 不一致 | 先 `git init -b main` 并配置 `origin` 为 `https://github.com/huang233893/Firefly-Astro-Manager.git`；脚本不会自动改写已有远端，按提示执行 `git remote set-url origin …` |
| 上传助手检测到禁止文件并取消暂存 | 暂存区出现 `node_modules/`、`release/`、`data/`、`.trae/`、`dev-app-update.yml`、`*.log`。检查 `.gitignore` 与是否误执行了 `git add -f`，清理后重试 |
| 非交互环境（CI/管道）无法确认或输入 Token | `repo` / `release` / `all` 需加 `--yes`；Token 改为通过 `GH_TOKEN` 或 `.trae/gh-token.txt` 提供 |
| `npm start` 端口被占用 | 默认端口取 `PORT` 环境变量或 `settings.json` 的 `port`（默认 4322），可改配置或 `$env:PORT=4323` 后启动；桌面模式未开启远程访问时会自动选择空闲端口 |
| 发布后更新检查无反应 | 确认 `latest.yml` 已上传、版本号已递增（`electron-updater` 只提示更高版本）、目标仓库为 `huang233893/Firefly-Astro-Manager`；如为预发布版本，请在客户端更新通道选择 beta |
| 泄露 Token 风险 | 不要把 Token 写入仓库文件或提交 `.trae/`；`publish.mjs` 仅在内存与子进程环境变量中使用，不打印不落盘。若怀疑泄露请立即在 GitHub 撤销并重新生成 |

更多桌面端更新机制与常见问题参见 [桌面端与自动更新](./Desktop-and-Updates.md) 与 [排障与 FAQ](./Troubleshooting.md)。

---

## 相关页面

- [桌面端与自动更新](./Desktop-and-Updates.md)
- [架构总览](./Architecture.md)
- [排障与 FAQ](./Troubleshooting.md)
- [返回首页](./Home.md)
