# 架构总览

[← 返回 Wiki 首页](./Home.md)

本文从运行时形态、进程模型、启动时序、请求管道、核心数据流与安全边界六个角度说明 Firefly Astro Manager 的整体架构。各模块的字段级细节请查阅 [API 参考](./API-Reference.md)、[数据与存储](./Data-and-Storage.md)、[桌面端与自动更新](./Desktop-and-Updates.md)。

---

## 1. 设计目标与总体思路

| 目标 | 实现方式 |
|---|---|
| 本地优先 | 无数据库、无云服务；设置、历史、回收站、备份、主题均落盘到本地数据目录 |
| 一个核心，两种形态 | Electron 主进程与网页模式复用同一个 Express 应用（`server/index.js`）与同一套前端资源 |
| 无构建 | 前端使用原生 HTML + CSS + ES Modules，浏览器直接运行；服务端使用 Node ESM，桌面主进程使用 CJS |
| 写入安全 | 所有写操作集中在 `server/lib`；frontmatter 序列化回读自检、TS AST 语法校验、路径前缀校验、自动备份与历史版本 |
| 主题与功能解耦 | `public/css/app.css` 只负责布局与令牌引用；视觉值全部来自 `themes/<id>/theme.css` |
| 三端多语言 | 前端运行时、服务端 `AsyncLocalStorage`、Electron 主进程共享 `public/locales/*.json` |
| 远程可用但默认收敛 | 默认只监听 `127.0.0.1`；显式开启后监听 `0.0.0.0`，并叠加密码、只读、限流、空闲超时 |

---

## 2. 运行时形态

| 维度 | 桌面形态（Electron） | 网页形态（`npm start`） |
|---|---|---|
| 启动入口 | `electron/main.cjs`（`package.json` 的 `main`） | `server/index.js` 的直接运行分支 |
| 服务进程 | **与 Electron 主进程同一进程**：主进程通过 `import()` 动态加载 ESM 服务端模块并调用 `startServer()` | 独立 Node.js 进程 |
| 监听地址 | 未开启远程访问：`127.0.0.1` + 系统分配的空闲随机端口；开启远程访问：`web.host:web.port`（默认 `0.0.0.0:4322`） | `resolveListenOptions()`：开启远程访问时 `web.host:web.port`；否则 `127.0.0.1` + `process.env.PORT \|\| settings.port \|\| 4322` |
| 数据目录 | `app.getPath("userData")/data` → `%APPDATA%\Firefly Astro Manager\data`，通过 `setDataDir()` 在加载服务端模块前注入 | 项目根目录 `data/`（可由 `startServer({ dataDir })` 覆盖） |
| 界面容器 | Chromium `BrowserWindow` 加载 `http://127.0.0.1:<port>/` | 系统浏览器 / 手机浏览器 |
| 桌面能力 | 托盘、关闭询问、开机自启、原生选目录、系统凭据、自动更新、窗口底色同步 | 通过 HTTP 提供；无原生能力（更新入口仅展示） |
| 远程访问 | 由 `settings.json` 的 `web` 段决定是否监听局域网 | 同左 |

> 桌面端把 Express 放在 Electron 主进程内运行，避免额外拉起 Node 子进程与端口管理；阻塞操作（git、文件扫描、Astro 构建）通过子进程或异步 IO 执行，不会长时间阻塞窗口。

---

## 3. 进程与组件模型

```mermaid
flowchart LR
  subgraph ElectronProcess["Electron 主进程"]
    Main["main.cjs<br/>应用生命周期 / 托盘 / 窗口 / IPC"]
    Preload["preload.cjs<br/>contextBridge"]
    Updater["updater.cjs<br/>electron-updater / 便携版更新"]
    EI18n["i18n.cjs"]
    Express["Express App<br/>server/index.js + routes + lib"]
    Main --> Updater
    Main --> EI18n
    Main --> Express
  end

  Renderer["BrowserWindow 渲染进程<br/>public/ 前端 SPA"]
  Browser["外部浏览器 / 手机"]
  FS["应用数据目录 + 博客目录"]
  Child["子进程：git / astro / taskkill / explorer"]

  Renderer -->|"window.desktop IPC"| Preload --> Main
  Renderer -->|"HTTP / SSE"| Express
  Browser -->|"HTTP / SSE"| Express
  Express --> FS
  Express --> Child
  Updater -->|GitHub API / Release| GitHub["GitHub"]
```

### 3.1 组件职责

