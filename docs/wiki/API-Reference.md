# API 参考

[← 返回 Wiki 首页](./Home.md)

本文档描述 Firefly Astro Manager v1.2.0 内置 Express 服务暴露的 HTTP 接口。路由定义位于 `server/routes/api.js`（83 个）与 `server/index.js` 中的主题静态资源路由（1 个），共 **84 个**接口，另有静态资源与 SPA 兜底。面板所有功能（网页版与 Electron 桌面版）都通过这些接口完成。

## 通用约定

### Base URL 与报文格式

| 项目 | 说明 |
| --- | --- |
| 网页版 | `http://127.0.0.1:4322/api`（未开启远程访问时只监听 `127.0.0.1`，端口取 `process.env.PORT \|\| settings.port \|\| 4322`） |
| 开启远程访问后 | `http://<web.host>:<web.port>/api`，默认 `0.0.0.0:4322`（`resolveListenOptions()`） |
| 桌面版（Electron） | 未开启远程访问时监听 `127.0.0.1` 的**随机空闲端口**；开启后监听 `web.host:web.port`。数据目录注入为 `userData/data` |
| 请求体 | `application/json`，解析上限 **40mb**（图片以 base64 data URL 上传） |
| 响应体 | 除 `/api/media/file`、`/theme-assets/:id/*`、`/api/run/stream` 外均为 JSON |
| 响应头 | 所有响应带 `Cache-Control: no-store`，禁用 `X-Powered-By`，并带 `Content-Language` |

### 语言协商

`localeMiddleware` 按以下优先级确定请求语言，错误消息、集合标签、配置标签、Git 状态文案等都会按该语言本地化：

1. 请求头 `X-AAM-Lang`（支持 `zh-CN`、`zh-TW`、`en-US`，不区分大小写，下划线等价连字符）
2. `settings.appearance.language`（当值不是 `auto` 时）
3. 请求头 `Accept-Language`（取 q 权重最高且受支持的语言）
4. 兜底 `zh-CN`

归一化规则：`zh-TW` / `zh-HK` / `zh-MO` / 含 `hant` → `zh-TW`；其余 `zh*` → `zh-CN`；`en*` → `en-US`；无法识别时忽略并回落到下一优先级。确定的语言同时写入响应头 `Content-Language`。

### 错误响应格式

业务错误由 `HttpError(status, message, detail)` 抛出，统一错误处理器输出：

```json
{
  "error": "提交信息不能为空",
  "detail": null,
  "hint": null
}
```

- `error`：面向用户的错误消息（按请求语言本地化）；未知异常回退为 `error.message` 或「服务器内部错误」。
- `detail`：可选。可能是对象（如 Git 的 `{ "command": "git push origin main", "authRequired": true, "hint": "..." }`、YAML 自检差异 `{ "expected": ..., "actual": ... }`），也可能是数组（配置语法诊断 `[{ message, line, code }]`）。
- `hint`：可选，取自 `error.hint` 或 `detail.hint`（例如 Git 认证失败的引导语）。注意 `push` 失败的 `hint` 同时出现在 `detail.hint` 与顶层 `hint`。
- 鉴权、只读、登录等中间件直接 `res.status(...).json()`，额外携带 `code` 字段（见下表）；这些响应**没有** `detail` / `hint`。

HTTP 状态码约定：

| 状态码 | 含义 | 典型场景 |
| --- | --- | --- |
| 200 | 成功 | 大多数查询与更新 |
| 201 | 已创建 | `POST /posts`、`POST /collections/:name`、`POST /themes/duplicate`、`POST /themes/import`、`POST /media/upload`、`POST /backups` |
| 400 | 参数或前置条件错误 | 缺必填字段、非法路径、非 Git 仓库、非法 id 等 |
| 401 | 未登录 / 会话失效 | `UNAUTHORIZED`、`SESSION_IDLE`、`BAD_PASSWORD` |
| 403 | 只读模式拦截 | `READ_ONLY` |
| 404 | 资源不存在 | 文章/文件/主题/备份不存在；未知 `/api/*` 路由 |
| 409 | 冲突 | 主题 id 已存在、图片仍被引用（`DELETE /media`） |
| 422 | 内容无法解析或写入前校验失败 | frontmatter 解析失败、配置语法错误、备份缺 manifest |
| 429 | 登录限流 | `RATE_LIMITED`（附 `retryAfterSec`） |
| 500 | 内部错误或外部命令失败 | Git 操作失败、YAML 自检失败、未知异常 |

### 错误码 `code` 一览

| code | HTTP | 触发位置 | 说明 |
| --- | --- | --- | --- |
| `UNAUTHORIZED` | 401 | `/api` 鉴权中间件、`POST /api/auth/ping` | 未登录或会话无效 |
| `SESSION_IDLE` | 401 | `/api` 鉴权中间件 | 会话空闲超时，同时清除 Cookie |
| `READ_ONLY` | 403 | `/api` 鉴权中间件 | 远程访问只读模式拦截写操作 |
| `NO_BLOG` | 400 | 未选博客目录中间件 | 尚未选择博客目录且路径不在白名单 |
| `RATE_LIMITED` | 429 | `POST /api/auth/login` | 5 分钟内失败 5 次，附 `retryAfterSec` |
| `NO_PASSWORD` | 400 | `POST /api/auth/login` | 尚未设置访问密码 |
| `BAD_PASSWORD` | 401 | `POST /api/auth/login` | 密码错误（消息含剩余次数或锁定提示） |

未知 `/api/*` 路径返回 `404 { "error": "接口不存在：/api/xxx" }`（无 `code`、`detail`、`hint`）。

### 鉴权与访问控制

