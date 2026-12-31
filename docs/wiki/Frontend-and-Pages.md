# 前端与页面

[← 返回 Wiki 首页](./Home.md)

Firefly Astro Manager 的前端是**零构建**的原生 Web 应用：全部源码位于 `public/`，由 Express 静态托管，Electron 桌面版直接加载同一套页面（局域网 Web 模式则通过浏览器访问）。本页说明前端外壳、启动与路由机制、核心 JS 模块、12 个页面、样式与响应式、PWA 与可访问性细节。所有内容均以代码为准。

---

## 1. 技术形态

| 方面 | 实现 |
| --- | --- |
| 语言/结构 | 原生 HTML（`public/index.html`）、单文件样式 `public/css/app.css`、纯 ES Module（`public/js/**/*.js`），无 TypeScript、无打包器、无框架 |
| 构建步骤 | 无。服务端直接提供源文件，修改后刷新即可生效 |
| 路由 | 基于 `location.hash` 的客户端路由（`#/<page>?<params>`），页面模块通过动态 `import()` 按需加载 |
| 多页复用 | 每个页面是 `public/js/pages/<name>.js` 的 ESM 模块，导出 `mount(root, ctx)` |
| 主题 | 独立 CSS 文件（`themes/<id>/theme.css`），由服务端首屏注入 + 运行时动态 `<link>` 切换 |
| 多语言 | 运行时语言包 `/locales/<locale>.json` + `localStorage` 缓存 + `data-i18n` 静态绑定 |
| PWA | `public/manifest.webmanifest` + 轻量 Service Worker `public/sw.js` |
| 桌面增强 | 通过 `window.desktop` 预加载桥接（文件夹选择、更新、托盘配置、窗口背景、重启等），Web 模式下这些能力自动降级 |

---

## 2. 启动与运行机制

### 2.1 `boot()` 顺序

`public/js/app.js` 在模块加载后立即调用 `boot()`，顺序如下：

1. `initTheme()`：并行请求 `/api/appearance` 与 `/api/themes`，按外观设置插入/替换 `<link data-aam-theme>` 主题样式表（失败时保留服务端注入的默认主题）。
2. `initI18n(themeState?.appearance?.language || "auto")`：解析语言设置、读取 `localStorage` 缓存并异步拉取语言包。
3. `window.desktop?.setLocale?.(...)`：通知桌面端主进程更新语言（`try/catch` 包裹，Web 端忽略）。
4. `applyStaticI18n()`：翻译静态 HTML 中的 `data-i18n*` 节点。
5. `document.title = t("shell.pageTitle")`：写入文档标题。
6. `renderNav()`：按路由表生成侧边栏 12 个导航项（内联 SVG 图标 + `nav.<key>` 文案）。
7. `bindTop()` / `bindMobileNav()` / `bindAuthEvents()`：绑定顶栏刷新、博客切换、移动端抽屉、未授权事件。
8. `registerServiceWorker()`：仅在 `serviceWorker` 可用且协议为 `http:`/`https:` 时注册 `/sw.js`，失败静默忽略。
9. 若 `window.desktop?.update` 存在：动态 `import("./update-ui.js")` 并调用 `initUpdateUI()`。
10. `api("/auth/status")` 鉴权：
    - `!authenticated` → 动态导入 `login.js`，`showLogin()` 并**直接 return**（不再挂载页面）；
    - `idleMinutes > 0 && !localBypass` → 动态导入 `session.js`，`startSessionGuard({ idleMinutes })`；
    - 请求抛错且 `payload.code === "UNAUTHORIZED"` → 同样切到登录页并 return；其他错误继续走常规流程。
11. `loadAppVersion()`：请求 `/api/app/version`，把返回的 `version` 写入侧边栏 `#footVersion`（`v${version}`），失败时保留占位 `v-`。
12. 请求 `/api/settings`：若 `blogRoot` 为空 → 动态导入 `onboarding.js` 的 `showOnboarding()` 并 return。
13. 若 `location.hash` 为空：`history.replaceState(null, "", "#/dashboard")`（用 `replaceState` 而非赋值，避免触发 `hashchange` 与随后的 `mountPage` 并发挂载两次）。
14. `await mountPage()` 挂载初始页面。

> 首屏防闪烁：`index.html` 内联了一段同步脚本，在 ESM 模块加载前读取 `localStorage["aam.appearance"]` 决定语言，再读取 `localStorage["aam.locale.<locale>"]` 缓存翻译静态外壳（`data-i18n` / `data-i18n-title` / `data-i18n-placeholder` / `data-i18n-aria-label`）。服务端返回 HTML 时还会按当前主题替换 `<!-- THEME_LINKS -->` 占位，注入首屏主题 `<link>`。

### 2.2 路由表与 hash 规则

`app.js` 中的 `ROUTES` 定义 12 个 route key 及其模块：

| # | route key | 模块 | 导航文案 key |
| --- | --- | --- | --- |
| 1 | `dashboard` | `./pages/dashboard.js` | `nav.dashboard` |
| 2 | `posts` | `./pages/posts.js` | `nav.posts` |
| 3 | `collections` | `./pages/collections.js` | `nav.collections` |
| 4 | `friends` | `./pages/friends.js` | `nav.friends` |
| 5 | `configs` | `./pages/configs.js` | `nav.configs` |
| 6 | `media` | `./pages/media.js` | `nav.media` |
| 7 | `validate` | `./pages/validate.js` | `nav.validate` |
| 8 | `git` | `./pages/git.js` | `nav.git` |
| 9 | `run` | `./pages/run.js` | `nav.run` |
| 10 | `backups` | `./pages/backups.js` | `nav.backups` |
| 11 | `settings` | `./pages/settings.js` | `nav.settings` |
| 12 | `appearance` | `./pages/appearance.js` | `nav.appearance` |

- **hash 解析** `parseHash()`：去掉开头的 `#/`，按 `?` 切成路径与查询串；页面名为空时默认 `dashboard`；参数解析为 `URLSearchParams`。
- **导航** `navigate(page, params = {})`（导出）：过滤 `undefined/null/""` 后拼成 `#/<page>?<qs>` 并赋值 `location.hash`。
- 未知页面回退到 `ROUTES[0]`（`dashboard`）。
- `window.addEventListener("hashchange", mountPage)` 驱动后续所有路由切换。

### 2.3 页面模块契约与 `ctx`

每个页面模块必须导出 `async mount(root, ctx)`：

```js
export async function mount(view, ctx) { /* 渲染到 view 容器中 */ }
```

`ctx` 字段（全部由 `app.js` 提供）：

| 字段 | 说明 |
| --- | --- |
| `params` | `URLSearchParams`，当前 hash 的查询参数（如 `posts` 的 `edit`/`create`，`configs` 的 `file`/`export`） |
| `navigate` | `navigate(page, params)`，用于站内跳转 |
| `dashboard` | 本次挂载拉取到的 `/api/dashboard` 结果（`getDashboard()`，4 秒内缓存，`force` 可绕过） |
| `settings` | 合并后的设置对象：`{ ...STATE.settings, ...dashboard.settings, blogPaths: dashboard.env.blogRoot }` |
| `onCleanup(fn)` | 注册清理函数，下一次挂载前统一执行 |
| `refreshShell(force = true)` | 重新拉取 dashboard、刷新顶栏/侧边栏外壳并返回数据 |
| `toast` | `ui.js` 的 toast 函数引用 |

### 2.4 挂载序号、清理与错误兜底

`mountPage()` 的关键逻辑：

1. `const seq = (mountSeq += 1)`：全局递增挂载序号。并发挂载（如 `hashchange` 与刷新按钮同时触发）时，`await` 之后若 `seq !== mountSeq` 则直接 `return`，保证只有最新一次挂载生效。
2. 高亮 `.nav-item[data-key=<route>]` 为 `.active`，更新顶栏 `#pageTitle`（`nav.<key>`）与 `#pageSub`（`nav.<key>.sub`）。
3. 执行并清空 `cleanups` 数组（每个回调 `try/catch` 包裹）。
4. 清空 `#view`，先插入 `loadingState(t("shell.loadingPage"))`。
5. `await getDashboard()` → 再次检查序号 → `paintShell(dashboard)` → 合并 `STATE.settings` → `await import(route.module)` → 再次检查序号。
6. 清空 `#view` 后新建**独立容器** `div.page` 并 `await module.mount(pageRoot, ctx)`；即使过期挂载继续执行，也只会写入已从 DOM 移除的容器，避免内容重复。
7. 异常处理：若 `error.payload?.code === "NO_BLOG"` → 动态导入 `onboarding.js` 并 `showOnboarding()`；否则清空 `#view` 渲染 `.err-box`（`shell.pageErrorTitle` + `error.message` + `shell.pageErrorHint`）。