| 组件 | 位置 | 职责 |
|---|---|---|
| Electron 主进程 | `electron/main.cjs` | 单实例锁、数据目录注入、启动内嵌服务、窗口/菜单/托盘、关闭行为、开机自启、IPC 路由、外链处理 |
| 预加载脚本 | `electron/preload.cjs` | 通过 `contextBridge` 暴露受限的 `window.desktop` API |
| 更新器 | `electron/updater.cjs` | 检查 / 下载 / 安装更新、便携版 Release 下载与校验、状态广播 |
| 主进程 i18n | `electron/i18n.cjs` | 加载语言包，为托盘、菜单、对话框、更新提示提供 `t()` |
| Express 入口 | `server/index.js` | 创建应用、中间件管道、主题资源、首屏 HTML 注入、`startServer()` |
| REST / SSE 路由 | `server/routes/api.js` | 参数校验、权限之外的轻量适配、调用 `server/lib` |
| 业务库 | `server/lib/*.js` | 文章、集合、配置 AST、Git、进程、备份、体检、媒体、主题、认证、i18n、frontmatter、文件工具 |
| 设置 | `server/settings.js` | 数据目录注入、默认设置、读写校验、公开字段裁剪、博客发现 |
| 前端外壳 | `public/js/app.js` | 主题/语言初始化、认证检查、hash 路由、页面挂载、顶栏与侧栏渲染 |
| 页面模块 | `public/js/pages/*.js` | 12 个页面，统一 `mount(root, ctx)` 契约 |
| 主题资源 | `themes/`、`data/themes/` | 官方与自定义主题清单、CSS 与可选静态资源 |

---

## 4. 启动时序

### 4.1 桌面端启动

1. 获取单实例锁；若已有实例则聚焦已有窗口并退出。
2. 准备数据目录：`userData/data`，调用 `settingsModule.setDataDir(dataDir)`，并刷新主进程语言。
3. 动态 `import()` `server/index.js`、`server/lib/procs.js` 等 ESM 模块。
4. 读取设置决定监听方式：
   - 未开启远程访问：通过临时 TCP 监听 `0.0.0.0:0` 获取空闲端口，绑定 `127.0.0.1`。
   - 开启远程访问：直接使用 `web.host:web.port`。
5. `startServer({ port, host, dataDir })` 启动 Express；失败时弹出错误对话框并退出。
6. 同步开机自启注册表状态，创建托盘，创建窗口（`show:false`，加载服务 URL；若带 `--hidden` 且托盘可用则保持隐藏）。
7. 初始化更新器：读取 `desktop-config.json` 的 `update` 段，启动 15 秒后的首次静默检查与后续定时检查。
8. 注册 IPC：窗口控制、目录选择、外部链接、语言/主题同步、更新操作等。
9. 退出时（`before-quit`）关闭本地服务、停止运行任务并清理子进程。

### 4.2 网页端启动

1. `node server/index.js` 直接运行：`resolveListenOptions()` 决定 `host/port`。
2. `startServer()` 注入数据目录、确保目录存在、创建 Express 应用并监听。
3. 浏览器访问页面；服务端返回注入首屏主题 `<link>` 与 `theme-color` 的 `index.html`。

### 4.3 前端启动（`public/js/app.js` 的 `boot()`）

1. 读取 `localStorage` 中的语言缓存，以内联脚本先翻译静态外壳（防 FOUC）。
2. `initTheme()`：请求 `/api/appearance` 与 `/api/themes`，应用主题样式表；失败则保留服务端注入的默认主题。
3. `initI18n()`：根据 `appearance.language` 解析当前语言，同步读取缓存并异步刷新语言包。
4. 若在桌面端，调用 `window.desktop.setLocale()` 同步托盘/菜单语言。
5. `applyStaticI18n()` 翻译 `data-i18n*` 静态节点，设置页面标题。
6. `renderNav()` 渲染 12 个导航项；绑定顶栏刷新、最近博客切换、移动端抽屉、登录失效事件；注册 Service Worker（仅 http/https）。
7. 桌面端且存在 `window.desktop.update` 时加载 `update-ui.js`，订阅更新状态。
8. 调用 `/api/auth/status`：未登录则显示登录页并结束；远程会话且配置了 `idleMinutes` 时启动空闲守卫（定时 `POST /api/auth/ping`）。
9. 调用 `/api/app/version` 填充侧边栏底部版本号（`#footVersion`）。
10. 读取 `/api/settings`；未选择博客则进入引导页 `onboarding.js`，否则补齐默认 hash 并 `mountPage()`。