`/api` 上的中间件按下列顺序执行：

1. **登录校验**（`server/index.js`）：命中公开路径直接放行；否则检查 `authState(req)` → 会话空闲检查 → 只读模式检查。
2. **博客目录校验**：路径不在 `NO_BLOG_OPEN_PATHS` 且 `getBlogRoot()` 为空 → `400 NO_BLOG`。
3. **业务路由** `apiRouter`。
4. 未命中：`/api/*` 返回 404 JSON；其他路径先走 `express.static(public)`，仍未命中则返回由服务端注入主题 `<link>` 与 `theme-color` 的 `public/index.html`（SPA 兜底）。

#### 白名单

| 白名单 | 匹配路径 | 生效方式 |
| --- | --- | --- |
| `AUTH_OPEN_PATHS` | `/api/health`、`/api/auth/status`、`/api/auth/login` | 正则 `^/api/auth/(status\|login)$`，**不限方法**；免登录，也不进入只读判断（路由实际只定义对应方法） |
| `PUBLIC_GET_PATHS` | `/api/appearance`、`/api/themes` | **仅 GET**；登录页渲染主题所需，免登录 |
| `NO_BLOG_OPEN_PATHS` | 上述 `AUTH_OPEN_PATHS` + `/api/settings`、`/api/appearance`、`/api/themes` 及子路径、`/api/discover` 及子路径、`/api/network`、`/api/qrcode`、`/api/auth/*` | 按路径匹配、**不限方法**；未选博客目录时仍可访问 |

除上表外，所有接口都必须通过认证。

#### 身份判定（`authState`）

| 请求来源 | 条件 | 结果 |
| --- | --- | --- |
| 本机回环 `127.0.0.1` / `::1` / `::ffff:127.0.0.1` | `web.requireAuthLocal = false`（默认） | `localBypass = true`，视为已认证，无需 Cookie |
| 本机回环 | `web.requireAuthLocal = true` | 必须携带有效 `aam_session` Cookie |
| 非回环（局域网/远程） | 携带有效 `aam_session` Cookie | 已认证（`remote = true`） |
| 非回环 | 无 Cookie、签名错误、过期或 `sessionVersion` 不匹配 | `401 UNAUTHORIZED` |

Cookie 会话细节：

- Cookie 名 `aam_session`，值形如 `base64url(payload).HMAC-SHA256`；`payload = { v: sessionVersion, sid, exp }`；签名密钥持久化在 `<DATA_DIR>/session.secret`。
- 属性：`Path=/; HttpOnly; SameSite=Strict; Max-Age=sessionDays*86400`（请求为 HTTPS 时追加 `Secure`）。
- `sessionDays` 被钳制在 1–365，默认 7 天；`web.sessionVersion` 自增（改密码或 `logout-all`）后旧会话立即失效。
- 会话活动记录保存在内存（最多跟踪 100 个 `sid`），服务重启后以首次请求时间重新计时。

#### 会话空闲超时

- 配置项 `web.idleMinutes`（默认 30 分钟，`0` 表示关闭）。
- 仅对 Cookie 会话生效：每个通过鉴权的请求先调用 `checkSessionIdle`，超时则 `dropSession` + 清除 Cookie + 返回 `401 { code: "SESSION_IDLE" }`；未超时调用 `touchSession` 刷新最近活动时间（滑动过期）。
- 无状态的回环免登录请求没有会话，不做空闲判断。
- 前端可在有用户操作时调用 `POST /api/auth/ping` 续期，并按 `idleLeftSec` 提示。

#### 只读模式（`web.readOnly`）

当 `web.readOnly = true` 时，对**非回环**来源（`!state.loopback`）拦截一切写方法（方法不在 `GET`/`HEAD`/`OPTIONS` 内，含 `POST`/`PUT`/`DELETE`），返回 `403 READ_ONLY`。

- **唯一例外**：`PUT /api/appearance` —— 外观偏好只影响当前设备显示，远程也允许保存。
- `AUTH_OPEN_PATHS` 命中的请求在进入只读判断之前已放行（如 `POST /api/auth/login`）。
- 本机回环请求不受只读模式影响。

#### 登录限流

- `POST /api/auth/login` 按 `req.socket.remoteAddress` 计数：**5 分钟窗口内最多 5 次失败**。
- 被锁定期间任意登录请求直接 `429 { code: "RATE_LIMITED", retryAfterSec }`（`retryAfterSec` 为距窗口结束的秒数）。
- 登录成功清空该 IP 失败记录；失败返回 `401 BAD_PASSWORD`（达到上限后消息变为「登录失败次数过多，已临时锁定 5 分钟」）。
- 未设置密码时返回 `400 NO_PASSWORD`，提示先在本机「设置 → Web 远程访问」中设置密码。

#### 未选博客目录（`NO_BLOG`）

`settings.blogRoot` 为空（或加载时目录校验失败被清空）视为未选择博客目录。此时除 `NO_BLOG_OPEN_PATHS` 外的所有接口返回：

```json
{ "error": "尚未选择博客目录，请先完成首次引导", "code": "NO_BLOG" }
```

### SSE 接口：`GET /api/run/stream`

- 响应头：`Content-Type: text/event-stream`、`Cache-Control: no-cache`、`Connection: keep-alive`，随后立即 `flushHeaders()`。
- 需要已认证，且受 `NO_BLOG` 校验约束（该路径不在博客目录白名单内）。
- 事件类型：