### 2.5 未授权事件 `aam-unauthorized`

- `api.js` 在 HTTP 非 2xx 且满足 `data.code === "SESSION_IDLE"` 或（`data.code === "UNAUTHORIZED"` 且请求路径不以 `/auth/` 开头）时，派发 `window` 上的 `CustomEvent("aam-unauthorized", { detail: { code } })`。
- `app.js` 的 `bindAuthEvents()` 监听该事件，动态导入 `login.js` 并调用 `showLogin({ message })`：
  - `code === "SESSION_IDLE"` → `t("shell.idleLogout")`；
  - 其他 → `t("shell.sessionExpired")`。

### 2.6 顶栏 / 侧边栏外壳

**侧边栏**（`.sidebar`）：

- 品牌区：`.brand-mark`（渐变底 "F"）+ 标题 + `data-i18n="shell.brandSub"` 副标题。
- 导航 `#nav.nav` 由 `renderNav()` 生成。
- 底部 `.sidebar-foot`：
  - `#footAstro`：`env.astroVersion` 去掉 `^` 前缀；
  - `#footPosts`：`stats.total`；
  - `#footEnv`：依赖已安装显示 `shell.depsOk` 并着色 `var(--stat-green)`，否则 `shell.depsMissing` 并着色 `var(--warn)`；
  - `.foot-meta`：`#footVersion`（来自 `/api/app/version`，初始 `v-`，`data-i18n-title="shell.footVersionTitle"`）与 GitHub 项目链接 `a.foot-github`（**无 id**，class 为 `.foot-github`，内联 SVG `aria-hidden="true"`，指向 `https://github.com/huang233893/Firefly-Astro-Manager`，`target="_blank" rel="noopener noreferrer"`，`data-i18n-title="shell.githubTitle"`）。

**顶栏**（`.topbar`）由 `paintShell(data)` 更新：

- 左侧：`#menuToggle`（移动端显示，`data-i18n-aria-label="shell.menu"` / `data-i18n-title="shell.menu"`）、`#pageTitle`、`#pageSub`。
- 右侧 `.topbar-right`：
  - 桌面更新徽标 `#updateBadge`（由 `update-ui.js` 插入到第一个子节点，状态可见时才显示）；
  - `#blogSwitch` 最近博客切换下拉：选项为 `[env.blogRoot, ...settings.recentBlogs]` 去重后的列表，仅当条目数 ≥ 2 时取消 `hidden`；切换时 `PUT /api/settings { blogRoot }`，成功 toast 并 `location.reload()`，失败 toast 错误并恢复原值；
  - `#gitChip`：未初始化时显示 `shell.gitNotInit` 且 `class="chip warn"`；已初始化时文本为 `git: <branch>` + 有改动时 `shell.gitDirty({count})` 否则 `shell.gitClean` + ` · ↑ahead` / ` · ↓behind`，class 在 `chip warn`（有改动）与 `chip ok`（干净）之间切换；
  - `#rootChip`（`.chip.path`）：显示 `env.blogRoot`，`title` 同步为该路径；
  - `#btnReload`：点击后置 `STATE.dashboardAt = 0`、调用 `mountPage()` 并 toast `shell.refreshed`。

**移动端抽屉**（`bindMobileNav()`）：`#menuToggle` 切换 `.app.sidebar-open`；`#sidebarBackdrop` 点击关闭；点击导航项关闭；`hashchange` 时自动关闭。

---

## 3. 核心模块

### 3.1 `api.js`

```js
export async function api(path, { method = "GET", body, query } = {}) {...}
export const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
```

- 请求地址统一加 `/api` 前缀；`query` 对象过滤空值后用 `URLSearchParams` 拼接。
- 默认请求头携带 `X-AAM-Lang: getLocale()`（使服务端错误信息按当前语言返回）；`body !== undefined` 时附加 `Content-Type: application/json` 并 `JSON.stringify`。
- 响应先读取文本再尝试 `JSON.parse`，解析失败保留原始字符串。
- **HTTP 错误对象**：`message = data.error || t("errors.httpFailed", { status })`；生成的 `Error` 上附加 `error.status`（HTTP 状态码）与 `error.payload`（服务端返回体，可用于读取 `code`、`detail`、`hint` 等）。
- **401 / 会话失效广播**：`code === "SESSION_IDLE"` 或非 `/auth/` 路径的 `UNAUTHORIZED` 会派发 `aam-unauthorized`（见 2.5）。
- **网络错误**：`fetch` 本身失败（断网、连接拒绝等）不会被 `api()` 吞掉，Promise 直接以浏览器抛出的异常 reject；各页面在 `try/catch` 中 `toast(error.message, "error")` 兜底。

### 3.2 `ui.js` 导出的通用组件 / 工具

| 导出 | 作用与要点 |
| --- | --- |
| `el(tag, attrs, ...children)` | 轻量 DOM 构造器。`class` / `html`（innerHTML）/ `text` / `style`（对象）/ `dataset`（对象）/ `value` / `checked` 特殊处理；`on*` 属性绑定事件（`onclick` → `click`）；`true` 渲染为空属性；`null/undefined/false` 跳过 |
| `append(node, children)` | 递归展平（最多 4 层）追加子节点，非 Node 自动转文本节点 |
| `clear(node)` | 移除全部子节点并返回该节点 |
| `escapeHtml(value)` | HTML 转义（`& < > "`）；目前仅被导出，`posts.js` 有导入 |
| `fmtDate(iso, withTime = true)` | 格式化 `YYYY-MM-DD[ HH:mm]`；空值返回 `—`，非法日期原样返回 |
| `fmtBytes(bytes)` | `B` / `KB` / `MB` 格式化，空值 `—` |
| `debounce(fn, wait = 260)` | 防抖包装 |
| `toast(message, type = "info", timeout = 3200)` | 追加到 `#toasts`；`error` → `.err`，`success` → `.ok`，其他类型类名同名；超时后淡出并移除（+220ms） |
| `modal({ title, content, actions = [], wide = false, onClose })` | 创建 `.modal-mask` + `.modal`（`wide` 时 `.wide`）并挂到 `#modalRoot`；返回 `{ close, body, dialog }`。点击遮罩（仅 `event.target === mask`）或右上角 `×` 关闭；打开时给 `html`/`body` 加 `modal-open` 锁滚动，最后一个弹窗关闭后移除。`actions` 项为 `{ label, class, onClick(close, button), autoClose }`：执行期间禁用按钮，`onClick` 返回 `false` 或 `autoClose === false` 时不自动关闭，抛错时 toast `common.operationFailed` |
| `confirmDialog({ title, message, confirmText, danger })` | 基于 `modal` 的确认框，返回 `Promise<boolean>`；取消或关闭均 resolve `false` |
| `copyText(text)` | `navigator.clipboard.writeText`，成功/失败分别 toast `common.copied` / `common.copyFailed` |
| `badge(text, kind = "gray")` | `.badge <kind>`，`kind` 支持 `blue/green/warn/red/gray` |
| `statTile(label, value, hint, kind = "")` | `.stat <kind>` 统计卡片（label / value / 可选 hint） |
| `emptyState(text)` | `.empty` 空状态 |
| `loadingState(text = t("common.loading"))` | `.loading` + `.spinner` 旋转加载态 |
| `tabs(items, active, onChange)` | `.tabs` 标签栏，`items` 为 `[{ key, label }]`，点击 `onChange(key)` |
| `field(label, control, { hint, required })` | `label.field` 表单项包装，`required` 追加 `.req` 星号 |
| `chipsInput(values, onChange, placeholder)` | 标签输入：支持 `,` 与中文 `，` 分割、Enter/逗号添加、空输入时 Backspace 删除末尾项、失焦时添加、自动去重 |