### 4.4 页面挂载时序

`mountPage()` 每次递增 `mountSeq`，清空 `#view` 与上一页 `onCleanup` 回调，拉取 `/api/dashboard`（4 秒缓存）并 `paintShell()`，随后动态 `import(route.module)` 并调用 `mount(root, ctx)`。请求返回时若序号不匹配则放弃写入，避免并发路由切换导致内容重复或串页。

---

## 5. 服务端请求管道

`createApp()` 中的执行顺序（均为 `/api` 请求或全部请求）：

```text
express.json({ limit: "40mb" })
  → Cache-Control: no-store
  → localeMiddleware                         # 解析请求语言，写入 AsyncLocalStorage / Content-Language
  → GET /theme-assets/:id/*                  # 公开提供主题 CSS 与 assets/（路径白名单 + 前缀校验）
  → /api 认证与访问控制                       # 公开路径 → 回环免登录 → 会话校验 → 空闲超时 → 只读限制
  → /api NO_BLOG 检查                        # 未选择博客时仅放行白名单接口
  → /api 业务路由（routes/api.js）
  → express.static(public, { index: false }) # 前端静态资源
  → SPA 兜底：/api/* 返回 404 JSON；其他路径返回注入主题的 index.html
  → 统一错误处理                             # { error, detail, hint }，5xx 打印日志
```

### 5.1 鉴权与访问控制矩阵

| 规则 | 说明 |
|---|---|
| `AUTH_OPEN_PATHS` | `/api/health`、`/api/auth/status`、`/api/auth/login` 无需登录 |
| `PUBLIC_GET_PATHS` | 仅 `GET /api/appearance`、`GET /api/themes` 在登录前可读（供登录页加载主题与语言） |
| 本机回环免登录 | 请求来源为 loopback 时默认视为已认证；`web.requireAuthLocal = true` 时本机也需要密码 |
| 远程会话 | 登录后写入 HMAC 签名 Cookie `aam_session`（`HttpOnly`、`SameSite=Strict`，默认 7 天）；`sessionVersion` 变更可使旧会话全部失效 |
| 登录限流 | 同一 IP 5 分钟内失败 5 次后暂时锁定，返回 `429 RATE_LIMITED` 与 `retryAfterSec` |
| 空闲超时 | 服务端比较会话最近活动时间与 `web.idleMinutes`（0 关闭）；超时返回 `401 SESSION_IDLE` 并清 Cookie，前端弹登录页 |
| 只读模式 | `web.readOnly = true` 时，**非回环**请求的写方法统一返回 `403 READ_ONLY`；唯一例外是 `PUT /api/appearance`（只影响当前设备显示） |
| 未选博客 | 除 `NO_BLOG_OPEN_PATHS` 白名单外统一返回 `400 NO_BLOG`，前端自动进入引导页 |
| 主题资源 | `/theme-assets/:id/*` 仅允许 `theme.css` 与 `assets/` 下的文件，且解析路径必须位于主题目录内 |

### 5.2 统一错误格式

```json
{
  "error": "可直接展示给用户的本地化错误信息",
  "detail": { "optional": "附加结构化信息" },
  "hint": "可选修复建议"
}
```

- HTTP 状态码由 `HttpError(status, message, detail, hint)` 或错误对象的 `status` 决定；未捕获异常默认 500。
- 常见业务 `code`：`UNAUTHORIZED`、`SESSION_IDLE`、`READ_ONLY`、`NO_BLOG`、`RATE_LIMITED`、`NO_PASSWORD`、`BAD_PASSWORD`；随错误响应体返回，供前端分支处理。
- 前端 `api.js` 把 `error` 包装成 `Error` 并附带 `status`、`payload`；遇到 `SESSION_IDLE` 或非 `/auth/` 请求的 `UNAUTHORIZED` 时派发 `aam-unauthorized` 事件切换到登录页。
- 服务端错误分为客户端错误与内部错误，均调用 `t()` 按当前请求语言本地化（`X-AAM-Lang` → 设置语言 → `Accept-Language` → `zh-CN`）。

---

## 6. 核心数据流

### 6.1 保存文章