| 事件 | 载荷 | 触发时机 |
| --- | --- | --- |
| `event: snapshot` | `data` 为 `getRunStatus()` 完整 JSON（状态字段 + 最近 300 条 `logs`） | 连接建立后立即发送一次 |
| 无事件名（默认 message） | `{ "type": "log", "time": "<ISO>", "stream": "stdout" \| "stderr" \| "system", "line": "..." }` | 子进程每输出一行日志 |
| 无事件名（默认 message） | `{ "type": "status", "status": "running" \| "exited", "kind": "dev" \| "build" \| "preview", "exitCode"?: number }` | 任务启动、异常、退出 |

- 每 25 秒发送一次注释心跳 `: ping`；客户端断开后自动清理定时器并取消订阅。

```text
event: snapshot
data: {"kind":null,"status":"idle","pid":null,"startedAt":null,"endedAt":null,"exitCode":null,"command":null,"previewUrl":null,"logs":[]}

data: {"type":"status","status":"running","kind":"dev"}

data: {"type":"log","time":"2026-12-31T08:00:00.000Z","stream":"system","line":"$ npm run dev -- --port 4321 --host 127.0.0.1"}
```

## 端点明细

> 表中「请求」列：`query` 为 URL 查询参数，`body` 为 JSON 请求体字段；「备注」列给出权限、校验与特殊错误。

### 1. 健康与版本

| 方法 | 路径 | 请求 | 响应主要字段 | 备注 |
| --- | --- | --- | --- | --- |
| GET | `/api/health` | — | `{ ok: true, time }` | 免登录、免博客目录 |
| GET | `/api/app/version` | — | `{ version, description, updateSupported: false }` | 读取根目录 `package.json`；读取失败返回空字符串；需登录且已选博客目录 |

### 2. 发现与设置

| 方法 | 路径 | 请求 | 响应主要字段 | 备注 |
| --- | --- | --- | --- | --- |
| GET | `/api/discover` | query: `dir`（额外扫描根目录，可选） | `{ items, scannedAt, elapsedMs, current, recent }`；`items[]` 为 `{ path, name, score, postCount, features, mtime }` | 需登录、免博客目录；时间预算 9 秒、最多下探 3 层；自动跳过 `node_modules`、`.git`、`src` 等 |
| POST | `/api/discover/check` | body: `dir`（必填） | `{ valid, firefly, dir }` | `valid` 判断是否 Astro 博客根（有 astro 配置且存在 `src/content` 或 `content.config.*`）；`firefly` 判断是否存在 `src/config/siteConfig.ts\|js`；`dir` 为空 400；需登录、免博客目录 |
| GET | `/api/settings` | — | `{ ...公开设置, blogPaths }` | 免博客目录；不返回 `web.passwordHash` / `web.passwordSalt`，改为 `web.hasPassword` |
| PUT | `/api/settings` | body: 设置补丁（见下方字段表） | 返回 `getPublicSettings()`（不含 `blogPaths`） | `web` 中的 `passwordHash`、`passwordSalt`、`sessionVersion`、`hasPassword` 会被剥离；`blogRoot` 非合法博客目录 400；`web.enabled` 为真但无密码 400；`web.port` 非 1024–65535 整数 400；`recentBlogs` 自动维护（去重、过滤失效目录、最多 5 个） |

**公开设置字段（`GET /api/settings` 与仪表盘 `settings`）：**

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `blogRoot` | `""` | 已选博客目录绝对路径（启动时若目录已失效会被清空） |
| `port` | `4322` | 网页版本机监听端口 |
| `managePort` | `4322` | 面板端口（保留字段） |
| `previewPort` | `4321` | 本地预览 / `astro dev` 端口（`/api/run/*`、`/api/run/probe` 使用） |
| `timezoneOffset` | `"+08:00"` | frontmatter 日期读写时区偏移 |
| `editorFontSize` | `14` | 编辑器字号 |
| `autoBackupOnEdit` | `true` | 编辑/恢复/重命名前是否写入历史版本 |
| `historyLimit` | `30` | 每篇文章保留的历史版本数 |
| `recentBlogs` | `[]` | 最近使用的博客目录（最多 5 个） |
| `appearance` | `{ language: "auto", mode: "manual", theme: "dark", systemDarkTheme: "dark", systemLightTheme: "light" }` | 面板外观偏好 |
| `git` | `{ remote: "origin", branch: "main", commitTemplate: "content: {summary}" }` | Git 默认项（`commitTemplate` 由前端使用） |
| `web` | `{ enabled: false, host: "0.0.0.0", port: 4322, sessionDays: 7, sessionVersion: 1, requireAuthLocal: false, readOnly: false, idleMinutes: 30, hasPassword }` | 远程访问配置；密码哈希与盐不返回 |
| `blogPaths` | 仅 `GET /api/settings` 返回 | `{ root, content, posts, dynamic, changelog, spec, config, public, assets, scripts, astroConfig, contentConfig, packageJson }` |

### 3. 外观与主题