> 说明：`modal()` 未注册键盘 `ESC` 关闭逻辑，关闭方式为 `×` 按钮、点击遮罩或操作按钮自动关闭。
>
> 移动端视口适配：`modal()` 打开时通过 `window.visualViewport` 同步 `--modal-vv-height` / `--modal-vv-top` 到根元素，配合 CSS `100dvh` 兜底与 `.modal-body { flex: 1 1 auto; min-height: 0; overflow-y: auto }`，使弹窗始终贴合浏览器工具栏与软键盘上方的真实可视区域；底部 `.modal-foot` 固定可见，中间表单独立滚动，关闭最后一个弹窗时移除监听与 CSS 变量。

### 3.3 `i18n.js`（简述）

- 支持 `zh-CN`、`zh-TW`、`en-US`，默认 `zh-CN`；`LANGUAGE_OPTIONS` 提供 `auto` + 三种语言（非 auto 项用语言自称 `native`）。
- `t(key, params)`：支持 `{name}` 插值；当 `params.count` 为数字时按 `Intl.PluralRules` 查找 `key.one` / `key.other`；缺失时回退默认语言，再回退 key 本身。
- 语言包来自 `/locales/<locale>.json`（`cache: "no-store"`），缓存到 `localStorage["aam.locale.<locale>"]`；`initI18n` 先同步读缓存再并行拉取当前语言与 `zh-CN` 兜底包。
- `applyStaticI18n(root)` 处理 `data-i18n`、`data-i18n-title`、`data-i18n-placeholder`、`data-i18n-aria-label`。
- 详细机制（语言包结构、Locale 回退、桌面端联动）见 [主题与多语言](./Themes-and-i18n.md)。

### 3.4 `theme.js`（简述）

- `initTheme()` 并行请求 `/api/appearance`、`/api/themes`，调用 `applyThemeLinks()` 动态插入 `<link rel="stylesheet" data-aam-theme>`（带 `?v=<mtime>` 防缓存）。
- `mode === "system"` 时分别按 `(prefers-color-scheme: dark/light)` 媒体查询插入 `systemDarkTheme` / `systemLightTheme` 两条样式表，并监听系统配色变化更新 `meta[name="theme-color"]` 与桌面窗口背景；`manual` 模式只插入 `theme` 对应一条。
- 外观状态缓存到 `localStorage["aam.appearance"]`（供首屏内联脚本使用）。
- 其他导出：`getThemeState`、`findTheme`、`themeDisplayName`（优先 `nameI18n[locale]`）、`applyAppearance`、`refreshThemeState`、`themeMtimeSnapshot`。主题规范与令牌详见 [主题与多语言](./Themes-and-i18n.md)。

### 3.5 `login.js`

- `showLogin({ message })`：隐藏 `.app`，移除已有的 `#onboarding` / `#login-screen`，在 `body` 末尾挂载 `#login-screen.login-screen`（`min-height: 100vh` 居中卡片 `.login-card`）。
- 密码输入 `autocomplete="current-password"`，提交 `POST /api/auth/login { password }`；成功后 toast 并 `location.reload()`；失败在 `.login-error` 显示错误、选中输入内容并恢复按钮；空密码提示 `login.passwordRequired`。
- 挂载后请求 `GET /api/auth/status`：`!hasPassword` 时显示提示 `login.noPasswordHint` 并禁用输入与按钮；`readOnly` 时显示 `login.readOnlyHint`；输入框自动聚焦。
- 登录页保留品牌头与页脚 "Firefly Astro Manager · by Supermini233"。

### 3.6 `session.js`

远程会话空闲守卫 `startSessionGuard({ idleMinutes })`（`idleMinutes <= 0` 直接返回；重复调用由内部 `timer` 保护）：

| 常量 | 值 |
| --- | --- |
| 活动事件 | `mousemove` / `mousedown` / `keydown` / `touchstart` / `wheel` / `scroll`（`passive` 监听） |
| 活动窗口 `ACTIVE_WINDOW_MS` | 2 分钟 |
| 续期间隔 `PING_INTERVAL_MS` | 45 秒 |
| 检查周期 `TICK_MS` | 10 秒 |
| 到期提醒阈值 `WARN_SEC` | 60 秒 |

- `tick()`：`document.hidden` 时不续期；最近 2 分钟内有操作则隐藏提示条并按 45 秒间隔调用 `POST /api/auth/ping`；空闲超过窗口后根据服务端返回的 `idleLeftSec` 计算剩余预算——剩余 ≤60 秒显示倒计时提示条 `.idle-warn`（`role="status"`），剩余 ≤0 时主动 `ping()` 触发服务端过期判定。
- 提示条包含倒计时与「继续使用」按钮：点击重置 `lastActivityAt`、隐藏提示条并立即 `ping()`。
- `ping()` 收到 401 时停止守卫（登录页由 `api.js` 广播的 `aam-unauthorized` 触发）；其他错误清空预算（不显示倒计时）。
- `visibilitychange` 回到前台时重置活动时间并立即 `tick()`。

### 3.7 `onboarding.js`

首次启动 / 无 `blogRoot` 时的全屏引导 `showOnboarding()`：隐藏 `.app`，挂载 `#onboarding.onboarding`（含渐变背景的居中 `.ob-card`）。

- **自动发现**：`showOnboarding()` 末尾自动触发一次 `scan()`（`GET /api/discover`），列表项展示 `name`、`path`、`features`；含 `Firefly` 特性时显示绿色 `onboarding.recommended` 徽章；无结果显示 `onboarding.noCandidates`；失败显示 `.err-box`；扫描按钮文案由 `onboarding.startScan` 变为 `onboarding.rescan`。
- **选择博客**：`PUT /api/settings { blogRoot }` → toast → 设置 `location.hash = "#/dashboard"` 并 `location.reload()`。
- **手动输入**：路径输入框 + 浏览按钮 + 「校验并使用」按钮（空路径 toast `onboarding.dirRequired`）。浏览按钮在桌面端（`window.desktop?.pickFolder`）打开系统文件夹选择器并回填路径，Web 端按钮文案为 `onboarding.browseDesktopOnly`，点击后提示 `onboarding.browserModeHint` 并把焦点移到输入框。

### 3.8 `update-ui.js`

仅桌面端可用（`window.desktop?.update` 存在时）；网页版只在设置页渲染 `webUpdateCard()`。

- **状态订阅**：`initUpdateUI()` 订阅 `window.desktop.update.onState` 并拉取一次 `getState()`；内部 `publish(next)` 将状态分发给订阅者（导出 `subscribeUpdate(listener)` 返回取消函数），随后重绘顶栏徽标并处理事件弹窗。
- **顶栏徽标** `#updateBadge`（插入 `.topbar-right` 首位，类 `chip`）：
  - `available` 且未跳过或强制更新 → `update.badgeAvailable`，着色 `var(--accent)`；
  - `downloading` → `update.badgeDownloading`（百分比），着色 `var(--warn)`；
  - `downloaded` → `update.badgeReady`，着色 `var(--stat-green)`；
  - 其他状态隐藏。点击时：`available` / `downloaded` 打开对应弹窗，否则跳转 `#/settings`。
- **发现新版本弹窗**（`status === "available"` 且（未跳过或 `mandatory`），同一版本只弹一次）：
  - 当前版本/最新版本徽章、`mandatory` 红徽章与提示、发布时间、`pre.update-notes` 更新日志、便携版（`isPortable`）或安装版提示；
  - 非强制时提供「跳过此版本」（`window.desktop.update.skip(version)`）与「稍后提醒」；主按钮「立即下载」调用 `window.desktop.update.download()`。
- **下载完成弹窗**（`status === "downloaded"`，按 `${version}-${portable|installer}` 去重）：
  - 便携版（`manualReplace`）：提示手动替换、展示 `filePath` 与替换步骤，按钮为「打开目录」（`openFolder`，`onClick` 返回 `false` 保持弹窗）、「下次再说」、「运行新版本并退出」（`install()`）；
  - 安装版：提示安装程序已就绪，按钮为「稍后」与「重启并安装」（`install()`）。