```text
posts 页面 ──PUT /api/posts──▶ api.js
  → posts.updatePost()
      → 读取旧文件（用于历史版本）
      → frontmatter.stringifyPost() 按 Firefly 字段顺序生成 YAML
      → gray-matter 回读做序列化自检（日期、多行字符串按语义比较）
      → 写入 history/<文件路径快照>/<时间>.md（受 historyLimit 限制）
      → 若开启 autoBackupOnEdit 则触发内容备份
      → 原子/安全写入 src/content/posts/**
```

所有文章写操作集中在校验后的博客路径内，拒绝路径越界；删除默认移入 `data/trash/` 并记录清单，重命名时同步重算 `slug`（中文转拼音）。

### 6.2 配置中心 AST 编辑

```text
configs / friends 页面
  → GET /api/configs/one 读取 ts.SourceFile AST 树（保留位置与注释）
  → POST /api/configs/value | /api/configs/array/{insert,remove,move}
  → configs.js 定位目标字面量/数组元素节点并替换文本
  → ts.transpileModule() 语法校验
  → 备份原文件到 data/history/config/
  → 写回 src/config/*.ts
  → 返回更新后的 AST 树
```

原始模式（`GET/PUT /api/configs/raw`）绕过结构化节点，但仍保留写入前校验 / 备份策略。

### 6.3 本地运行与 SSE

```text
run 页面 ──POST /api/run/start {kind:"dev"|"build"|"preview"}──▶ procs.startTask()
  → 子进程调用博客自带的 node_modules/astro/bin/astro.mjs
  → stdout/stderr → 内存缓冲 + 追加 data/task.log
  → 状态变化与日志行通过 subscribe() 广播
  → GET /api/run/stream（SSE）先推送 snapshot，再推送 log/status 事件，25s 心跳
  → POST /api/run/stop → Windows 下 taskkill /T /F 结束进程树
```

### 6.4 备份与恢复

- 创建：把 `src/content/{posts,dynamic,changelog,spec}`、`src/config`、`astro.config.mjs`、`package.json`、`_frontmatter.json` 等复制到 `data/backups/<时间戳>/` 并写入 `manifest.json`。
- 恢复：先自动备份当前状态，再按清单覆盖回博客目录；删除仅移除数据目录中的备份副本。

### 6.5 主题加载、切换与热重载

```text
首屏请求 GET /（由服务端 sendIndexHtml）
  → 读取 settings.appearance 与 listThemes()
  → 固定模式注入单个 <link data-aam-theme>；跟随系统注入 dark/light 两条媒体查询 link
  → 同步替换 <meta name="theme-color"> 与 <html lang>
  → 浏览器无闪烁首屏

切换主题（appearance 页面）
  → PUT /api/appearance → 保存 settings.json
  → 前端 applyAppearance() 移除旧 link 并插入新 link
  → 更新 theme-color；Electron 下调用 setWindowBackground 同步窗口底色
  → 同时写入 localStorage("aam.appearance") 供下次首屏内联脚本使用
```

详细结构与令牌见 [主题与多语言](./Themes-and-i18n.md)。

### 6.6 自动更新

`electron/updater.cjs` 封装 `electron-updater` 检查版本；安装版下载后静默安装并重启；便携版根据 `PORTABLE_EXECUTABLE_FILE/DIR` 识别，改用 GitHub API 定位 Release 中的 `-portable.exe`，下载到临时目录并用 `SHA256SUMS.txt` 校验，完成后提示用户手动替换。状态通过 `update:state` 推送给渲染进程的 `update-ui.js`。详见 [桌面端与自动更新](./Desktop-and-Updates.md)。

### 6.7 多语言

- 前端：`t(key, params)` 查当前语言包 → 回退 `zh-CN` → 回退 key；支持 `{name}` 插值与 `key.one/key.other` 复数；静态节点用 `data-i18n*`。
- 服务端：`localeMiddleware` 将请求语言写入 `AsyncLocalStorage`，所有模块 `t()` 自动按请求语言返回错误 / 字段标签。
- Electron：`electron/i18n.cjs` 读取同一份语言包，语言设置变化时由渲染进程通过 IPC 通知主进程刷新托盘与菜单。

---

## 7. 数据与目录边界