| 方法 | 路径 | 请求 | 响应主要字段 | 备注 |
| --- | --- | --- | --- | --- |
| GET | `/api/appearance` | — | `{ language, mode, theme, systemDarkTheme, systemLightTheme }` | 公开 GET（免登录）；免博客目录 |
| PUT | `/api/appearance` | body: `language`、`mode`、`theme`、`systemDarkTheme`、`systemLightTheme`（均可选，按字段合并） | 保存后的 appearance | **只读模式下唯一放行的写操作**；`language ∈ auto\|zh-CN\|zh-TW\|en-US`，`mode ∈ manual\|system`，主题 id 须匹配 `^[a-z0-9][a-z0-9-]{1,39}$` 且真实存在，否则 400 |
| GET | `/api/themes` | — | `{ themes: [{ id, name, nameI18n?, author, version, colorScheme, description, descriptionI18n?, preview: { bg, panel, accent, text }, source: "builtin" \| "custom", cssUrl, mtime }] }` | 公开 GET（免登录）；`cssUrl` 形如 `/theme-assets/<id>/theme.css?v=<mtime>` |
| POST | `/api/themes/duplicate` | body: `{ from = "dark", id, name? }` | **201** 新主题对象（含 `cssUrl`） | 从已有主题复制到 `<DATA_DIR>/themes/<id>`；id 非法 400、源不存在 404、与内置主题或已有自定义主题冲突 409 |
| POST | `/api/themes/import` | body: `{ dir }` | **201** 导入的主题对象（含 `cssUrl`） | 复制本地主题文件夹（须含 `theme.json` 与 `theme.css`）；缺 `dir`/非目录/清单损坏/缺 CSS 400；与内置或已有主题冲突 409 |
| POST | `/api/themes/open` | body: `{ id }` | `{ opened }`（主题目录绝对路径） | 在系统文件管理器中打开；主题不存在 404 |
| DELETE | `/api/themes/:id` | — | `{ ok: true, id, appearance }` | 仅可删除自定义主题；内置主题 400、id 非法 400、不存在 404；若当前外观引用了被删主题，自动回落到 `dark` / `light` 并写入设置 |
| GET | `/theme-assets/:id/*` | — | 主题内文件 | **不在 `/api` 下**；免登录，保证登录页主题可用。仅允许 `theme.css` 与 `assets/` 下的文件并阻止路径穿越，非法或不存在返回 404 纯文本 `Theme asset not found` |

### 4. 认证与网络

| 方法 | 路径 | 请求 | 响应主要字段 | 备注 |
| --- | --- | --- | --- | --- |
| GET | `/api/auth/status` | — | `{ authenticated, localBypass, loopback, remote, hasPassword, enabled, readOnly, requireAuthLocal, sessionDays, idleMinutes, idleLeftSec }` | 公开（免登录、免博客目录）；`idleLeftSec` 无会话或关闭空闲退出时为 `null`；`idleMinutes` 为 0 表示关闭 |
| POST | `/api/auth/ping` | — | `{ ok: true, idleMinutes, idleLeftSec }` | 需已认证但免博客目录；未认证返回 401 `UNAUTHORIZED`；用于刷新会话活跃时间 |
| POST | `/api/auth/login` | body: `{ password }` | `{ ok: true }` + `Set-Cookie: aam_session=...` | 公开；`429 RATE_LIMITED`（附 `retryAfterSec`）、`400 NO_PASSWORD`、`401 BAD_PASSWORD` |
| POST | `/api/auth/logout` | — | `{ ok: true }` + 清除 Cookie（`Max-Age=0`） | 需已认证；丢弃当前会话 |
| POST | `/api/auth/logout-all` | — | `{ ok: true }` + 清除 Cookie | 需已认证；`web.sessionVersion` 自增使所有已签发会话失效并清空内存会话记录 |
| POST | `/api/auth/password` | body: `{ currentPassword, newPassword }` | `{ ok: true }` | 需已认证；已设密码时校验 `currentPassword`，错误 400；`newPassword` 少于 8 位 400；成功后 `sessionVersion` 自增并重新签发当前会话 Cookie；**首次设置密码（本机回环）即通过此接口** |
| GET | `/api/network` | — | `{ enabled, host, port, interfaces: [{ name, address }], urls, readOnly, requireAuthLocal, sessionDays, hasPassword }` | 需登录、免博客目录；`urls` 为各局域网 IPv4 的访问地址 |
| POST | `/api/qrcode` | body: `{ text }` | `{ svg }`（SVG 字符串，宽 220，纠错等级 M） | `text` 必填且长度 ≤ 512，否则 400；需登录、免博客目录 |

### 5. 仪表盘

| 方法 | 路径 | 请求 | 响应主要字段 | 备注 |
| --- | --- | --- | --- | --- |
| GET | `/api/dashboard` | — | `{ stats, recent, git, env, backups, collections, settings }` | 汇总接口，见下方字段说明 |

- `stats`：`{ total, drafts, pinned, encrypted, missingCover, broken, words, categories: [{ name, count }], tags: [{ name, count }], latest }`（`latest` 为 `published` 最新的文章摘要）。
- `recent`：按 `updated` 排序的前 6 篇文章摘要（字段同 `/api/posts` 列表项）。
- `git`：同 `GET /api/git/status`。
- `env`：`{ node, platform, blogRoot, packageManager, astroVersion, dependenciesInstalled, collections: { posts, dynamic, changelog, spec }, deploy: { vercel, cloudflare } }`。
- `backups`：`{ count, latest, totalSize }`。
- `collections`：`{ dynamic, changelog }` 两个集合的文件数量。
- `settings`：公开设置（同 `GET /api/settings`，不含 `blogPaths`）。

### 6. 文章（posts）