- **手动检查反馈**：`manualCheck` 时按状态 toast：`not-available` → 已是最新；`dev` → 开发模式提示；`error` → 检查失败；`available` 但被跳过 → 提示已跳过版本。自动检查遇到已跳过版本静默忽略。
- **设置页卡片 `updateCard(ctx)`**：返回 `.card`「软件更新」：
  - 状态区按 `checking/available/not-available/downloading/downloaded/error/dev` 着色显示文案；下载中显示 `.update-progress` 进度条与速率（`fmtBytes`）；`available`/`downloaded` 且有 `releaseNotes` 时用 `<details class="cfg-source">` 折叠展示；`downloaded` 且有 `filePath` 时展示路径；
  - 按钮随状态切换：立即检查（`update.check`）、下载（`update.download`）、跳过（`update.skip`）、打开目录、运行并退出/重启安装（`update.install`）；
  - 配置表单：自动检查复选框、检查间隔 `startup / 6h / daily / weekly`、更新通道 `stable / beta`，折叠「高级选项」内可填 owner / repo / token / proxy；「保存配置」调用 `window.desktop.update.setConfig(patch)`；通过 `subscribeUpdate` 同步状态并在 `ctx.onCleanup` 中退订。
- **网页版卡片 `webUpdateCard()`**：请求 `/api/app/version` 展示当前版本号与 `update.webCardHint` 说明。

---

## 4. 12 个页面详解

> 所有页面均为 `export async function mount(view, ctx)`；下文 API 路径均省略 `/api` 前缀（由 `api()` 自动添加）。

### 4.1 `dashboard` 仪表盘

- **目的**：一屏总览博客内容、Git、备份、运行环境与快捷入口。
- **API**：`GET /dashboard`（通过 `ctx.refreshShell()` 立即刷新）、`POST /open-folder`（打开博客根目录，body `{}`）。
- **UI**：
  - 第一行 4 个 `statTile`：文章总数（副文案字数 `stats.words.toLocaleString()`）、草稿数、置顶/加密（`pinned / encrypted`）、集合数（`dynamic · changelog`）；
  - 第二行 4 个 `statTile`：待提交改动（未初始化时显示 `—` 与未初始化说明）、本地备份数（含最近备份时间）、缺失封面、失效链接/内容（`broken`）；
  - 「快捷操作」卡片：新建文章（`navigate("posts", { create: "1" })`）、内容检查、提交推送、本地预览、打开博客文件夹；下方 `hint-box` 汇总路径、Astro 版本、依赖状态、部署平台（Vercel / Cloudflare）；
  - 「最近文章」：列表项点击跳 `navigate("posts", { edit: relPath })`，显示标题、分类/标签/发布时间、草稿与字数徽章，右上角「查看全部」跳 `posts`；
  - 「分类分布 / 热门标签」：分类横向条形图（前 6 项），标签取前 14 个蓝徽章；
  - 「Git 状态」：分支、未提交数、ahead/behind 徽章、最近提交摘要、前 6 个改动文件；未初始化时显示 `warn-box` 与初始化入口；
  - 「运行环境」：`dl.kv` 展示 blogRoot、astroVersion、Node、包管理器、依赖状态、`collections` 各字段 ✓/✕、备份总大小。

### 4.2 `posts` 文章

- **目的**：文章列表（筛选/分页/复制/删除）、新建向导与 Markdown 编辑器（含预览、历史版本、重命名、回收站删除）。
- **API**：`GET /posts`、`POST /posts`（新建）、`PUT /posts`（保存）、`DELETE /posts`（`mode: "trash"`）、`GET /posts/one?path=`、`POST /posts/duplicate`、`POST /posts/rename`、`GET /posts/history?path=`、`GET /posts/history/one?path&id=`、`POST /posts/history/restore`、`POST /markdown`（预览）。
- **列表视图**：
  - 模块级 `state` 缓存 `items/categories/tags/dirs/query/page`，`pageSize = 15`；`loadAll()` 从全量文章中提取分类、标签、目录并用 `zh-CN` 排序；
  - 客户端筛选：分类、标签、草稿状态（全部/仅发布/仅草稿）、关键词（匹配 `title/description/category/tags/shortPath`，搜索防抖 200ms）；排序支持 `published-desc`（默认）/`published-asc`/`updated`（按 mtime）/`title`；筛选变化时页码重置为 1；
  - 工具栏还提供「新建文章」与「内容检查」（跳 `validate`）；
  - 表格列：标题+路径、分类、标签（最多 3 个 + `+N`）、发布时间、状态（草稿/发布 + 置顶/加密/失效徽章）、字数、操作（编辑、复制 `POST /posts/duplicate` 后跳到新文章编辑、删除确认后移入回收站）；
  - 底部分页器显示汇总与上/下一页按钮。
- **新建弹窗**：标题（必填）、目录（`datalist` 来自已有目录）、文件名（未手动修改时按标题自动生成 slug：仅保留中文/字母/数字/`-`，去除首尾 `-` 并小写）、发布时间（默认当前）、分类（`datalist`）、标签（`chipsInput`）、描述、封面图、模板（`blank` / `tech` / `note` 三套预置 Markdown）、草稿复选框；`POST /posts` 成功后跳转编辑该文章。列表页带 `?create=1` 时自动打开该弹窗。
- **编辑器**（`?edit=<relPath>`）：
  - `GET /posts/one?path=` 获取 `data`（frontmatter）与 `content`；
  - 左侧 `Frontmatter` 表单：标题（必填）、发布/更新时间、`更新 updated 时间戳` 复选框（默认勾选；取消时保存提交 `updated: ""`）、分类、标签、描述、封面、`slug`、草稿/置顶/允许评论，折叠「更多字段」包含 `lang`、`author`、`password`、`passwordHint`、`licenseName`、`licenseUrl`、`sourceLink`；下方提示框显示短路径与访问路径；
  - 任意字段变动显示 `#dirtyFlag`（`posts.unsaved`）未保存徽章；字号取自 `ctx.settings.editorFontSize || 14`；
  - Markdown 工具栏：`B`、`I`、`H2`、`H3`、链接、图片、代码块、列表、Callout 插入按钮（围绕选区包裹并回填占位文本，插入后重新聚焦并恢复选区）；「预览」切换 split 布局；
  - 预览：`POST /markdown { content }` 渲染 HTML 注入 `iframe[sandbox="allow-same-origin"]`（内嵌独立样式），输入后 500ms 防抖刷新；
  - 保存：校验标题非空 → `PUT /posts { relPath, data, content }`；`Ctrl/Cmd+S` 全局快捷键保存（监听器在 `ctx.onCleanup` 中移除）；
  - 操作区：返回列表（未保存时确认放弃）、保存、历史、重命名、复制访问路径、删除（确认后 `mode: "trash"` 并返回列表）；
  - 历史弹窗：`GET /posts/history?path=` 列出 id，「查看」调用 `GET /posts/history/one?path&id=` 展示 `raw.slice(0, 6000)`，「恢复」确认后 `POST /posts/history/restore { path, id }` 并重新加载编辑页；
  - 重命名弹窗：预填 `detail.shortPath`，`POST /posts/rename { relPath, newPath }` 后跳转 `edit: newRelPath`。

### 4.3 `collections` 集合

- **目的**：管理 `dynamic`（动态）、`changelog`（更新日志）、`spec`（特殊页）三类内容集合。
- **API**：`GET /collections/<type>`、`POST /collections/<type>`、`PUT /collections/<type>`、`DELETE /collections/<type>?path=`、`POST /open-folder { path: "src/content/<type>" }`。
- **UI**：顶部 `tabs` 在 `dynamic/changelog/spec` 间切换（标签与描述文案由 `META` getter 动态取 i18n）；工具栏含当前类型描述、「打开目录」、「新建」；表格列：标题+短路径、附加字段徽章（排除 `published`/`date`，最多 4 个且值截断 18 字符）、时间（`published || date || mtime`）、操作（编辑、删除确认）。
- **编辑弹窗**（`modal({ wide: true })`）：
  - `dynamic`：发布时间（`datetime-local`，必填，保存为 `YYYY-MM-DD HH:mm:ss`，如 `published: 2026-08-18 00:22:15`）、`location`、`pinned` 复选框；
  - `changelog`：`version`（必填）、`date`（必填）、`type` 下拉（`feature/improvement/fix/removal`，必填）、`time`（原生 `<input type="time" step="60">`，输出 `HH:MM` 字符串）、`description`（必填）；若旧数据 `time` 不是 `HH:MM`（例如被旧版 YAML 解析成数字 `750`），输入框留空并显示 `collections.legacyTimeHint` 提示；未重新选择时间时保存会保留原值，重新选择后替换为新的 `HH:MM` 字符串；
  - `spec`：仅 Markdown 正文，保存时把内容放入 `data.content`；
  - 新建时额外提供文件名输入；正文为多行 `textarea.mono`；新建 `POST /collections/<type> { data, content, fileName }`，编辑 `PUT /collections/<type> { relPath, data, content }`，失败 toast 并保持弹窗打开。