| 位置 | 内容 | 是否随仓库分发 |
|---|---|---|
| `data/`（开发 / 网页） | 设置、历史、回收站、备份、自定义主题、`task.log`、会话密钥等 | 否（gitignore） |
| `%APPDATA%\Firefly Astro Manager\`（桌面） | `data/`、`desktop-config.json`、`window-state.json` | — |
| 博客目录 | `src/content/*`、`src/config/*.ts`、`public`、`src/assets`、`.git` | 用户自己的博客仓库 |
| `themes/` | 官方 `dark`、`light` 主题 | 是 |
| `public/locales/` | 三份语言包 | 是 |
| `public/js/`、`public/css/` | 前端源码（直接运行） | 是 |

数据目录细节与文件格式见 [数据与存储](./Data-and-Storage.md)。

---

## 8. 安全模型

| 风险面 | 措施 |
|---|---|
| 远程未授权访问 | 默认仅监听回环；开启远程必须设置密码；HMAC 签名 Cookie + `HttpOnly` + `SameSite=Strict`；`sessionVersion` 可一键失效全部会话 |
| 暴力破解 | 按 IP 限流（5 次 / 5 分钟），密码使用 `scrypt` 加盐哈希存储 |
| 会话长期驻留 | 可配置滑动过期与 `idleMinutes` 空闲退出；前端定时 ping 续期 |
| 移动端误改内容 | 只读模式拦截远程非 GET 写请求（外观偏好除外） |
| 路径越界 / 目录穿越 | 文件、媒体、打开文件夹、主题资源等接口做 `path.resolve` 前缀校验与资源白名单 |
| 凭据泄露 | 公开设置裁剪 `passwordHash` / `passwordSalt`；Git Token 存系统凭据管理器；配置中心敏感字段在界面遮蔽 |
| 写入破坏内容 | frontmatter 序列化回读自检；TS 语法校验；历史版本；自动备份；恢复前再备份 |
| 主题代码影响稳定 | 主题仅能提供 CSS 与 `assets/` 静态资源，不执行脚本；损坏主题被忽略并回退 |
| 桌面端外链 | 仅 `http(s)` 外链通过 `shell.openExternal` 打开，禁止窗口内导航到未知来源 |

---

## 9. 扩展点

| 需求 | 主要改动位置 | 详细指引 |
|---|---|---|
| 新增页面 | `public/js/pages/<page>.js`、`public/js/app.js` 的 `ROUTES`、语言包 `nav.*` 与页面文案 | [前端与页面](./Frontend-and-Pages.md) |
| 新增接口 | `server/routes/api.js` + `server/lib/*.js` | [API 参考](./API-Reference.md) |
| 新增配置字段 | `server/settings.js` 的 `DEFAULT_SETTINGS` 与校验逻辑 | [数据与存储](./Data-and-Storage.md) |
| 新增自定义主题 | 在 `data/themes/<id>/` 放置 `theme.json` + `theme.css`（或外观页复制 / 导入） | [主题与多语言](./Themes-and-i18n.md) |
| 新增界面语言 | 新增 `public/locales/<code>.json`，在前后端与 Electron 的语言列表中登记 | [主题与多语言](./Themes-and-i18n.md) |
| 新增发布渠道 / 版本 | `package.json` → `npm run ver` → `npm run release` / `npm run upload` | [开发与发布](./Development-and-Release.md) |

---

## 10. 设计取舍与已知边界

- **不做前端构建**：换来零构建、易调试；代价是没有 TypeScript 类型检查与打包优化，代码需自行保持模块边界与三语同步。
- **ESM / CJS 并存**：服务端为 ESM，Electron 主进程为 CJS，两者通过动态 `import()` 衔接；修改主进程与服务端交互时需注意路径与模块格式。
- **同进程内嵌服务**：桌面端 Express 与主进程共享事件循环，重任务须使用异步 IO 或子进程；服务异常可能影响主进程，因此启动阶段有错误拦截与退出处理。
- **文件存储而非数据库**：便于用户直接查看与备份，但不支持并发写入事务；单实例锁与前端串行操作降低了冲突概率。
- **依赖外部工具**：Git 功能要求本机 `git`；Astro 运行要求博客已安装依赖（调用其 `node_modules/astro/bin/astro.mjs`）。
- **只支持 Windows 桌面打包**：`electron-builder.yml` 仅配置 win x64；源码在 macOS/Linux 上启动服务/网页模式不受此限制。
- **外部程序输出不翻译**：Astro、Git、命令行输出与用户博客内容保持原文。

---

[← 返回 Wiki 首页](./Home.md) · 相关页面：[前端与页面](./Frontend-and-Pages.md) · [API 参考](./API-Reference.md) · [数据与存储](./Data-and-Storage.md) · [桌面端与自动更新](./Desktop-and-Updates.md)