| 方法 | 路径 | 请求 | 响应主要字段 | 备注 |
| --- | --- | --- | --- | --- |
| GET | `/api/posts` | query: `q`、`category`、`tag`、`draft`（`"true"` / `"false"`）、`sort`（`published-desc` 默认 / `published-asc` / `title` / `updated`） | `{ items, total }` | 列表项：`{ relPath, shortPath, dir, fileName, title, description, published, updated, tags, category, slug, draft, pinned, encrypted, image, words, size, mtime, broken }` |
| GET | `/api/posts/one` | query: `path`（相对博客根目录的 `relPath`） | `{ relPath, shortPath, dir, fileName, data, keyOrder, content, raw, stat: { size, mtime }, urls: { path, slug } }` | 路径非法 400；不存在 404；frontmatter 解析失败 422 |
| POST | `/api/posts` | body: 见下方创建字段 | **201** `{ relPath, shortPath, slug, bytes }` | `title` 必填（缺失 400）；`dir`/`fileName` 经过非法字符清洗；同名文件已存在 400 |
| PUT | `/api/posts` | body: `{ relPath, data, content }` | `{ relPath, bytes }` | 只合并 `data` 中出现的字段；`content` 省略则保留原正文；写入前重新解析自检，不一致 500（`detail: { expected, actual }`）；`autoBackupOnEdit` 开启时先写历史版本；不存在 404 |
| DELETE | `/api/posts` | body: `{ relPath, mode }`；`mode` 为 `"trash"`（默认）或 `"permanent"` | `{ relPath, mode, trashedTo? }` | 默认移入 `<DATA_DIR>/trash/<时间戳>/` 并登记 `index.json`（最多 200 条）；`permanent` 直接删除 |
| POST | `/api/posts/rename` | body: `{ relPath, newPath, keepSlug = false }` | `{ relPath, newRelPath, slug? }` | 目标已存在 400；`keepSlug=false` 时按新路径重算 `slug`；路径相同直接返回原值 |
| POST | `/api/posts/duplicate` | body: `{ relPath, newPath? }` | `{ relPath }`（副本路径） | 默认命名 `<name>-copy<ext>`；副本标题追加「（副本）」、`draft=true`、重置 `published` 与 `slug`；目标已存在 400 |
| GET | `/api/posts/history` | query: `path` | `{ items: [{ id, createdAt }] }` | 倒序；`id` 为时间戳字符串，同时用作读取/恢复的 `id` |
| GET | `/api/posts/history/one` | query: `path`, `id` | `{ raw }` | 历史文件原文；不存在 404 |
| POST | `/api/posts/history/restore` | body: `{ path, id }`（`path` 为文章 `relPath`） | `{ relPath, restored }` | 用历史原文整体覆盖当前文章；会先校验历史内容可解析；`autoBackupOnEdit` 开启时先把当前内容存入历史 |
| GET | `/api/posts/trash` | — | `{ items }`，条目 `{ relPath, shortPath, trashedAt, target }` | `target` 为回收站内绝对路径；读取前清理空目录 |
| POST | `/api/posts/trash/restore` | body: `{ target, relPath }` | `{ relPath }` | 博客内目标已存在 400；回收站文件缺失 404；`target` 越界 400 |
| POST | `/api/posts/trash/delete` | body: `{ target }` | `{ target, removed }` | 永久删除回收站内单个文件并更新索引；越界 400；不存在 404 |
| POST | `/api/posts/trash/clear` | — | `{ removed }` | 清空 `<DATA_DIR>/trash` 与索引，不影响博客目录 |

**`POST /api/posts` 请求体字段：**

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `title` | string | 必填，同时作为默认文件名 |
| `dir` | string | 可选子目录（相对 `src/content/posts`） |
| `fileName` | string | 可选，缺省取 `title`；自动追加 `.md`，非法字符替换为 `-` |
| `published` | string \| null | 省略或为空时取当前时间（按 `timezoneOffset`） |
| `description` / `image` / `category` / `slug` | string | 缺省为 `""`；`slug` 缺省由路径拼音化生成 |
| `tags` | string[] \| string | 数组或逗号分隔字符串 |
| `draft` / `pinned` | boolean | `pinned` 仅真值才写入 frontmatter |
| `lang` / `author` | string | 非空时才写入 frontmatter |
| `content` | string | Markdown 正文 |

**`PUT /api/posts` 说明：** `data` 中的 `published`/`updated` 按 `timezoneOffset` 转为日期；`updated` 为空字符串或 `null` 时删除该字段，`published` 为空时忽略；`tags` 支持数组或 `,`/`，` 分隔字符串；值为 `undefined` 的键跳过；其余键原样写入 frontmatter 并尽量保持原有键顺序。

### 7. 集合（collections）

集合固定三种：`dynamic`（说说）、`changelog`（更新日志）、`spec`（固定页面），分别对应 `src/content/dynamic`、`src/content/changelog`、`src/content/spec`。

| 方法 | 路径 | 请求 | 响应主要字段 | 备注 |
| --- | --- | --- | --- | --- |
| GET | `/api/collections` | — | `{ items: [{ key, label }] }` | `key` 为 `dynamic` / `changelog` / `spec`，`label` 按请求语言本地化 |
| GET | `/api/collections/:name` | — | `{ items }` | 条目：`{ relPath, shortPath, data, content, preview, title, words, size, mtime, broken }`；目录不存在返回空数组 |
| GET | `/api/collections/:name/one` | query: `path` | `{ relPath, shortPath, data, keyOrder, content, order, required }` | 不存在 404 |
| POST | `/api/collections/:name` | body: `{ data, content, fileName? }` | **201** `{ relPath }` | 默认文件名：`dynamic` → `YYYY-MM-DD-HHmmss.md`；`changelog` → `v<version>.md`；`spec` → `page-<时间戳>.md`；同名已存在 400 |
| PUT | `/api/collections/:name` | body: `{ relPath, data, content? }` | `{ relPath, label }` | `data` 合并到原有 frontmatter；`content` 省略则保留原正文；不存在 404 |
| DELETE | `/api/collections/:name` | query: `path`，或 body `{ relPath }` | `{ relPath }` | 直接删除文件；不存在 404 |

校验规则（`POST` / `PUT` 共用）：

- 未知集合名 400。
- `published` / `date` 为空时删除对应字段；`dynamic` 的 `published` 按 `timezoneOffset` 转为不带时区的 `YYYY-MM-DD HH:mm:ss`，其他 `published` / `date` 按 `timezoneOffset` 转为带时区日期。
- 必填字段：`dynamic` → `published`；`changelog` → `version`、`date`、`type`、`description`；`spec` → 无。缺失时 400（「字段 X 为必填项」）。
- `changelog` 的 `type` 仅允许 `feature` / `improvement` / `fix` / `removal`，否则 400。