### 4.4 `friends` 友链

- **目的**：以卡片网格维护 `friendsConfig.ts` 中的友链数组、页面配置（`friendsPageConfig`）与友链说明页 `src/content/spec/friends.mdx`。
- **常量**：`FILE = "friendsConfig.ts"`、`EXPORT = "friendsConfig"`、`PAGE_EXPORT = "friendsPageConfig"`、`SPEC_PATH = "src/content/spec/friends.mdx"`、字段集合 `title/imgurl/desc/siteurl/tags/weight/enabled`。
- **API**：`GET /configs/one`、`POST /configs/value`、`POST /configs/array/insert`、`POST /configs/array/remove`、`POST /configs/array/move`、`GET /media`、`GET /auth/status`、`GET /collections/spec/one`、`PUT /collections/spec`。
- **加载与权限**：`loadData()` 读取友链数组（`tree.value` 为数组）与页面配置；配置文件缺失（非 404）时显示缺配置提示卡；`canWrite = !(auth.readOnly && auth.remote)`，只读时隐藏增删改按钮并展示横幅与只读徽章。
- **筛选/排序**：关键词（标题/描述/站点/标签，防抖 220ms）、状态（全部/启用/停用）、标签下拉（所有标签去重排序）、排序（`file` 原文件顺序 / `weight` 权重降序 / `title` 中文按名排序）。
- **卡片**：头像解析规则——`http(s)://` 或 `//` 直接使用；以 `/` 开头映射到 `/api/media/file?path=public<path>`；以 `src/assets/` 开头映射到 `/api/media/file?path=<relPath>`；无头像或加载失败回退为首字占位；启用开关直接调用 `POST /configs/value` 写 `[index, "enabled"]`；底部操作：编辑、↑/↓ 调整顺序（`POST /configs/array/move { from, to }`）、复制站点信息、删除（确认 → `POST /configs/array/remove { index }`）。
- **新增/编辑弹窗**：
  - 站点名称（必填）、站点地址（必填且需匹配 `^https?://`）、头像地址（防抖 260ms 实时预览 + 「从媒体库选择」打开前 200 张图片的选择弹窗，回填 `item.url`；≤640px 时 `.friend-avatar-row` 改为纵向排列，地址输入框占满整行，预览与选择按钮在下一行）、描述、标签（`chipsInput`，默认 `["Blog"]`）、权重（默认 10）、启用复选框；
  - **申请文本解析**（折叠 `<details>`）：`parseApplyText()` 用一组中英文标签正则（站点名称/网站名称/站名/名称/名字/title/name，站点地址/网站地址/站点链接/网址/主页/链接/siteurl/url，头像地址/头像/logo/图标/imgurl/avatar，一句话介绍/站点描述/描述/简介/介绍/签名/desc）按 `标签[:：]值` 提取；若缺少站点地址或头像，则从文本中提取 URL 列表，第 1 个作站点地址、第 2 个作头像；点击解析后回填命中的字段并 toast 已填写字段或未识别提示；
  - 编辑保存采用**最小写入**：逐字段 JSON 比较得出变化字段，对原本已存在的字段逐条调用 `POST /configs/value`（尽量保留行内注释），若存在原本不存在的字段则整条替换（`path: [index]`）；无变化时 toast 提示；新增使用 `POST /configs/array/insert { path: [], value }`；
  - 语法错误时把 `payload.detail` 数组展开为带行号的提示文本。
- **页面设置卡片**：标题/描述输入（各自保存按钮）、`showCustomContent` / `showComment` / `randomizeSort` 三个开关（各自保存按钮），全部通过 `POST /configs/value` 写 `friendsPageConfig` 的对应 key；另有「编辑友链说明」打开 `friends.mdx` 编辑弹窗（`GET /collections/spec/one` 容错 404，保存 `PUT /collections/spec`）。

### 4.5 `configs` 配置

- **目的**：可视化编辑 `src/config/*.ts` 中的导出配置（AST 树），并提供受校验的源码模式。
- **API**：`GET /configs`、`GET /configs/one?file&export=`、`POST /configs/value`、`GET /configs/raw?file=`、`PUT /configs/raw`。
- **布局**：左侧 `.cfg-list` 按分组列出模块（显示 `file` 与字段数 `fieldCount`，含诊断或友链特殊提示），右侧为当前模块卡片 + 内容区；小屏（≤1000px）变为上下单列，≤900px 时列表变为横向滚动标签条。
- **模式切换**：树形模式（`tree`）/ 源码模式（`raw`）/「查看源码」只读弹窗（`GET /configs/raw`）；切换模块或保存源码后通过 `history.replaceState` 把 `#/configs?file=...&export=...` 写回地址栏；挂载时优先按 `ctx.params` 的 `file`/`export` 定位模块，否则打开第一个。
- **树形模式**：
  - 对象节点可折叠（`state.expanded` 记录展开路径，顶层默认展开）；数组表达式（含 `items` 且不可编辑）只读展示源码并提示需用源码模式；
  - 叶子节点仅在 `node.editable && type !== "object"` 时可编辑，点击整行或「编辑」按钮打开字段弹窗；可复制字段路径；
  - **字段弹窗**按类型生成控件：`boolean` 复选框（实时显示将保存的值）、`number` 数字输入、`null` 文本（留空保存 `null`）、`array` JSON 文本域（校验必须是合法 JSON 数组，错误内联提示 `configs.jsonParseFailed`）、字符串则根据长度/换行选择单行或多行，`sensitive` 字段使用密码框并提供显示/隐藏切换；
  - 弹窗顶部显示 `file » export » path` 与行号，折叠区「查看源码」展示 `node.code`；保存 `POST /configs/value { file, exportName, path, value }` 后 toast 并重绘树；
  - 服务端错误若 `payload.detail` 为数组则格式化为逐行诊断。
- **源码模式**：`GET /configs/raw?file=src/config/<file>` 载入原始文本与诊断结果（无诊断显示通过提示）；保存 `PUT /configs/raw { file, raw }`，成功后重新校验并重新打开当前模块，失败时把 `detail` 展示为逐条 `.err-box`；「重新加载」需确认后丢弃修改。

### 4.6 `media` 媒体库

- **目的**：浏览、检索、复制引用、上传与删除图片资源。
- **API**：`GET /media?scope=`、`GET /media/file?path=`（图片直链）、`POST /media/upload`、`DELETE /media`、`POST /open-folder { path: "public" }`。
- **逻辑**：
  - `state = { scope: "all", keyword: "", items: [] }`；scope 可选 `all` / `public` / `assets`；切换 scope 重新请求；
  - 关键词过滤仅作用于已加载列表（匹配 `name` 或 `relPath`，防抖 180ms）；
  - 网格 `.media-grid`（`repeat(auto-fill, minmax(160px, 1fr))`），卡片展示懒加载缩略图（`/api/media/file?path=<encoded relPath>`）、文件名、scope 徽章、大小、被引用次数；
  - 操作：复制 Markdown（`public` 范围复制 `![](<url>)`，`assets` 复制 `![](<relPath>)`）、复制路径、删除（有引用时确认文案提示引用数，确认后 `DELETE /media { relPath, force: true }`）；
  - 上传：隐藏的 `input[type=file][accept="image/*"][multiple]`，逐个用 `FileReader.readAsDataURL` 读取后 `POST /media/upload { fileName, dataUrl }`，逐个 toast 成功（含返回 URL）或失败原因，全部完成后刷新列表。

### 4.7 `validate` 内容检查

- **目的**：聚合校验文章 frontmatter、链接、资源等，并按级别筛选问题。
- **API**：`GET /validate`（返回 `summary { errors, warnings, infos, posts }`、`issues`、`checkedAt`）。
- **UI**：工具栏描述 + 「重新检查」；`#summaryBox` 四个 `statTile`（错误/警告/提示/检查文章数，含本次检查时间）；`tabs` 筛选全部/错误/警告/提示；`#reportBody` 渲染问题表（级别徽章、规则名、文件路径、消息、操作）。
- **逻辑**：挂载即自动执行一次检查；筛选只在已获取的结果上重绘，不重新请求；来自 `src/content/posts/` 的问题提供「编辑」按钮，跳转 `navigate("posts", { edit: issue.file })`；存在错误时 toast 错误色提示，否则成功色提示。