### 8. 配置中心（configs）

| 方法 | 路径 | 请求 | 响应主要字段 | 备注 |
| --- | --- | --- | --- | --- |
| GET | `/api/configs` | — | `{ modules, files }`；`modules[]` 为 `{ file, exportName, label, desc, group, fieldCount, diagnostics }`，`files` 为可编辑文件相对路径数组 | `modules` 解析 `src/config/*.ts\|mts\|mjs\|js`（跳过 `index.ts`）中导出的顶层对象/数组字面量；`diagnostics` 为该文件语法诊断数量；`files` 直接读取 `src/config`，博客目录须存在该文件夹 |
| GET | `/api/configs/one` | query: `file`、`export`（省略则取第一个导出） | `{ file, exportName, exports, label, desc, tree, diagnostics, raw }` | `tree` 节点：`{ key, label, path, type, editable, line, sensitive, value, code, children?, items? }`；文件不存在 404、导出不存在 404、无可编辑导出 422 |
| POST | `/api/configs/value` | body: `{ file, exportName?, path, value }`，`path` 为字符串/数字数组 | 更新后的模块（同 `/api/configs/one`） | `path` 必须为数组（否则 400）；字段不存在或数组下标越界 404；写入前做语法校验，失败 422（`detail` 为诊断数组 `[{ message, line, code }]`，不写入）；写入前备份到 `<DATA_DIR>/history/config` |
| POST | `/api/configs/array/insert` | body: `{ file, exportName?, path, index, value }` | 更新后的模块 | 目标必须是数组字面量（否则 400）；`index` 缺省或越界时追加到末尾；保留数组内注释 |
| POST | `/api/configs/array/remove` | body: `{ file, exportName?, path, index }` | 更新后的模块 | `index` 越界 400；删除后保留其余元素与注释 |
| POST | `/api/configs/array/move` | body: `{ file, exportName?, path, from, to }` | 更新后的模块 | 交换两个元素位置；下标非法 400；`from === to` 时直接返回模块 |
| GET | `/api/configs/raw` | query: `file`（相对博客根目录，如 `src/config/siteConfig.ts`、`astro.config.mjs`） | `{ file, raw, diagnostics }` | 路径含 `..` 或越界 400；文件不存在 404；非 TS/JS 文件 `diagnostics` 为空数组 |
| PUT | `/api/configs/raw` | body: `{ file, raw }` | `{ file, bytes }` | TS/MJS/JS 语法校验失败 422；`.json` 解析失败 422；写入前备份；不存在 404 |

`listEditableFiles` 返回的文件：`src/config/` 下所有 `.ts/.mts/.mjs/.js`，以及博客根目录中存在的 `astro.config.mjs`、`package.json`、`vercel.json`、`wrangler.jsonc`、`_frontmatter.json`、`pagefind.yml`。修改配置均会备份到 `<DATA_DIR>/history/config`（每个文件最多保留 20 份）。

### 9. Git

| 方法 | 路径 | 请求 | 响应主要字段 | 备注 |
| --- | --- | --- | --- | --- |
| GET | `/api/git/status` | — | `{ initialized, branch, files, remotes, ahead, behind, hasUpstream, user, lastCommit }` | `files[]` 为 `{ path, oldPath, indexCode, workTreeCode, code, label, staged, untracked, conflicted }`；`remotes[]` 为 `{ name, url, type }`；`user` 为 `{ name, email }`；非仓库时 `initialized: false` 其余为空 |
| GET | `/api/git/log` | query: `limit`（1–100，默认 20） | `{ items: [{ hash, author, email, date, subject }] }` | 非仓库或命令失败返回空数组 |
| POST | `/api/git/stage` | body: `{ paths?: string[] }` | 最新 status（同 `/api/git/status`） | 省略 `paths` 等价 `git add -- .`；失败 500 |
| POST | `/api/git/unstage` | body: `{ paths?: string[] }` | 最新 status | 先 `git restore --staged`，失败回退 `git reset HEAD` |
| POST | `/api/git/commit` | body: `{ message, addAll = true, paths = [] }` | `{ committed, output, status }` | `message` 为空 400；非仓库 400；未配置 `user.name`/`user.email` 400；`addAll=true` 先 `git add -A`，否则 `paths` 非空时 `git add -- paths`；无改动时 `committed: false` |
| POST | `/api/git/push` | body: `{ remote?, branch? }` | `{ output, status }` | 缺省用当前分支与 `settings.git.remote`；无 upstream 时自动 `git push -u`；失败 500，`detail: { command, authRequired, hint }` 且顶层 `hint` 给出 SSH/HTTPS 凭据指引 |
| POST | `/api/git/pull` | body: `{ remote?, branch? }` | `{ output, status }` | 执行 `git pull --no-rebase <remote> <branch>`；失败 500，`detail: { command, hint }` |
| POST | `/api/git/init` | body: `{ remoteUrl?, branch?, userName?, userEmail? }` | 最新 status | 执行 `git init -b <branch>`，可选写入身份与远端；已是仓库 400 |
| POST | `/api/git/remote` | body: `{ name = "origin", url }` | 最新 status | 同名远端存在则 `set-url`，否则 `add`；缺 `url` 400；非仓库 400 |
| POST | `/api/git/identity` | body: `{ userName?, userEmail? }` | 最新 status | 只设置传入的字段 |
| GET | `/api/git/ssh` | — | `{ dir, keys: [{ name, path }], hasKey, suggestedCommand }` | 扫描 `~/.ssh/*.pub` |
| POST | `/api/git/credential` | body: `{ username, token, host = "github.com", protocol = "https" }` | `{ saved: true, host, protocol, username, helpers }` | 先对旧凭据执行 `git credential reject`，再 `git credential approve` 写入系统凭据管理器；未配置凭据助手时自动设置全局 `credential.helper=manager`；用户名或 Token 缺失 400；Token 不写入本工具任何配置文件 |
| POST | `/api/git/remote/ssh` | body: `{ remote = "origin" }` | `{ changed, url, ssh }` | 仅支持把 `github.com` 的 HTTPS 地址转为 `git@github.com:owner/repo.git`；已是 SSH 返回 `changed: false`；远端不存在或非 GitHub HTTPS 400 |
| GET | `/api/git/diff` | query: `file`、`staged`（字符串 `"true"` 时加 `--cached`） | `{ diff }` | 未跟踪文件返回其内容并加 `+` 前缀（最多 400 行）；非仓库 400；失败 500 |
| GET | `/api/git/repo` | — | `{ initialized }` | 判断博客目录是否 Git 仓库 |

### 10. 内容体检（validate）

| 方法 | 路径 | 请求 | 响应主要字段 | 备注 |
| --- | --- | --- | --- | --- |
| GET | `/api/validate` | — | `{ summary, issues, stats, checkedAt }` | 只读检查，不修改任何文件 |

- `summary`：`{ errors, warnings, infos, total, posts }`。
- `issues[]`：`{ level, rule, file, message }`，`level ∈ "error" \| "warn" \| "info"`。
- `rule` 取值：`frontmatter`、`title`、`published`、`description`、`image`、`tags`、`category`、`password`、`content`、`filename`、`draft`、`duplicate-title`、`duplicate-slug`、`project`、`git`。
- `stats`：同 `/api/posts` 统计结构（`getPostStats()`）。

### 11. 媒体（media）

| 方法 | 路径 | 请求 | 响应主要字段 | 备注 |
| --- | --- | --- | --- | --- |
| GET | `/api/media` | query: `scope`（`all` 默认 / `public` / `assets`） | `{ items, total, sizeLabel }`；条目 `{ relPath, name, scope, url, size, mtime, usages }` | `usages` 为文件名在 `posts`、`dynamic`、`spec` 正文中的出现次数；按 `mtime` 倒序 |
| POST | `/api/media/upload` | body: `{ fileName, dataUrl, dir? }` | **201** `{ relPath, url, markdown, size }` | `dataUrl` 须为 `data:<mime>;base64,...`；解码后 ≤ 15MB；仅允许图片扩展名（png/jpg/jpeg/webp/avif/gif/svg/ico/bmp）；默认目录 `uploads/YYYY/MM`（相对 `public/`）；重名自动追加 `-1`、`-2`… |
| DELETE | `/api/media` | body: `{ relPath, force? }` | `{ relPath, usages }` | 仅允许删除 `public/` 或 `src/assets/` 内文件（否则 400）；仍被引用且 `force !== true` 时 409；不存在 404 |
| GET | `/api/media/file` | query: `path` | 文件二进制（`sendFile`） | 仅允许 `public/` 与 `src/assets/` 下已存在的文件，否则 404 |

### 12. 打开文件夹

| 方法 | 路径 | 请求 | 响应主要字段 | 备注 |
| --- | --- | --- | --- | --- |
| POST | `/api/open-folder` | body: `{ path? }` | `{ opened }` | 省略 `path` 打开博客根目录；解析后必须位于博客根目录内，否则 400；按平台调用 `explorer.exe` / `open` / `xdg-open` |

### 13. 备份（backups）

| 方法 | 路径 | 请求 | 响应主要字段 | 备注 |
| --- | --- | --- | --- | --- |
| GET | `/api/backups` | — | `{ items, summary }` | `items[]` 为 manifest：`{ id, label, createdAt, blogRoot, items, size }`；`summary` 为 `{ count, latest, totalSize }` |
| POST | `/api/backups` | body: `{ label? }` | **201** manifest | 备份项：`src/content/posts`、`src/content/dynamic`、`src/content/changelog`、`src/content/spec`、`src/config`、`astro.config.mjs`、`package.json`、`_frontmatter.json`（不存在的项跳过）；默认标签「手动备份」；存放于 `<DATA_DIR>/backups/<id>/` |
| POST | `/api/backups/restore` | body: `{ id }` | `{ restored, preRestore }` | 恢复前自动创建一份「恢复前自动备份（id）」并返回其 manifest；备份不存在 404、缺 `manifest.json` 422 |
| DELETE | `/api/backups/:id` | — | `{ id }` | 递归删除备份目录；不存在 404 |

### 14. 本地运行（run）

| 方法 | 路径 | 请求 | 响应主要字段 | 备注 |
| --- | --- | --- | --- | --- |
| GET | `/api/run/status` | — | `{ kind, status, pid, startedAt, endedAt, exitCode, command, previewUrl, logs }` | `status ∈ idle \| running \| exited`；`logs` 为最近 300 条 `{ time, stream, line }`（内存上限 4000 行，并落盘 `<DATA_DIR>/task.log`） |
| POST | `/api/run/start` | body: `{ kind = "dev", force = false }` | 最新运行状态 | `kind ∈ dev \| build \| preview`，未知 400；已有任务在运行 400；缺 `package.json` 400；`force` 仅在严格等于 `true` 时生效且只作用于 `dev`（追加 `--force`）；`dev` 固定 `--port <previewPort> --host 127.0.0.1`，`previewUrl` 仅 `dev` 有值；命令优先直接以 Node 启动 `node_modules/astro` 入口，找不到时回退 `npm run dev`，`build`/`preview` 分别执行 `npm run build`/`npm run preview` |
| GET | `/api/run/probe` | — | `{ port, reachable, url }` | 对 `previewPort` 做 800ms TCP 探测，不启动任何进程 |
| POST | `/api/run/stop` | — | 最新运行状态 | 非运行中或缺少 PID 时 400；Windows 使用 `taskkill /PID <pid> /T /F`，其他平台向进程组/进程发 `SIGTERM` |
| POST | `/api/run/clear` | — | 最新运行状态 | 清空内存日志与 `task.log` |
| GET | `/api/run/stream` | — | SSE 事件流 | 详见上文「SSE 接口」；需已认证且已选博客目录 |