### 4.8 `git` 发布

- **目的**：Git 仓库初始化、改动审阅与暂存、提交/推送/拉取、远端与身份、推送凭据管理。
- **API**：`GET /git/status`、`GET /git/log?limit=12`、`GET /git/ssh`、`POST /git/init`、`POST /git/remote`、`POST /git/identity`、`POST /git/remote/ssh`、`POST /git/credential`、`POST /git/stage`、`POST /git/unstage`、`GET /git/diff?file=`、`POST /git/commit`、`POST /git/push`、`POST /git/pull`。
- **加载**：`refresh()` 并行拉取状态、最近 12 条提交与 SSH 信息（SSH 失败容错为 `null`）；已选文件集合与最新改动求交集；提交信息为空时按改动生成默认文案（单篇文章 → `content: 更新文章 <name>`；全部为 `src/config/` → `chore: 调整站点配置`；其他 → `content: 更新 N 个文件`）；非静默模式下会调用 `ctx.refreshShell()` 同步顶栏 Git 徽章（首次挂载为静默）。
- **未初始化**：渲染初始化卡片（主分支默认 `main`、可选远端地址、提交用户名/邮箱），`POST /git/init` 后刷新。
- **已初始化**：
  - 四个统计块：当前分支（含 upstream 状态）、未提交改动数、`↑ahead ↓behind`、最近提交 hash 与标题；`ahead > 0` 时显示警告条与「立即推送」；
  - 改动表：复选框选择文件、状态徽章、路径、「diff」按钮弹窗查看（`GET /git/diff?file=`，按行标记 `add`/`del`/`meta`，新文件无差异时显示提示）；
  - 暂存区操作：「全部暂存」`POST /git/stage`、「取消暂存」`POST /git/unstage { paths }`（使用已选路径）；
  - 提交区：4 个快捷提交模板按钮、提交信息文本域、提交（`POST /git/commit { message, addAll: 未选择任何文件时为 true, paths }`）、提交并推送、拉取（确认后 `POST /git/pull`，输出在弹窗中展示）、仅推送；提交无改动但本地已有未推送提交时仍继续推送并提示；提交失败弹窗展示错误与服务端 `detail.command`；
  - **推送失败处理** `pushNow()`：失败后刷新状态，弹窗列出——本地提交仍安全的提示（带 hash）或已有 ahead 提示、错误信息、`hint`（`payload.hint` 或 `detail.hint`）、`detail.command`，并提供「关闭」与「重试推送」；
  - **远端与身份**卡片：`origin` 地址、`user.name`、`user.email`，保存时依次 `POST /git/remote { name: "origin", url }` 与 `POST /git/identity`；
  - **推送凭据**卡片：根据远端地址判断类型——SSH（`git@` 或 `ssh://` 开头）只展示 SSH 密钥信息；GitHub HTTPS 展示 PAT 提示、用户名/Token 输入（保存 `POST /git/credential`，成功后清空 Token 输入框）以及「切换为 SSH」（`POST /git/remote/ssh`，提示是否发生切换）；SSH 信息来自 `GET /git/ssh`（`hasKey` / `keys` / `suggestedCommand`）；
  - 最近提交列表展示 hash、标题、作者与时间。

### 4.9 `run` 运行与预览

- **目的**：启动/停止/构建本地预览进程，并实时查看日志。
- **API**：`GET /run/status`、`GET /run/probe`、`POST /run/start { kind, force }`、`POST /run/stop`、`POST /run/clear`、SSE `GET /run/stream`。
- **逻辑**：
  - 挂载时并行请求 `/run/status` 与 `/run/probe`（容错为 `{ reachable: false, port: previewPort || 4321 }`）；探活成功显示端口占用提示；
  - 状态区 `#runStatus` 根据 `running/exited/idle` 显示徽章（含退出码）、任务类型（`dev/build/preview`）、PID、启动时间与启动命令；操作按钮通过 `data-need="running"|"idle"` 自动启用/禁用；
  - 仅 `dev` 且运行中时显示「打开预览」链接 `#previewLink`，地址为 `${location.protocol}//127.0.0.1:${ctx.settings?.previewPort || 4321}/`，新窗口打开；
  - 操作按钮：启动 Dev、强制启动（`force: true`）、停止、构建、预览、清空日志（`POST /run/clear` 并清空控制台）；
  - **SSE 日志流**：`new EventSource("/api/run/stream")`；监听 `snapshot` 事件用初始状态与日志全量替换控制台；`onmessage` 处理 `type: "log"`（追加行）与 `type: "status"`（更新状态；`exited` 时调用 `ctx.refreshShell()`）；追加日志时仅当滚动条接近底部（差值 <60px）才自动滚动；在 `ctx.onCleanup` 中关闭连接；
  - 日志行 `.line` 按流类型（`stdout/stderr/system`）着色，显示时间（`entry.time.slice(11, 19)`）与内容。

### 4.10 `backups` 备份与回收站

- **目的**：创建/查看/恢复/删除本地备份，以及管理文章回收站。
- **API**：`GET /backups`、`POST /backups { label }`、`POST /backups/restore { id }`、`DELETE /backups/<id>`、`GET /posts/trash`、`POST /posts/trash/clear`、`POST /posts/trash/restore { relPath, target }`、`POST /posts/trash/delete { target }`、`POST /open-folder`。
- **备份**：
  - 顶部创建卡片：备注输入框 + 「立即备份」（空备注使用 `backups.manualBackup`），成功后刷新列表与外壳；另有「打开博客目录」；
  - 汇总区三块统计：备份数量、总大小、最近备份（`latest.createdAt` 与 `label`）；
  - 列表表：ID、备注、包含内容徽章（去掉 `src/` 前缀，最多 4 项 + `+N`）、大小、操作（详情弹窗展示创建时间/博客路径/大小/完整文件清单；恢复前确认，成功后 toast 恢复数量并刷新外壳；删除前确认）；
- **回收站**卡片：
  - 标题右侧显示条目数清零按钮（无条目时禁用；清空前确认 → `POST /posts/trash/clear`）；
  - 每行 `.trash-row`：已删除徽章、原路径、删除时间、恢复（`POST /posts/trash/restore`，成功后刷新外壳）与永久删除（确认后 `POST /posts/trash/delete`）。

### 4.11 `settings` 设置