### 15. 工具

| 方法 | 路径 | 请求 | 响应主要字段 | 备注 |
| --- | --- | --- | --- | --- |
| POST | `/api/markdown` | body: `{ content }` | `{ html }` | 使用 `marked` 解析，`gfm: true`、`breaks: false` |
| GET | `/api/files` | query: `dir`（默认 `.`，相对博客根目录） | `{ dir, items: [{ name, dir, relPath }] }` | 过滤以 `.` 开头的条目，目录优先排序；越界 400 |

## 复杂请求体示例

- `POST /api/configs/value`（`path` 为数组，可定位嵌套字段与数组元素）：`{ "file": "siteConfig.ts", "exportName": "siteConfig", "path": ["navBarConfig", "links"], "value": [] }`
- `POST /api/configs/array/insert`：`{ "file": "friendsConfig.ts", "exportName": "friends", "path": [], "index": 0, "value": { "name": "A", "url": "https://a.example" } }`
- `POST /api/configs/array/remove`：`{ "file": "friendsConfig.ts", "exportName": "friends", "path": [], "index": 0 }`
- `POST /api/configs/array/move`：`{ "file": "friendsConfig.ts", "exportName": "friends", "path": [], "from": 0, "to": 2 }`
- `POST /api/git/commit`：`{ "message": "content: 更新文章", "addAll": true, "paths": [] }`；`/api/git/push` 与 `/api/git/pull`：`{ "remote": "origin", "branch": "main" }`
- `POST /api/git/init`：`{ "remoteUrl": "git@github.com:owner/repo.git", "branch": "main", "userName": "Your Name", "userEmail": "you@example.com" }`
- `POST /api/git/credential`：`{ "username": "your-github-username", "token": "ghp_xxxxxxxx", "host": "github.com", "protocol": "https" }`
- `POST /api/media/upload`：`{ "fileName": "cover.png", "dir": "uploads/2026/12", "dataUrl": "data:image/png;base64,iVBORw0KGgo..." }`
- `POST /api/run/start`：`{ "kind": "dev", "force": false }`

## 典型错误响应示例

```json
// 401 未登录 / 401 会话空闲超时 / 403 只读模式拦截远程写操作 / 400 未选择博客目录 / 429 登录限流
{ "error": "需要登录后才能访问", "code": "UNAUTHORIZED" }
{ "error": "长时间未操作，已自动退出登录，请重新登录", "code": "SESSION_IDLE" }
{ "error": "已开启只读模式，远程访问禁止修改内容", "code": "READ_ONLY" }
{ "error": "尚未选择博客目录，请先完成首次引导", "code": "NO_BLOG" }
{ "error": "登录失败次数过多，请 182 秒后再试", "code": "RATE_LIMITED", "retryAfterSec": 182 }
// 409 图片仍被引用（DELETE /api/media 且 force !== true）
{ "error": "该图片仍被 2 处内容引用，确认删除请勾选强制删除", "detail": null, "hint": null }
```

```json
// 422 配置写入前语法校验失败（detail 为 TypeScript 诊断数组）
{ "error": "修改后语法校验失败，已放弃写入", "detail": [{ "message": "'}' expected.", "line": 12, "code": 1005 }], "hint": null }
// 500 Git 推送失败（detail 与 hint 同时给出排查方向）
{ "error": "推送失败：fatal: Authentication failed ...", "detail": { "command": "git push origin main", "authRequired": true, "hint": "GitHub 已不再支持使用账号密码通过 HTTPS 推送：..." }, "hint": "GitHub 已不再支持使用账号密码通过 HTTPS 推送：..." }
```

## 调用示例

**1. 远程登录并携带 Cookie 调用（curl）**

```bash
# 登录：成功后写入 cookies.txt
curl -c cookies.txt -X POST http://192.168.1.10:4322/api/auth/login \
  -H "Content-Type: application/json" \
  -H "X-AAM-Lang: zh-CN" \
  -d '{"password":"your-password"}'

# 随后携带会话 Cookie 读取文章列表
curl -b cookies.txt "http://192.168.1.10:4322/api/posts?sort=updated"
```

**2. 本机创建文章（PowerShell）**

```powershell
$body = @{
  title   = "Hello Firefly"
  dir     = "2026"
  tags    = @("astro", "note")
  draft   = $true
  content = "# Hello"
} | ConvertTo-Json -Depth 5
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:4322/api/posts" `
  -ContentType "application/json; charset=utf-8" -Body $body
```

**3. 更新配置值（PowerShell）**

```powershell
$body = @{
  file  = "siteConfig.ts"
  path  = @("title")
  value = "My Firefly Blog"
} | ConvertTo-Json -Depth 5
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:4322/api/configs/value" `
  -ContentType "application/json; charset=utf-8" -Body $body
```

---

[数据与存储](./Data-and-Storage.md) · [架构总览](./Architecture.md) · [返回首页](./Home.md)