- **目的**：集中配置博客目录、编辑器、Git 默认项、桌面端/托盘、Web 远程访问与密码、软件更新。
- **API**：`GET/PUT /settings`、`GET /discover`、`GET /network`、`POST /qrcode`、`POST /auth/password`、`POST /auth/logout-all`、`POST /auth/logout`、`POST /open-folder`、`GET /app/version`（网页版更新卡片）。
- **整体布局**：`.settings-page` 单列分组卡片（最大宽度 1040px 居中），按「博客与运行 → Git 默认值 → 桌面与托盘（仅桌面）→ Web 远程访问 → 软件更新 → 最近使用的博客 → 识别到的路径 → 关于」排列；卡片头部统一 `.settings-card-head`（标题 + 说明 + 可选状态 badge），字段使用 `.settings-grid`（2 列）/ `.settings-grid.cols-3`（密码 3 列）自动网格；复选框统一为整行可点击的开关 `.chk-row`；按钮区统一 `.settings-actions`；卡片全部使用主题令牌。
  - **博客与运行**：博客根目录（`.settings-inline` 输入框 + 桌面端「浏览」按钮，Web 端提示 `settings.browserPasteHint`）、预览端口（默认 4321）、时区偏移（默认 `+08:00`）、编辑器字号（12–20，默认 14）、历史版本上限（5–200，默认 30）、编辑时自动备份开关；按钮：保存设置、重新扫描博客（`GET /discover` 弹窗列出候选与当前博客，「切换」后 `PUT /settings { blogRoot }` 并刷新页面）、打开博客目录；
  - **Git 默认值**：远端名（默认 `origin`）、默认分支（默认 `main`）、提交模板（默认 `content: {summary}`，占满整行）；
  - **桌面与托盘**（仅桌面）：关闭窗口行为下拉（`ask`/`tray`/`quit`）、开机自启开关（`autoLaunchSupported` 为假时禁用）、托盘可用性提示；直接调用 `window.desktop.getConfig()` / `setConfig(patch)` 即时保存；
  - **Web 远程访问**（卡片头部带启用状态 badge，内部拆分为三个 `.settings-subsection`）：
    - 访问设置：启用 Web 远程开关、端口（1024–65535，默认 4322）、空闲自动退出下拉（`0/15/30/60/120/240` + 自定义，自定义显示 1–1440 分钟输入框）、只读模式开关、本机也需登录开关；按钮：保存远程访问设置、桌面端专属「保存并重启」（调用 `window.desktop.restart()`）、刷新地址；底部区分桌面/Web 的重启提示；
    - 密码设置：头部带「已设置/未设置」状态 badge 与说明，当前密码、新密码、确认密码三列网格；校验新密码 ≥8 位且两次一致 → `POST /auth/password`（成功后清空输入并刷新页面）；已有密码时显示「退出所有设备」（`POST /auth/logout-all`），Web 端额外显示「退出当前登录」（`POST /auth/logout`）；
    - 访问地址与二维码：`GET /network` 获取局域网地址列表，首项标为主地址、其余为备用地址，逐项可复制；首地址通过 `POST /qrcode { text }` 生成 SVG 注入 `.qr-box`；附防火墙端口提示与 HTTP 说明，无地址时显示提示；桌面横向排列（地址左、二维码右），≤900px 纵向居中；
  - **软件更新**：桌面端渲染 `updateCard(ctx)`（高级设置 `details.cfg-source` 默认折叠），网页端渲染 `webUpdateCard()`（见 3.8）；
  - **最近使用的博客**：紧凑列表展示 `recentBlogs`，当前项带蓝色「当前」徽章；
  - **识别到的路径**：`details.card.settings-collapse` 默认折叠，summary 显示标题与路径数量 badge，展开后按 `settings.blogPaths` 两列 `dl.kv` 展示；
  - **关于**：产品说明。
- **保存行为（分组独立提交）**：`saveGroup(button, patch, { restart })` 只提交当前分组字段——博客组提交 `collectBlog()`、Git 组提交 `{ git: collectGit() }`、Web 组提交 `{ web: collectWeb() }` 到 `PUT /settings`；密码独立走 `POST /auth/password`。保存成功后 toast，若 `restart` 且存在 `window.desktop.restart` 则重启应用，否则 `ctx.refreshShell()` 后对设置页执行 `location.reload()`。
- **移动端（≤900px / ≤640px）**：所有网格与 `.settings-inline` 单列，输入框/下拉框/主要按钮最小高度 44px、输入字号 16px，开关行 48px，按钮区全宽排列，地址复制按钮单独换行，二维码 168px/152px 居中；卡片内边距 14px/12px，页面无横向滚动。

### 4.12 `appearance` 外观

- **目的**：切换界面语言、主题模式与主题、管理主题库（导入/复制/删除/打开目录）、热重载主题文件。
- **API**：`GET/PUT /appearance`、`GET /themes`、`POST /themes/duplicate`、`POST /themes/import`、`DELETE /themes/<id>`、`POST /themes/open`。
- **数据加载**：`GET /appearance`；主题列表优先 `GET /themes`，失败回退 `getThemeState().themes`。
- **保存流程** `saveAppearance(patch, { reload })`：
  1. `PUT /appearance` 更新外观；
  2. `refreshThemeState()` 让运行时立即应用新主题；
  3. 若包含 `language`：调用 `window.desktop?.setLocale?.(...)`，并预先 `fetch("/locales/<lang>.json")` 写入 `localStorage["aam.locale.<lang>"]`（保证刷新后首屏即用新语言）；
  4. toast 保存成功；`reload` 为真（切换语言）时 `location.reload()`，否则局部重绘。
- **布局**：与设置页共用 `.settings-page` 单列分组卡片（最大宽度 1040px 居中），头部统一 `.settings-card-head`（标题 + 说明 + 右侧状态徽章/操作按钮），依次为「界面语言 → 主题模式 → 主题库 → 如何编写自己的主题」；输入框/下拉框/按钮沿用设置页尺寸（桌面 38px，≤900px 44px）。
- **语言卡片**：头部说明为 `appearance.languageHint`，右侧 badge 显示当前解析到的 locale；下拉来自 `LANGUAGE_OPTIONS`（`auto` 文案走 i18n，其他用语言自称），在 `.settings-grid` 中占一列，变更即保存并刷新；下方提示当前生效语言。
- **主题模式卡片**：头部说明为 `appearance.modeHint`，右侧 badge 显示「固定主题 / 跟随系统」；模式 `manual` / `system`；`manual` 在 `.settings-grid` 中并排显示方式与当前主题下拉，`system` 时方式字段横跨整行（`.settings-span-2`），下一行并排显示系统深色/浅色主题两个槽位下拉，变更立即保存并应用。
- **主题库卡片**：头部说明为 `appearance.libraryHint`，右侧操作按钮在桌面端（有 `pickFolder`）显示「导入主题文件夹」（`POST /themes/import { dir }`）与「重新加载」；`.theme-grid` 中每张主题卡包含：
  - 预览块 `.theme-preview`（用主题清单的 `preview.bg/panel/text/accent` 内联着色）；
  - 名称（`themeDisplayName(theme, getLocale())`，优先多语言名）、来源徽章（内置/自定义）、配色方案徽章、当前激活徽章；
  - 作者/版本/ID、描述；
  - 操作：使用（`saveAppearance({ mode: "manual", theme: id })`，已激活且为手动模式时禁用并显示「使用中」）、打开主题目录（`POST /themes/open { id }`）、复制（弹窗要求新 ID 满足 `/^[a-z0-9][a-z0-9-]{1,39}$/` → `POST /themes/duplicate { from, id, name }`，随后刷新列表；ID 非法 toast 错误）、删除（仅自定义主题，确认后 `DELETE /themes/<id>` 并重新拉取主题与外观）。
- **编写说明卡片**：三步提示与补充说明；≤900px 时主题库网格改为单列，主题卡操作按钮按两列排布、最小高度 40px，保证移动端触控面积。
- **热重载**：每 3 秒轮询一次 `GET /themes`（`polling` 标记防重入，检测到 `.modal-mask` 打开时跳过）；对比 `id:mtime` 快照，变化时调用 `refreshThemeState()`、重新拉取 `/appearance` 并重绘页面；同时监听 `window` 的 `focus` 事件立即检查；在 `ctx.onCleanup` 中清除定时器与监听器。

---

## 5. 样式与响应式

### 5.1 CSS 分层与令牌

- `public/css/app.css` 只负责**结构与布局**；注释明确说明：所有颜色、圆角、字体、阴影均由主题令牌提供（令牌定义于 `themes/<主题>/theme.css`，默认 `themes/dark/theme.css`）。
- 视觉值大量使用 `color-mix(in srgb, var(--token) N%, transparent)` 生成半透明边框/底色（导航激活态、按钮、徽章、提示条、diff 行、更新徽章等），便于主题换色时自动联动。
- `app.css` 中的主要分组：基础重置与滚动条 → 侧边栏 → 主区域/顶栏 → 通用组件（卡片、按钮、表单、表格、徽章、标签页、空/加载态）→ 文章编辑器 → 配置树 → 日志控制台 → diff → 媒体 → 模态框/toast/空闲提示 → 软件更新 → 进度条/键值表 → 友链 → 提示框/代码块/列表/回收站/分页 → 博客切换 → 引导页 → 登录页 → 主题库 → 设置页布局与远程访问 → 移动端。
- 自定义滚动条仅对 `@media (hover: hover) and (pointer: fine)` 生效，避免移动端出现悬浮滑块。
- `.modal-open` 在 `html`/`body` 上设置 `overflow: hidden`，由 `ui.modal()` 维护，防止弹窗打开时背景滚动。

### 5.2 关键断点

| 断点 | 调整 |
| --- | --- |
| `max-width: 1200px` | `.grid.cols-4` / `.cols-3` 降为 2 列；`.editor` 改单列；`.kv-columns` 改单列并收窄键列 |
| `max-width: 1100px` | `.web-grid` 改单列，密码列去掉左边框改为顶部分隔线 |
| `max-width: 1000px` | `.cfg-layout` 改单列 |
| `max-width: 860px` | `.app` 网格改单列；`.grid.cols-2/3/4` 全部单列 |
| `max-width: 900px` | **移动端主断点**（见下） |
| `max-width: 700px` | 回收站条目 `.trash-row` 换行排布 |
| `max-width: 640px` | 弹窗全屏（`width/height: 100%`、无圆角边框、`max-height: 100vh`）；页脚操作栏适配安全区；`.view` 进一步收紧内边距 |

### 5.3 ≤900px 移动端

- 改为**页面级滚动**（`html, body` 高度自适应，`.app` 取消固定高度与内层溢出），隐藏内层滚动条（`scrollbar-width: none` 及 `::-webkit-scrollbar` 隐藏）。
- 侧边栏变为固定抽屉：`position: fixed; width: 248px; max-width: 82vw; transform: translateX(-105%)`，`.app.sidebar-open` 时滑入；配套 `.sidebar-backdrop` 半透明遮罩；`.menu-toggle` 显示；顶栏 `position: sticky` 并加 `env(safe-area-inset-top)`。
- 顶栏隐藏 `#pageSub` 与 `.chip.path`（根目录 chip），其余 chip 限制宽度省略；`select` 宽度收窄。
- 布局：所有多列网格单列（仪表盘 `.grid.stats-grid` 例外，改为两列），`.form-row` 单列，`.card` 内边距缩小；工具栏换行，搜索框占满整行；`.kv`、`.bar-row` 收窄标签列。
- 编辑器：`.editor-form` 取消吸顶与内部滚动；`.md-body.split` 单列；`.md-textarea` 字号 16px、最小高度 320px；工具栏改为横向滚动不换行；`.editor-actions` 贴合底部安全区并让按钮自适应拉伸。
- 配置树：`.cfg-list` 变为横向滚动标签条（隐藏分组标题、`scroll-snap-type: x proximity`）；`.tree-leaf` 改为两行布局（名称+按钮 / 当前值）。
- 表格：`table.data` 设最小宽度 560px，在 `.table-wrap` 内横向滚动。
- **表单控件与按钮**：`input, select, textarea { font-size: 16px }`（避免 iOS 自动放大），按钮最小高度提高到 36px（`sm/xs` 为 32px）。
- 弹窗：`.modal-mask` 取消 `backdrop-filter`（避免移动端卡顿/层叠异常），内边距缩小，弹窗 `max-height: 92vh`；`.toast` 占满底部左右并避开安全区。
- 其他：`.web-access` 纵向排列、二维码居中、友链网格单列、媒体选择网格缩小、仪表盘统计块缩小。
- 安全区：`env(safe-area-inset-top/bottom)` 用于顶栏、侧边栏、`.view` 底部、`.editor-actions`、`.toasts`、`.modal-foot`；`index.html` 的 viewport 设置了 `viewport-fit=cover`。

### 5.4 动画与减弱动效

- 现有动画/过渡：`.spinner` 的 `@keyframes spin`（0.8s 线性无限）、`.modal-mask` 的 `fade`（0.15s）、`.toast` 的 `slidein`（0.18s）、移动端抽屉 `transform .22s` / 遮罩 `opacity .2s`、按钮与输入框的过渡、`.update-progress > div` 宽度过渡（0.3s）。
- `app.css` 中**没有** `prefers-reduced-motion` 媒体查询或对应降级逻辑。

---

## 6. PWA

### 6.1 `public/manifest.webmanifest`

| 字段 | 值 |
| --- | --- |
| `name` | `Firefly Astro Manager` |
| `short_name` | `Firefly Astro` |
| `description` | `Firefly Astro 博客本地运维面板` |
| `start_url` / `scope` | `/` |
| `display` | `standalone` |
| `orientation` | `any` |
| `background_color` / `theme_color` | `#0a0c11` |
| `icons` | `/icon-192.png`（192x192，`purpose: any`）、`/icon-512.png`（512x512，`any` 与 `maskable` 各一条） |

`index.html` 另含 `meta[name="theme-color"]`（`#0a0c11`，运行时会被主题 `preview.bg` 覆盖）、`apple-mobile-web-app-*` 元信息、`/icon.png` favicon 与 `/icon-180.png` apple-touch-icon，并链接 manifest。

### 6.2 Service Worker `public/sw.js`

- 缓存名 `aam-shell-v2`；预缓存列表 `SHELL`：`/`、`/css/app.css`、`/icon.png`、`/icon-192.png`、`/icon-512.png`、`/manifest.webmanifest`。
- `install`：`cache.addAll(SHELL)`（失败容错）后 `skipWaiting()`。
- `activate`：删除名称不等于当前 `CACHE` 的旧缓存，并 `clients.claim()`。
- `fetch`：仅处理 `GET`、同源请求；**所有 `/api/` 路径直接 return，始终走网络**（不缓存登录态与数据）；其余静态资源采用**网络优先**策略——成功响应（且 `request.mode !== "navigate"`）会克隆并写入缓存；网络失败时回退 `caches.match(request)`，再回退 `caches.match("/")`。
- 注册时机：`app.js` 的 `registerServiceWorker()` 仅在支持 `serviceWorker` 且协议为 `http:`/`https:` 时注册，失败静默忽略（Electron 或部分局域网 HTTP 环境可能无法注册）。

---

## 7. 可访问性与交互细节

- **弹窗**：`modal()` 提供标题栏 `×` 关闭按钮（`title` 使用 `common.close`）、点击遮罩关闭、操作按钮自动关闭；打开时锁定页面滚动，最后一个弹窗关闭后恢复。**代码中没有绑定 `Esc` 键关闭弹窗**，也没有 `role="dialog"` / `aria-modal` 或焦点陷阱。
- **键盘操作**：
  - 文章编辑器支持 `Ctrl/Cmd + S` 保存（监听器通过 `ctx.onCleanup` 清理）；
  - `chipsInput` 支持 `Enter`/`,` 添加标签、输入框为空时 `Backspace` 删除末尾标签、失焦自动添加；
  - 其余交互使用原生 `button`、`input`、`select`、`label`，天然可键盘聚焦。
- **焦点管理**：登录页挂载后聚焦密码框；引导页尝试在 Web 模式下点击「浏览」时聚焦路径输入框；编辑器工具栏插入 Markdown 片段后重新聚焦文本域并恢复选区。全局未做路由切换焦点重置。
- **ARIA 与语义**：
  - `#menuToggle` 带 `aria-label`、`title`，并通过 `data-i18n-aria-label` / `data-i18n-title` 随语言切换；
  - 侧边栏 GitHub 链接内联 SVG 带 `aria-hidden="true"`；
  - 空闲会话倒计时提示条 `.idle-warn` 使用 `role="status"`；
  - 页面导航使用 `<nav>`、`<main id="view">`、`<aside>`、`<header>`；表格使用语义化 `thead/tbody/th`；表单控件多数包裹在 `label.field` 或 `label.chk-row` 中。
- **国际化属性绑定**：静态外壳支持 `data-i18n`、`data-i18n-title`、`data-i18n-placeholder`、`data-i18n-aria-label`（首屏内联脚本与 `applyStaticI18n` 均处理这四类）。
- **异步反馈与防误触**：`modal` 操作按钮、绝大多数 `btn` 在异步请求期间 `disabled`；删除/恢复/清空等破坏性操作统一使用 `confirmDialog(..., { danger: true })`；请求失败以 toast（错误色，较长超时）或 `.err-box` 呈现；文章编辑器离开前对未保存内容二次确认。
- **图片与懒加载**：媒体库、媒体选择器、友链头像均使用 `loading="lazy"`；友链头像加载失败自动替换为占位首字。
- **外链安全**：GitHub 链接与友链站点链接使用 `target="_blank"` 配合 `rel="noopener noreferrer"` / `rel="noreferrer"`。
- **信任边界**：`el({ html })`、Markdown 预览 `srcdoc` 与二维码 SVG 通过 `innerHTML` 注入，其中预览 iframe 通过 `sandbox="allow-same-origin"` 隔离，二维码 SVG 来自本地服务端 `/api/qrcode`。

---

## 8. 相关文档

- [主题与多语言](./Themes-and-i18n.md)
- [API 参考](./API-Reference.md)
- [返回首页](./Home.md)
