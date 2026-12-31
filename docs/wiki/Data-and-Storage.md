# 数据与存储

[← 返回 Wiki 首页](./Home.md)

本页说明 Firefly Astro Manager 在磁盘上保存什么、保存在哪里、如何读写与校验。所有路径与常量均以 `server/settings.js`、`server/lib/*.js`、`server/routes/api.js` 与 `electron/main.cjs` 的实际实现为准。

## 一、两大存储域

软件只操作两类目录：

1. **应用数据目录**：面板自身的设置、历史版本、回收站、备份、主题与运行日志。
2. **被管理的 Astro 博客目录**：用户通过 `blogRoot` 选中的博客仓库，软件对其 `src/content`、`src/config`、`public` 等目录做读写。

### 1.1 应用数据目录

`server/settings.js` 默认把数据目录设为 `path.join(APP_ROOT, "data")`（`APP_ROOT` 为 `server/` 的上一级，即项目根目录）。Electron 打包/桌面运行时，主进程先调用 `setDataDir(path.join(app.getPath("userData"), "data"))`，再加载服务端模块，因此桌面版数据落在 `%APPDATA%\Firefly Astro Manager\data`；网页/源码方式运行则落在项目下的 `data/`。

`setDataDir(dir)` 会把传入目录 `path.resolve` 后重新计算并导出以下路径，同时调用 `ensureDataDirs()` 自动创建 `DATA_DIR`、`HISTORY_DIR`、`TRASH_DIR`、`BACKUP_DIR`、`THEMES_DIR`：

```text
data/                                  # 开发/网页：项目 data/；桌面版：%APPDATA%\Firefly Astro Manager\data
├─ settings.json                       # 面板设置（全部默认值与运行时字段）
├─ session.secret                      # 会话 Cookie 的 HMAC-SHA256 签名密钥（随机 32 字节 hex，首次需要时生成）
├─ task.log                            # 本地运行（dev/build/preview）子进程日志追加文件
├─ history/                            # 文章历史版本
│  ├─ <sha1(relPath) 前 16 位>/
│  │  ├─ <YYYYMMDD-HHMMSS-mmm>.md      # 每次保存/恢复前的旧文件原文
│  │  └─ path.txt                      # 该目录对应的文章相对路径
│  └─ config/                          # 配置中心写入前的原文件备份
│     └─ <文件名清洗后>.<时间戳>.bak
├─ trash/                              # 文章回收站
│  ├─ index.json                       # 清单数组
│  └─ <时间戳>/<原 shortPath>           # 被移入的文章文件
├─ backups/                            # 博客快照备份
│  └─ <时间戳>/
│     ├─ manifest.json                 # 备份清单
│     └─ ...                           # 按 BACKUP_ITEMS 复制的目录/文件
└─ themes/                             # 用户自定义主题
   └─ <theme-id>/
      ├─ theme.json                    # 主题清单，id 必须与目录名一致
      ├─ theme.css                     # 入口样式（文件名固定）
      └─ assets/                       # 可选，相对引用的图片/字体等资源
```

说明：

- 官方内置主题不在此目录，而在应用安装目录 `themes/<id>/`（`BUILTIN_THEMES_DIR = path.join(APP_ROOT, "themes")`，内置 id 为 `dark`、`light`），每个官方主题同样包含 `theme.json` 与 `theme.css`。
- `procs.js` 没有单独的运行目录：子进程以博客根目录为 `cwd` 启动，日志在内存环形缓冲（`MAX_LINES = 4000`）并追加到 `DATA_DIR/task.log`。
- 回收站清单 `trash/index.json` 是数组，每条记录字段固定为：`relPath`（博客内原相对路径）、`shortPath`（去掉 `src/content/posts/` 前缀的路径）、`trashedAt`（ISO 时间）、`target`（回收站内绝对路径）。写入时 `unshift` 并截断为最多 200 条。
- 文章历史目录名是 `crypto.createHash("sha1").update(relPath).digest("hex").slice(0, 16)`，即对**文章相对路径**（POSIX 形式）取 SHA-1 前 16 位；历史文件名来自 `timestamp()`，格式为 `YYYYMMDD-HHMMSS-mmm`。
- 配置中心备份文件名前缀会把文件名中 `[^\w.-]` 替换为 `_`，例如 `siteConfig.ts.20261230-193014-875.bak`，每个文件最多保留最近 20 份。

### 1.2 桌面端配置（由 Electron 主进程管理）

Electron 主进程还会在 `app.getPath("userData")` 下保存与面板数据无关的桌面配置：

- `desktop-config.json`：`closeAction`（`ask` / `tray` / `quit`，默认 `ask`）、`autoLaunch`（默认 `false`）、`update` 段（`autoCheck`、`interval`、`channel`、`owner`、`repo`、`token`、`proxy`、`skippedVersion`、`lastCheckAt`、`lastResult`）。
- `window-state.json`：主窗口位置与尺寸（`width`、`height`、`x`、`y`、`maximized`），缺省 1360×880。

这两个文件不经过 Express 服务，也不在 `data/` 下。详见 [桌面端与更新](./Desktop-and-Updates.md)。

### 1.3 被管理的 Astro 博客目录

`blogPaths(root = getBlogRoot())` 统一给出软件使用的博客内固定路径，返回对象包含：`root`（博客根目录）、`content`（`src/content`）、`posts`（`src/content/posts`）、`dynamic`（`src/content/dynamic`）、`changelog`（`src/content/changelog`）、`spec`（`src/content/spec`）、`config`（`src/config`）、`public`（`public`）、`assets`（`src/assets`）、`scripts`（`scripts`）、`astroConfig`（`astro.config.mjs`）、`contentConfig`（`src/content.config.ts`）、`packageJson`（`package.json`）。

```text
<blogRoot>/
├─ astro.config.mjs（或 .ts / .js / .mts）
├─ package.json
├─ src/
│  ├─ content/
│  │  ├─ posts/**/*.md                 # 文章（也识别 .mdx / .markdown）
│  │  ├─ dynamic/*.md                  # 说说
│  │  ├─ changelog/*.md                # 更新日志
│  │  └─ spec/*.md                     # 固定页面
│  ├─ content.config.ts（或 .mjs）
│  ├─ config/*.ts                      # 配置中心编辑对象
│  └─ assets/                          # 媒体扫描范围之一
└─ public/                             # 媒体扫描范围之一；上传默认落在 public/uploads/YYYY/MM
```

## 二、`settings.json` 字段

### 2.1 读写行为

- `getSettings()` 每次调用都会 `ensureDataDirs()`；文件不存在时用 `DEFAULT_SETTINGS` 写入一份并返回；存在时用 `merge(DEFAULT_SETTINGS, raw)` 做**递归对象合并**（数组与标量直接覆盖）。解析失败时返回默认值。
- 读取时还会修正：`blogRoot` 若已不是有效博客目录则重置为 `""`；`recentBlogs` 非数组重置为 `[]`；`web` / `appearance` 非对象则分别回退默认对象。
- `saveSettings(patch)` 同样先合并再校验，校验通过才整体写回 `settings.json`（2 空格缩进）。
- `GET /api/settings` 返回 `{ ...getPublicSettings(), blogPaths: blogPaths() }`。

### 2.2 字段表

| 字段路径 | 类型 | 默认值 | 含义 | 校验 / 约束 | 对外公开 |
|---|---|---|---|---|---|
| `blogRoot` | string | `""` | 被管理博客根目录绝对路径 | 保存时 `trim()`；空串允许；非空须 `path.resolve` 后通过 `isBlogRoot()`（需存在 Astro 配置与内容目录），否则 400 | 是 |
| `port` | number | `4322` | 面板自身监听端口（未开启远程访问、非 Electron 模式下使用） | 保存时无校验；`resolveListenOptions()` 用 `Number(process.env.PORT \|\| settings.port \|\| 4322)`，仅监听 `127.0.0.1` | 是 |
| `managePort` | number | `4322` | 定义在默认设置中的保留字段 | 当前代码未读取，也未提供设置项 | 是 |
| `previewPort` | number | `4321` | `astro dev` 启动端口与预览地址端口 | 保存时无服务端校验；`procs.js` 使用 `--port <previewPort> --host 127.0.0.1`，`/api/run/probe` 也探测该端口 | 是 |
| `timezoneOffset` | string | `"+08:00"` | 写入 frontmatter 日期与 `datetime-local` 互转时使用的时区偏移 | 保存时无强校验；前端输入为空时回退 `+08:00`；`formatDateTime`/`fromDateTimeInput` 按 `±HH:mm` 解析 | 是 |
| `editorFontSize` | number | `14` | 文章编辑器字号（px） | 服务端不校验；设置页输入范围 `min=12 max=20`，前端读不到时回退 14 | 是 |
| `autoBackupOnEdit` | boolean | `true` | 保存文章 / 恢复历史版本前是否自动写入历史版本 | 为 `true` 时 `updatePost()` 与 `restoreHistory()` 调用 `writeHistory()` | 是 |
| `historyLimit` | number | `30` | 每篇文章保留的历史版本份数 | 服务端按数值直接 `slice(historyLimit)` 清理；设置页输入范围 `min=5 max=200` | 是 |
| `recentBlogs` | string[] | `[]` | 最近使用的有效博客目录（最多 5 个） | 每次 `saveSettings()` 都会重算：依次加入新 `blogRoot`、旧 `blogRoot`、旧列表，`path.resolve` 去重、过滤 `isBlogRoot()`、`slice(0, 5)`，客户端传入值不会直接生效 | 是 |
| `appearance.language` | string | `"auto"` | 面板界面语言 | 仅接受 `auto` / `zh-CN` / `zh-TW` / `en-US`（`SUPPORTED_LANGUAGES`），非法值在 `saveSettings` 归一化时回退 `auto`；`PUT /api/appearance` 会直接报 400 | 是 |
| `appearance.mode` | string | `"manual"` | 主题模式：固定主题 / 跟随系统 | 仅接受 `manual` / `system`（`THEME_MODES`），非法值回退 `manual`；外观接口报 400 | 是 |
| `appearance.theme` | string | `"dark"` | 固定模式使用的主题 id | 须匹配 `THEME_ID_RE = /^[a-z0-9][a-z0-9-]{1,39}$/`；`saveSettings` 不匹配回退 `dark`；`PUT /api/appearance` 额外要求主题真实存在 | 是 |
| `appearance.systemDarkTheme` | string | `"dark"` | 跟随系统深色时使用的主题 id | 同上 | 是 |
| `appearance.systemLightTheme` | string | `"light"` | 跟随系统浅色时使用的主题 id | 同上 | 是 |
| `git.remote` | string | `"origin"` | git 默认远端名 | 保存时无校验；`git.js` 的 `push` / `pull` 在未传参时使用 | 是 |
| `git.branch` | string | `"main"` | git 默认分支名 | 保存时无校验；用于 `init` 默认分支、`push` / `pull` 回退与状态分支回退 | 是 |
| `git.commitTemplate` | string | `"content: {summary}"` | 提交信息模板（设置页可编辑，提示占位符 `{summary}`） | 保存时无校验；`git.js` 的 `commit()` 直接使用请求传入的 `message`，服务端未读取该模板做替换 | 是 |
| `web.enabled` | boolean | `false` | 是否开启 Web 远程访问 | 保存时若为真且无 `passwordHash` 则抛 400；开启后监听 `web.host:web.port` | 是 |
| `web.host` | string | `"0.0.0.0"` | 远程访问监听地址 | 无额外校验；为空时回退 `0.0.0.0` | 是 |
| `web.port` | number | `4322` | 远程访问监听端口 | 保存时必须为 1024–65535 的整数（`Number.isInteger`），否则 400；合法值会转成数字存储 | 是 |
| `web.passwordHash` | string | `""` | 访问密码哈希（scrypt，keylen 64，16 字节随机盐） | 不能经 `PUT /api/settings` 写入（该接口会剔除），只能由 `POST /api/auth/password` 生成；密码长度须 ≥ 8 | **否**（`getPublicSettings` 删除） |
| `web.passwordSalt` | string | `""` | 访问密码盐（hex） | 同上 | **否**（`getPublicSettings` 删除） |
| `web.sessionDays` | number | `7` | 登录 Cookie 有效期（天） | 签发会话时夹取到 1–365 | 是 |
| `web.sessionVersion` | number | `1` | 会话版本号，改密码或"退出所有设备"时自增，旧版本会话立即失效 | `PUT /api/settings` 会剔除该字段，只能由 `/api/auth/password` 与 `/api/auth/logout-all` 修改；仍在 `getPublicSettings()` 返回值中 | 是 |
| `web.requireAuthLocal` | boolean | `false` | 本机回环地址是否也需要登录 | 为 `false` 时 `127.0.0.1` / `::1` 免登录（`localBypass`） | 是 |
| `web.readOnly` | boolean | `false` | 只读模式 | 为 `true` 时非回环来源的写请求返回 403 `READ_ONLY`；例外：`PUT /api/appearance` 允许 | 是 |
| `web.idleMinutes` | number | `30` | 无操作自动退出时间（分钟） | `0` 表示关闭；>0 时按滑动过期判定，超时返回 401 `SESSION_IDLE` | 是 |

补充：`getPublicSettings()` 在返回的 `web` 对象上删除 `passwordHash`、`passwordSalt`，并附加一个计算字段 `hasPassword: Boolean(passwordHash)`（不落盘）。`PUT /api/settings` 会主动从请求体 `web` 中剔除 `passwordHash`、`passwordSalt`、`sessionVersion`、`hasPassword`，避免普通设置保存覆盖认证状态。

`resolveListenOptions()` 逻辑：`web.enabled` 为真时监听 `web.host || "0.0.0.0"` 与 `Number(web.port) || 4322`；否则监听 `127.0.0.1` 与 `Number(process.env.PORT || settings.port || 4322)`。Electron 主进程在未开远程访问时使用系统分配的空闲端口，不读取 `settings.port`。

## 三、博客目录约定与自动发现

### 3.1 有效博客与 Firefly 特征

- `ASTRO_CONFIG_NAMES = ["astro.config.mjs", "astro.config.ts", "astro.config.js", "astro.config.mts"]`。
- `isBlogRoot(dir)`：目录内存在任一 Astro 配置文件，并且存在 `src/content` 目录或 `src/content.config.ts` / `src/content.config.mjs` 文件。
- `isFireflyBlog(dir)`：目录内存在 `src/config/siteConfig.ts` 或 `src/config/siteConfig.js`。
- `POST /api/discover/check` 返回 `{ valid, firefly, dir }`，即这两个判定的结果。

### 3.2 `discoverBlogs({ extraDirs, maxDepth, budgetMs })`

默认参数：`extraDirs = []`、`maxDepth = 3`、`budgetMs = 9000`。流程：

1. **扫描根目录**：`extraDirs` 在前，`scanRoots()` 在后。`scanRoots()` 收集存在的用户目录（`~` 本身及 `Desktop`、`Documents`、`Projects`、`Code`、`code`、`workspace`、`dev`、`blog`、`source`、`repos`）；Windows 下再追加所有可访问盘符 `A:\`–`Z:\`；其他平台追加 `/`、`~/projects`、`~/sites`。最后用 `Set` 去重。由于 Windows 盘符根目录在列，磁盘根目录自身也会被 `scoreBlogDir` 检查一次。
2. **广度优先遍历**：队列元素为 `{ dir, depth }`，根深度 0。每轮先检查时间预算 `Date.now() - startedAt > budgetMs` 即停止；对目录取 `path.resolve(dir).toLowerCase()` 作为 visited 键去重。
3. **候选判定与提前终止**：`scoreBlogDir(dir)` 返回非空即视为博客候选，加入结果后**不再深入其子目录**；否则在 `depth < maxDepth` 时把子目录入队。
4. **排除规则**：`listSubDirs` 只取真实目录（`entry.isDirectory()`），且 `shouldSkipDir(name)` 会跳过空名、以 `.` 或 `$` 开头的目录，以及 `SKIP_DIRS` 中的目录。`SKIP_DIRS` 包括 `node_modules`、`.git`、`.astro`、`dist`、`build`、`out`、`release`、`public`、`src`、`assets`、`images`、`vendor`、`tmp`、`temp`、`logs`、`AppData`、`Windows`、`Program Files`、`Program Files (x86)`、`ProgramData`、`$Recycle.Bin`、`System Volume Information`、`Users`、`MSOCache` 等。
5. **评分**（`scoreBlogDir`）：
   - 基础分 **10**；
   - Firefly 博客（`siteConfig.ts/.js`）**+30**，feature `"Firefly"`；
   - 存在 `src/content/posts` **+10**，feature `"posts"`；
   - 存在 `src/config` **+5**（无 feature 文案）；
   - 存在 `node_modules` **+5**，feature「依赖已安装」；
   - 存在 `.git` **+3**，feature `"git"`；
   - `package.json` 的 `name + description` 匹配 `/firefly/i` **+10**；
   - `dependencies`/`devDependencies` 中有 `astro` **+2**，并加入 feature `astro <版本号去掉 ^>`；
   - 统计 `src/content/posts` 下 `.md` / `.mdx` 文件数，最多数到 **500** 个即停止，feature 为「N 篇文章」。
6. **返回结构**：每个候选 `{ path, name, score, postCount, features, mtime }`（`mtime` 为目录 `stat` 的 ISO 时间，失败为 `null`）。排序规则：`score` 降序，同分按 `name` 字典序；最终返回 `{ items, scannedAt, elapsedMs }`。接口 `GET /api/discover` 还附带 `current` 与 `recent`。

## 四、文章存储

### 4.1 位置与 frontmatter 字段

- 文章根目录固定为 `src/content/posts`，递归识别扩展名 `/\.(md|mdx|markdown)$/i`；`walk()` 默认最大深度 20，并跳过以 `.` 开头的文件/目录（`.well-known` 除外）。`src/content/posts` 不存在时接口返回 400。
- `frontmatter.js` 的 `CORE_FIELD_ORDER`（输出顺序，与 Firefly 既有文章一致），共 18 个字段：
  1. `title`（标题）
  2. `published`（发布时间）
  3. `updated`（更新时间）
  4. `description`（摘要）
  5. `image`（封面图）
  6. `tags`（标签数组）
  7. `category`（分类）
  8. `slug`（文章 slug）
  9. `draft`（是否草稿）
  10. `lang`（语言）
  11. `pinned`（是否置顶）
  12. `author`（作者）
  13. `sourceLink`（原文链接）
  14. `licenseName`（许可证名称）
  15. `licenseUrl`（许可证链接）
  16. `comment`（评论开关）
  17. `password`（文章加密密码）
  18. `passwordHint`（加密密码提示）
- `ALWAYS_WRITE = ["title", "published", "description", "image", "tags", "category", "slug"]`：即使数据里没有也会进入候选输出序列，但最终只写入值不为 `undefined` 的键。
- 未知字段顺序：先保留原文件中已有的键（`existingKeys`，即 `Object.keys(parsed.data)`），再按数据对象中剩余键的遍历顺序追加，避免破坏博客自定义元数据。
- 输出格式固定为 `---\n<key>: <value>...\n---\n\n<body>\n`，正文去除开头换行并去掉结尾空白。

### 4.2 序列化与日期

- 标量序列化：`null`/`undefined` → `''`；`Date` → `formatDateTime(value, timezoneOffset)`；布尔 → `true`/`false`；有限数字 → 字符串；字符串若已是日期形态（`YYYY-MM-DD(...)`）直接原样输出；含 `\n`/`\r` 的字符串改用 `JSON.stringify` 双引号转义（避免单引号 YAML 折叠换行）；其余按 `needsQuote()` 判断，必要时用单引号并把 `'` 转义为 `''`（空串、首尾空白、含制表符、`true/false/null/yes/no/on/off/~`、以 YAML 特殊符号开头、含 `: ` / `:#` / 尾部 `:`、纯数字形态，以及 `12:30` / `1:02` / `12:30:00` / `12:00.5` 等 YAML 1.1 六十进制数字形态均会加引号——`gray-matter` 内置 js-yaml 3 会把未加引号的 `12:30` 解析为数字 `750`）。
- 数组输出为行内形式 `[a, b]`，元素递归使用同一规则。
- `formatDateTime(date, offset = "+08:00")` 先按偏移平移，再输出 `YYYY-MM-DDTHH:mm:ss+08:00` 形式；偏移符号与 `HH:mm` 从字符串解析。无效日期返回空串。
- `fromDateTimeInput(input, offset)` 供前端 `datetime-local` 使用：已带时区的 ISO 字符串原样返回；纯日期补 `T00:00:00<offset>`；`YYYY-MM-DDTHH:mm` 补秒与偏移；`YYYY-MM-DDTHH:mm:ss` 截到秒后补偏移。
- `toPlainDateTime(input, offset)` 把输入转成不带时区的本地时间 `YYYY-MM-DD HH:mm:ss`（`dynamic` 的 `published` 使用该写法，输出为不带引号的 `published: 2026-08-18 00:22:15`）；带时区的 ISO 会按 `offset` 换算为对应墙上时间。
- `toDateTimeInput(value)` 转回本地 `YYYY-MM-DDTHH:mm:ss`。
- `updatePost()` 在写入前执行**序列化自检**：用 `stringifyPost` 生成文本后立刻 `parsePostText` 回读，与期望数据经 `normalizeForCompare()`（日期字符串与 `Date` 统一为时间戳、对象键排序、去除字符串尾部空白）比较；不一致则返回 500 `yamlSelfCheckFailed` 并附带 `expected` / `actual`，**不写入文件**。

### 4.3 slug 生成与日期字段处理

- `slugifyName(name)`：去掉 Markdown 扩展名；按 `/` 分段；每段把连续汉字块用 `pinyin-pro`（`toneType: "none", type: "array"`）转成拼音并用空格连接；整体转小写；非 `[a-z0-9-]` 字符替换为 `-`；合并连续 `-`；去掉首尾 `-`；丢弃空段后用 `/` 拼回。因此 `Linux/服务器基础.md` 会得到类似 `linux/fu-wu-qi-ji-chu` 的分段结果。
- 新建文章：`fileName` 缺省取 `title`，去掉扩展名、把 `[\\/:*?"<>|]` 替换为 `-`，为空则用 `untitled`，统一追加 `.md`；`slug` 未传时取 `slugifyName(shortPath)`。
- 更新文章：`buildData()` 合并旧数据与新数据。`published` / `updated` 经 `fromDateTimeInput` 规范化；`published` 传空值会被忽略（保留原值），`updated` 传空值会删除该字段；`tags` 支持数组或按英文/中文逗号切分，去空格去空项，缺失时默认 `[]`。其余键原样覆盖或新增。
- 新建文章字段来自 `title`、`published`（未传则当前时间格式化）、`description`、`image`、`tags`、`category`、`slug`、`draft`、可选的 `lang` / `pinned`（仅真值才写 `true`）/ `author` 以及 `content`；`title` 为空返回 400，目标文件已存在返回 400。

### 4.4 历史版本

- 写入触发点：`updatePost()` 与 `restoreHistory()` 在 `autoBackupOnEdit` 为真时，把**当前文件原文**写入历史；仅编辑保存与恢复会触发，新建、重命名、复制、删除不写历史。
- 目录：`history/<sha1(relPath).slice(0,16)>/`；文件名 `<timestamp>.md`；同时写入 `path.txt` 记录 `relPath`。
- 清理：目录内 `.md` 文件名倒序排序，保留前 `historyLimit` 个，其余删除（默认保留 30 份）。
- 列表 `listHistory(relPath)` 返回按文件名倒序的 `{ id, createdAt }`，其中两者都等于去掉 `.md` 的时间戳。
- 恢复 `restoreHistory({ relPath, id })`：先确认当前文章存在（否则 404），读取历史文件并做一次 `parsePostText` 语法校验，然后（若开启自动备份）先把当前原文再写一份历史，最后**用历史文件原文整体覆盖**当前文件，不做字段合并。`id` 经 `sanitizeRelative` 清洗，历史不存在返回 404。

### 4.5 回收站

- 删除 `DELETE /api/posts` 支持 `mode = "trash"`（默认）与 `"permanent"`。永久删除直接 `fsp.rm(abs)`。
- 移入回收站：目标为 `trash/<timestamp()>/<shortPath>`；`shortPath` 是去掉 `src/content/posts/` 前缀的文章路径，因此子目录结构会被保留。移动使用 `moveFile()`：先 `fs.rename`，遇到 `EXDEV`、`EPERM`、`EACCES`、`ENOTSUP`、`EBUSY`、`EINVAL` 时降级为复制 + 保留 mtime + 删除源文件（支持博客与数据目录跨磁盘）；移动失败会清理刚创建的空目录。成功后 `unshift` 清单记录并最多保留 200 条。
- 列表 `listTrash()` 先调用 `cleanupTrashDirs()` 递归清理回收站内不含任何文件的空目录，再返回清单。
- 恢复 `restoreTrash({ target, relPath })`：`target` 必须位于 `TRASH_DIR` 之内（`resolveTrashPath()` 阻止目录穿越），文件须存在；目标博客路径经 `resolveInside` 限制在博客根目录内，且不得已存在（否则 400）；以 `copyFile` 复制回博客后删除回收站文件，并移除清单记录。
- 永久删除单条 `deleteTrashItem({ target })`：同样校验 `target` 在回收站内，删除文件、清理空目录、从清单移除；文件与清单条目都不存在时返回 404。
- 清空 `clearTrash()`：删除 `TRASH_DIR` 下除 `index.json` 外的全部条目，并写入空数组；不影响博客目录。

### 4.6 重命名与复制

- `renamePost({ relPath, newPath, keepSlug = false })`：
  - `newPath` 经 `sanitizeRelative` 清洗，缺少 Markdown 扩展名时自动补原文件扩展名（无则 `.md`）；若未带 `src/content/posts/` 前缀，会先剥掉再相对 posts 根目录解析；目标已存在返回 400；新旧同一路径直接返回。
  - 使用 `moveFile()` 移动；`keepSlug` 为假（默认）时重新计算 `slug = slugifyName(nextShort)`，把 frontmatter 重新序列化写回（保留原字段顺序与正文，`jsonSafe` 把 `Date` 按 `timezoneOffset` 格式化）。
  - 重命名不写历史、不写回收站。
- `duplicatePost({ relPath, newPath })`：
  - 未指定 `newPath` 时，把原 `shortPath` 的扩展名前追加 `-copy`（如 `foo-copy.md`）；目标已存在返回 400。
  - 新文章标题追加全角后缀「（副本）」（原标题为空时用「未命名」），强制 `draft: true`，`published` 设为当前时间（按 `timezoneOffset`），`slug` 按新路径用 `slugifyName` 重算；正文复制，写入前自动创建父目录；不写历史。

### 4.7 列表与统计字段

`listPosts(query)` 返回的每项字段：`relPath`、`shortPath`、`dir`、`fileName`、`title`（缺失时用文件名）、`description`、`published`（ISO 或 `null`）、`updated`、`tags`、`category`、`slug`、`draft`、`pinned`、`encrypted`（是否存在 `password`）、`image`、`words`（`countWords`：去代码块/行内代码/图片/链接/HTML 标签后统计 CJK 字符与拉丁词）、`size`、`mtime`、`broken`（解析失败时的错误信息）。支持过滤 `category`、`tag`、`draft=true/false`、关键词 `q`（匹配标题/摘要/标签/分类/路径），排序 `published-desc`（默认）、`published-asc`、`title`、`updated`（按 mtime 降序）。解析失败的文章不会中断列表，而是带上 `broken` 信息。

## 五、集合存储

`collections.js` 定义三个集合，统一为 `src/content/<name>/*.md` 的 frontmatter 文件；列表递归匹配 `/\.(md|mdx|markdown)$/i`，排序按 `data.published || data.date || mtime` 的字符串降序。

| 集合 | 目录 | 默认扩展名 | 必填字段 | 字段输出顺序 `order` | 默认文件名规则 | 列表标题 `titleOf` |
|---|---|---|---|---|---|---|
| `dynamic`（说说） | `src/content/dynamic` | `.md` | `published` | `published`、`pinned`、`location` | 取 `published` 前 10 位（无则今天 `YYYY-MM-DD`），再拼当前 `HHmmss`：`<day>-<clock>.md` | 正文压缩空白后前 40 个字符，空则「（空说说）」 |
| `changelog`（更新日志） | `src/content/changelog` | `.md` | `version`、`date`、`type`、`description` | `version`、`date`、`type`、`description`、`time` | `v<version 去首 v>.md`，缺省 version 为 `0` | `version · description`（缺失用 `?` /「未填写描述」） |
| `spec`（固定页面） | `src/content/spec` | `.md` | 无 | 无 | `page-<timestamp>.md` | 文件名（`shortPath` 的 basename） |

规则与行为：

- 扩展名：列表与创建都允许传入带 `.md` / `.mdx` / `.markdown` 扩展名的 `fileName`，此时保留原扩展名；否则补集合默认 `.md`（注释明确说明固定页可使用 `.mdx` / `.markdown`）。
- 文件名校验：`fileName` 中 `[\\/:*?"<>|]` 替换为 `-`；通过 `resolveInside(dir, finalName)` 限制在集合目录内，不支持子目录；同名文件存在返回 400。
- 字段规范化 `normalizeData()`：`dynamic` 的 `published` 通过 `toPlainDateTime(value, offset)` 输出 `YYYY-MM-DD HH:mm:ss`；其余集合的 `published` 与 `date` 通过 `fromDateTimeInput(value, offset)` 规范化（空值删除该字段）；其余键直接覆盖旧值；所有 `required` 字段若为 `undefined` 或空串则返回 400。
- 集合读取 `parseCollectionText()`：对 `dynamic` 会识别原始未加引号的 `published: YYYY-MM-DD HH:mm:ss`（防止 gray-matter 将其按 UTC `Date` 解析导致回显偏移 8 小时），保留原始本地时间字符串返回前端。
- `changelog.type` 若填写，只允许 `feature`、`improvement`、`fix`、`removal` 四个值，否则 400。
- 创建用 `stringifyPost(data, content, { timezoneOffset })`；更新保留未传的正文（`content === undefined` 时用原正文），并用 `existingKeys` 维持自定义字段顺序；更新后做一次 `parsePostText(text)` 语法校验，但不写入历史、不做 YAML 自检，也不写入配置备份。
- 删除 `deleteCollectionItem()` 直接 `fsp.rm`，**不进入回收站、不写历史**。
- 列表项字段：`relPath`、`shortPath`（去掉 `src/content/<dirKey>/` 前缀）、`data`（`jsonSafe`）、`content`、`preview`（去掉 `#>*\`` 并压缩空白后最多 80 字符）、`title`、`words`、`size`、`mtime`、`broken`。读取单条 `readCollectionItem()` 额外返回 `keyOrder`、`order`、`required`。

## 六、配置中心存储

### 6.1 解析方式与可编辑导出

- 使用 TypeScript Compiler API：`ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)` 生成 AST，不做类型检查；只在文本层替换目标节点，**保留注释、import 与排版**。
- `collectExports()` 只识别**导出的 `const` 变量声明**，且初始化表达式经 `unwrap()` 去掉 `as`、`satisfies`、括号、类型断言、非空断言后，必须是**顶层对象字面量或数组字面量**（从而支持 `friendsConfig`、`devicesConfig`、`booknavConfig`、`fontsList` 等数组导出）。没有可编辑导出时返回 422 `noEditableExport`；指定 `exportName` 不存在返回 404。
- 客户端支持读取指定导出（未指定时取第一个可编辑导出），返回 `{ file, exportName, exports, label, desc, tree, diagnostics, raw }`。

### 6.2 可编辑文件与分组

`listConfigModules()` 扫描 `src/config` 目录（不存在返回 400），只取**文件**且匹配 `/\.(ts|mts|mjs|js)$/`，并**跳过 `index.ts`**；每个导出生成一条模块记录 `{ file, exportName, label, desc, group, fieldCount, diagnostics }`，按「分组 + 标签」中文本地化排序。分组由 `FILE_META` 决定（`server.configs.groups.*`，懒加载）：

| 分组 | 登记文件 |
|---|---|
| 核心 `core` | `siteConfig.ts`、`profileConfig.ts` |
| 外观 `appearance` | `navBarConfig.ts`、`footerConfig.ts`、`announcementConfig.ts`、`backgroundWallpaper.ts`、`sidebarConfig.ts`、`effectsConfig.ts`、`expressiveCodeConfig.ts`、`fontConfig.ts` |
| 功能 `feature` | `commentConfig.ts`、`analyticsConfig.ts`、`licenseConfig.ts`、`coverImageConfig.ts`、`musicConfig.ts`、`pioConfig.ts`、`displaySettingsConfig.ts`、`sponsorConfig.ts`、`mermaidConfig.ts`、`plantumlConfig.ts` |
| 内容 `content` | `friendsConfig.ts`、`dynamicConfig.ts`、`galleryConfig.ts`、`booknavConfig.ts`、`devicesConfig.ts` |
| 其他 `other` | 未在 `FILE_META` 登记的文件，label 为去扩展名的文件名，desc 为空 |

有中文标签映射（`FIELD_LABELS`）的文件为：`siteConfig.ts`（title、subtitle、site_url、description、keywords、themeColor、pageWidth、card、favicon、navbar、siteStartDate、timezone、pages、categoryBar、categoryStyle、tagStyle、foldArticle、postListLayout、post、cookieConsent、bangumi、vndb、anime、pagination、imageOptimization、lang）、`profileConfig.ts`、`navBarConfig.ts`、`announcementConfig.ts`、`footerConfig.ts`；未登记字段直接显示字段名。

`listEditableFiles()`（供源码模式选择文件）返回：`src/config/` 下所有匹配 `/\.(ts|mts|mjs|js)$/` 的文件（此列表不排除 `index.ts`），以及博客根目录中实际存在的 `astro.config.mjs`、`package.json`、`vercel.json`、`wrangler.jsonc`、`_frontmatter.json`、`pagefind.yml`。

### 6.3 AST 树节点

`buildTree()` 为每个节点输出：`key`、`label`、`path`（字段路径数组）、`type`（`string` / `number` / `boolean` / `null` / `array` / `object` / `expression`）、`editable`（值可序列化且不是 `expression`）、`line`（从 1 开始）、`sensitive`、`value`（可序列化时给出解析值）、`code`（节点源码，对象/数组超 400 字符截断并加 `…`，标量超 200 字符截断并加 `…`）；对象节点带 `children`，数组节点带 `items`（子项 `key` 为 `[index]`，`path` 中对应数字下标）。

- `isSerializable()` 允许：字符串/无插值模板字符串、数字、`true`/`false`/`null`、一元正负数字、元素全部可序列化的数组、属性全部为 `property assignment` 且可序列化的对象字面量。简写属性、标识符引用、函数调用、模板插值等都视为不可编辑。
- `SENSITIVE_KEYS = /(token|secret|password|apikey|api_key|key)$/i`（不区分大小写，按字段名结尾匹配）。服务端只在节点上打 `sensitive: true` 标记，**值仍会随树返回**；前端对敏感字段在列表预览中显示为隐藏文案，在编辑弹窗中使用 `type="password"` 输入框并可手动切换可见性。它属于展示层遮蔽，不改变服务端对博客配置文件的读取范围。

### 6.4 写入操作

| 操作 | 对应函数 | 行为 |
|---|---|---|
| 单值替换 | `updateConfigValue({ file, exportName, path, value })` | `path` 必须是数组；`resolvePath()` 沿对象属性（仅 `property assignment`）或数组下标定位节点；用 `literalToCode(value, baseIndent)` 生成字面量并替换节点源码区间。`literalToCode` 用 `JSON.stringify(value, null, "\t")`，再把合法标识符键名的双引号去掉，贴合手写 TS 风格 |
| 数组新增 | `insertConfigArrayItem({ file, exportName, path, index, value })` | 目标必须是数组字面量；`index` 合法且小于长度时插入该位置，否则追加到末尾；空数组、插中间、追加末尾三种文本拼接分别处理，并沿用子元素缩进（无子元素时用数组自身缩进 + 一个制表符） |
| 数组删除 | `removeConfigArrayItem({ file, exportName, path, index })` | 下标越界返回 400；单元素数组清空为 `[]`，删末尾保留前一个元素的结束位置，删中间裁掉当前元素到下一个元素起点 |
| 数组排序 | `moveConfigArrayItem({ file, exportName, path, from, to })` | 下标越界或非整数返回 400；`from === to` 直接返回当前模块；否则交换两个元素的源码文本区间（元素内部的注释随元素一起移动，元素之间的注释留在原位） |
| 源码读取 | `readConfigRaw(file)` | 返回 `{ file: 相对博客根目录的 POSIX 路径, raw, diagnostics }`；仅对匹配 `/\.(ts\|mts\|mjs\|js)$/` 的文件计算语法诊断 |
| 源码写入 | `writeConfigRaw(file, raw)` | TS/JS 文件用 `syntaxDiagnostics()` 校验，diagnostics 非空返回 422 并放弃写入；`.json` 文件用 `JSON.parse` 校验，失败返回 422；其他文件不做语法校验 |

- 语法校验实现：`ts.transpileModule(text, { fileName, reportDiagnostics: true, compilerOptions: { target: ESNext, module: ESNext, moduleResolution: Bundler } })`，把诊断映射为 `{ message, line, code }`。
- **写入前备份**：所有值/数组/源码写入都会先调用 `backupFile(abs, "config")`，把原文件内容复制到 `history/config/<清洗后文件名>.<timestamp>.bak`，并按前缀清理到最多保留 20 份；随后才覆盖原文件。
- 路径约束：配置读写通过 `path.basename(file)` 限制在 `src/config` 内；源码模式 `resolveRawFile(file)` 拒绝包含 `..` 的路径段，并要求解析后的绝对路径位于博客根目录之内。注意源码读写接受博客根目录内任意可读文件路径，本身不限定在 `listEditableFiles()` 清单中。

## 七、媒体资源

- **扫描范围**：`public` 与 `src/assets` 两个目录，图片扩展名 `/\.(png|jpe?g|webp|avif|gif|svg|ico|bmp)$/i`；使用 `walk()` 递归（深度上限 20，跳过点文件/目录）。`scope` 参数可为 `all`（默认）、`public`、`assets`。
- **引用计数**：`allPostText()` 读取 `src/content/posts`、`src/content/dynamic`、`src/content/spec` 下的 Markdown 文本并拼接，按图片**文件名**（basename）出现次数计数（`split(base).length - 1`）。因此引用是文件名级近似统计，不解析具体路径；`changelog` 不参与计数。
- **列表字段**：`relPath`、`name`、`scope`（`public` / `assets`）、`url`（public 为相对 public 的 `/...`，assets 为 `src/assets/...`）、`size`、`mtime`、`usages`；按 `mtime` 降序。
- **上传统计与限制**：
  - 请求体为 base64 data URL（正则 `/^data:([^;]+);base64,(.*)$/s`），非此格式返回 400；Express 全局 `express.json({ limit: "40mb" })`（为 base64 膨胀预留）。
  - 解码后的二进制大小上限 `MAX_UPLOAD = 15 * 1024 * 1024`（15MB），超出返回 400；文件名扩展名必须属于图片白名单。
  - 文件名清洗：取 basename（统一 `/` 分隔），把 `[^\w.\-\u4e00-\u9fff]` 替换为 `-` 并合并连续 `-`，空则回退 `image.png`。
  - 目标目录缺省为 `uploads/YYYY/MM`（按当前本地时间补零月份），也接受请求传入的 `dir`（去掉首尾斜杠与反斜杠）；**最终写入位置固定在 `public/` 下**。同名文件自动追加 `-1`、`-2`… 递增后缀。
  - 返回 `{ relPath, url, markdown: "![](/...)", size }`。
- **删除保护**：`deleteMedia({ relPath, force })` 解析后的绝对路径必须位于 `public/` 或 `src/assets/` 之内（按目录前缀 + 分隔符判断），否则 400；若引用计数 `usages > 0` 且未传 `force`，返回 409 并提示引用次数；强制删除后返回 `{ relPath, usages }`。
- **文件读取接口**：`GET /api/media/file?path=...` 只允许 `public/` 或 `src/assets/` 下的已存在文件，否则统一返回 404，使用 `res.sendFile(abs)` 输出。

## 八、备份与恢复

`BACKUP_ITEMS` 为固定复制清单：

```text
src/content/posts
src/content/dynamic
src/content/changelog
src/content/spec
src/config
astro.config.mjs
package.json
_frontmatter.json
```

- **创建** `createBackup(label = "手动备份")`：
  - 备份 id 为 `timestamp()`（`YYYYMMDD-HHMMSS-mmm`），目录 `backups/<id>/`。
  - 逐项检查源路径是否存在，存在则用 `fs.cp(src, dest, { recursive: true, force: true })` 复制到同名相对路径；不存在的项跳过并记录在 `items` 中。
  - 统计整个备份目录文件总字节数写入 `size`。
  - 清单 `manifest.json` 字段：`id`、`label`、`createdAt`（ISO）、`blogRoot`（备份时的博客根目录）、`items`（实际复制的相对路径数组）、`size`。
  - 返回该 manifest。
- **列表** `listBackups()`：只读取 `backups` 下含 `manifest.json` 的直接子目录，解析失败的备份跳过；按 `id` 字符串降序（即最新在前）。
- **摘要** `backupSummary()`：返回 `{ count, latest: items[0] || null, totalSize }`（`totalSize` 为各备份 `size` 之和）。
- **恢复** `restoreBackup(id)`：
  1. 备份目录必须存在（否则 404），且必须有 `manifest.json`（否则 422）。
  2. **恢复前自动再备份当前状态**：调用 `createBackup("恢复前自动备份（<id>）")`，结果作为 `preRestore` 返回。
  3. 遍历 manifest 的 `items`：备份内对应路径存在时，先 `fsp.rm(dest, { recursive: true, force: true })` 删除博客当前对应目录/文件，再 `fs.cp` 覆盖恢复；返回 `{ restored, preRestore }`。
- **删除** `deleteBackup(id)`：备份目录存在则递归删除并返回 `{ id }`，否则 404。

## 九、Git 集成存储

`server/lib/git.js` 全部通过 `child_process.spawn("git", args, { cwd: getBlogRoot(), windowsHide: true })` 调用本机 `git`，不引入第三方 git 库。

- **环境变量策略**：继承 `process.env`，强制附加：
  - `GIT_TERMINAL_PROMPT=0`：禁止终端交互提示，避免子进程卡死；
  - `GCM_INTERACTIVE=auto`：保留 Git Credential Manager 的交互/弹窗能力（代码明确不设置 `GIT_ASKPASS`）；
  - `LANG=C`、`LC_ALL=C`：让输出稳定为英文，便于解析与错误识别。
- **超时与返回**：默认超时 120000 ms；`isRepo` 的 `rev-parse`、`symbolic-ref`、`credential.helper` 查询为 15000 ms，`rev-list` 与 `git log` 为 20000 ms，`credential reject/approve` 为 20000 ms，`push` / `pull` 为 300000 ms；超时会 `kill` 子进程并在 stderr 追加超时提示。统一返回 `{ code, stdout, stderr, command: "git ..." }`，失败时 `ensureOk()` 抛出携带 `command` 的 500 错误。
- **状态解析**：`status --porcelain=v1 -uall` 解析为 `{ path, oldPath（重命名时的原路径）, indexCode, workTreeCode, code, label, staged, untracked, conflicted }`；`code` 优先取暂存区状态，特殊处理 `?`（未跟踪）与 `!`（忽略）。`rev-list --left-right --count @{u}...HEAD` 计算 `behind` / `ahead`，失败则 `hasUpstream: false`。
- **分支回退**：`rev-parse --abbrev-ref HEAD` 失败或结果为 `HEAD`（空仓库/游离 HEAD）时改用 `symbolic-ref --short HEAD`，仍无则回退 `settings.git.branch || "main"`。
- **写操作**：`stage` 使用 `git add -- <paths>`（无路径则 `.`）；`unstage` 先 `git restore --staged`，失败再 `git reset HEAD`；`commit` 要求提交信息非空、仓库已初始化、`user.name` 与 `user.email` 均非空，`addAll` 为真时 `git add -A`，否则按 `paths` 精选，输出含 `nothing to commit` 时不报错而是返回 `committed: false`；`push` 在无上游时自动 `-u`，`pull` 使用 `--no-rebase <remote> <branch>`。
- **远端与身份**：`init({ remoteUrl, branch, userName, userEmail })` 用 `git init -b <branch>` 可选设置身份与 `remote add`；`setRemote({ name = "origin", url })` 已存在则 `remote set-url`，不存在则 `remote add`；`setIdentity` 写 `git config user.name / user.email`（写入博客仓库本地配置）。
- **凭证保存（不落应用配置文件）**：`saveCredential({ username, token, host = "github.com", protocol = "https" })`：
  1. 读取 `git config --get-all credential.helper`；若为空，执行 `git config --global credential.helper manager` 补上 Git 自带管理器；
  2. 先用 `git credential reject`（stdin 传 `protocol=... host=...\n\n` 与带 `username` 的版本）清除该 host 下可能残留的旧凭据；
  3. 再通过 `git credential approve` 的 **stdin** 提交 `protocol=... host=... username=... password=<token>\n\n`，由系统凭据管理器持久化；
  4. Token 仅存在于该次 stdin，不写入 `settings.json`、`desktop-config.json` 或任何本软件文件，返回值也不含 token。用户名或 Token 为空返回 400；`approve` 非零返回 500。
- **SSH**：`sshKeyInfo()` 读取 `~/.ssh` 目录，筛选扩展名为 `.pub` 的文件，返回 `{ dir, keys: [{ name, path }], hasKey, suggestedCommand: 'ssh-keygen -t ed25519 -C "your_email@example.com"' }`（不读取私钥内容）。`switchRemoteToSsh({ remote = "origin" })` 读取 `remote get-url`：已是 `git@` 或 `ssh://` 则返回 `changed: false`；否则仅支持转换 `github.com` 的 HTTPS 地址（兼容 `https://user@github.com/owner/repo(.git)`）为 `git@github.com:owner/repo.git`，再 `remote set-url` 写回，非 GitHub 地址返回 400。
- **认证失败识别**：`authHint()` 根据 stdout/stderr 匹配：
  - `/Permission denied \(publickey\)|Host key verification failed/i` → SSH 认证失败提示（检查 `~/.ssh/*.pub` 或生成密钥）；
  - `/Password authentication is not supported|Authentication failed|Invalid username or token|Support for password authentication was removed|could not read Username|terminal prompts disabled|Repository not found|HTTP Basic: Access denied|403/i` → HTTPS 认证提示（改用 Personal Access Token 或切换 SSH）。
  - `push` 失败时返回 `detail.authRequired` 与 `hint`；`pull` 失败时附带 `hint`。
- **diff**：`git diff --no-color`，可选 `--cached` 与 `-- <file>`；当指定文件且 diff 输出为空时，若该文件未被跟踪（`ls-files --error-unmatch` 失败），直接读取文件内容并把最多前 400 行每行加 `+` 前缀返回。
- **提交信息模板**：`settings.git.commitTemplate` 由设置页维护，`git.js` 不读取它；提交文字由调用方传入 `commit()`。

## 十、内容体检规则

`validateBlog()` 遍历全部文章并做项目级检查，问题项结构为 `{ level, rule, file, message, ...extra }`，返回 `{ summary: { errors, warnings, infos, total, posts }, issues, stats, checkedAt }`。逐条规则如下：

| 级别 | rule | 触发条件 | 说明 |
|---|---|---|---|
| error | `frontmatter` | gray-matter 解析该文章失败（`post.broken`） | 报告解析错误并跳过该篇其余检查 |
| error | `title` | 缺少 `data.title` | 缺少 title 字段 |
| error | `published` | 缺少 `data.published` | 缺少 published 字段 |
| error | `published` | `new Date(data.published)` 非法（`NaN`） | 报告非法日期值 |
| info | `published` | `published` 时间晚于 `Date.now() + 86400000` | 发布时间在未来（含 1 天宽限），消息带 `YYYY-MM-DD` |
| info | `published` | `published` 不是 `Date` 实例且不符合 `/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z\|[+-]\d{2}:\d{2})$/` | 建议使用带时区的完整时间格式 |
| warn | `description` | 缺少 `data.description` | 列表页简介会为空 |
| warn | `image` | 缺少 `data.image` | 缺少封面 |
| warn | `image` | `image` 是本地引用（非 `http(s)://`、非 `//`、非 `data:`）且在 `public` + `src/assets` 全部文件中找不到以其去掉开头 `/` 后结尾的文件 | 本地封面图不存在 |
| info | `tags` | `tags` 不是数组或长度为 0 | 没有标签 |
| warn | `tags` | `tags` 中存在重复项 | 列出重复标签集合 |
| info | `category` | 缺少 `data.category` | 未设置分类 |
| info | `password` | 有 `password` 但没有 `passwordHint` | 加密文章建议填写提示文案 |
| warn | `content` | 正文 `content.trim()` 为空 | 正文为空 |
| error | `content` | 文件 `size === 0` | 文件大小为 0 |
| info | `filename` | 文件名（basename）含任意空白字符 | 建议用短横线避免 URL 转义 |
| info | `draft` | `post.draft === true` | 草稿在生成构建时不会输出 |
| warn | `duplicate-title` | 多篇文章的 `title.trim()` 相同 | 对每个涉及文件各报一条 |
| warn | `duplicate-slug` | 多篇文章的 `slug` 相同 | 对每个涉及文件各报一条 |
| error | `project` | 博客根目录缺少 `astro.config.mjs`（`paths.astroConfig`） | 缺少 Astro 配置文件 |
| error | `project` | 缺少 `src/content.config.ts`（`paths.contentConfig`） | 缺少内容集合定义 |
| warn | `project` | 缺少 `node_modules` 目录 | 尚未安装依赖 |
| warn | `project` | 缺少 `.gitignore` | 容易把 `dist` / `node_modules` 提交进仓库 |
| warn | `project` | `.gitignore` 文本不包含 `node_modules` 或不包含 `dist` | 每个缺失规则一条 |
| info | `git` | `isRepo()` 为假 | 博客目录尚未初始化 git 仓库 |

说明：项目级检查对配置文件名的判断是固定路径（`astro.config.mjs` 与 `src/content.config.ts`），与自动发现支持的 `.ts/.js/.mts` 及 `.mjs` 不完全一致；本地图片查找使用结束匹配（`file.endsWith(ref)`），不是严格路径解析。

## 十一、本地运行数据

`server/lib/procs.js` 管理 `dev` / `build` / `preview` 单个任务（同一时刻只允许一个 `status === "running"` 的任务）。

- **前置条件**：启动前要求博客根目录存在 `package.json`，否则 400；已有任务在运行时返回 400。
- **命令解析** `resolveCommand(kind, { force })`：
  - `dev`：优先使用博客自带的 `node_modules/astro/bin/astro.mjs`（其次 `node_modules/astro/astro.js`）时，以 Node 可执行文件运行 `[astroBin, "dev", "--port", previewPort, "--host", "127.0.0.1", ("--force")?]`，`shell: false`，显示命令为 `node <相对路径> dev ...`。Node 可执行文件选择：优先 `process.env.npm_node_execpath`（存在时），否则 `process.execPath`；若运行在 Electron 中（`process.versions.electron`），子进程环境会设置 `ELECTRON_RUN_AS_NODE=1` 复用自身作为 Node。找不到本地 astro 时回退 `npm run dev -- --port <previewPort> --host 127.0.0.1 [--force]`，`shell: true`。
  - `build`：`npm run build`（`shell: true`）。
  - `preview`：`npm run preview`（`shell: true`）。
  - 子进程环境额外设置 `FORCE_COLOR=0`、`NO_COLOR=1`，`cwd` 固定为博客根目录，`windowsHide: true`。
  - `force` 仅 `dev` 支持，追加 `--force`。
- **状态字段**（`getRunStatus()` 返回状态快照 + `logs`）：`kind`（`dev`/`build`/`preview`/`null`）、`status`（`idle` / `running` / `exited`）、`pid`、`startedAt`、`endedAt`、`exitCode`、`command`（显示用命令串）、`previewUrl`（仅 `dev` 为 `http://127.0.0.1:<previewPort>/`，其余 `null`）；`logs` 只返回最近 300 条（内存缓冲上限为 4000 行）。
- **日志**：首行写入 `$ <display>`（stream 为 `system`）。子进程 stdout/stderr 按行切分（去掉 `\r`、过滤空行），每条 `{ time: ISO, stream, line }` 推入内存并广播；同时以 `[stdout] <line>\n` / `[stderr] <line>\n` / `[system] <line>\n` 追加到 `DATA_DIR/task.log`（追加失败不影响主流程）。`POST /api/run/clear` 清空内存日志并截断 `task.log`。
- **SSE 事件**（`GET /api/run/stream`）：响应头 `Content-Type: text/event-stream`、`Cache-Control: no-cache`、`Connection: keep-alive`，立即 `flushHeaders()` 并先发送:
  - `event: snapshot`：`data: <getRunStatus() 的 JSON>`；
  - 之后每条广播事件以默认 message 事件发送 `data: { "type": "log", "time": ..., "stream": ..., "line": ... }` 或 `data: { "type": "status", "status": ..., "kind": ..., "exitCode"?: ... }`；
  - 每 25000 ms 发送注释行 `: ping`；客户端断开时清理定时器并取消订阅。
  - 广播订阅为进程内 `Set`，事件类型实际为 `log` 与 `status`（启动、异常退出、正常退出都会推送 status）。
- **停止**：`stopTask()` 仅在 `running` 且有 `pid` 时可用。Windows 执行 `taskkill /PID <pid> /T /F` 结束进程树；其他平台先尝试 `process.kill(-pid, "SIGTERM")`（进程组），失败则 `process.kill(pid, "SIGTERM")`。应用退出时 `killTaskIfRunning()` 做同样的强制清理并重置状态。
- **端口探测**：`GET /api/run/probe` 读取 `settings.previewPort`，用 `net.connect` 800 ms 超时探测 `127.0.0.1:<port>` 是否可连接，返回 `{ port, reachable, url }`。

## 十二、安全与边界

- **路径越界防护**：
  - `fsx.resolveInside(root, relPath)`：`path.resolve(root, relPath)` 后要求等于根目录或位于 `root + path.sep` 之下，否则 400；文章读写、回收站恢复、媒体上传与删除都依赖它。
  - `sanitizeRelative()`：反斜杠转正斜杠、去掉开头 `/`，拒绝任一段为 `.` 或 `..`，否则 400；用于所有文章/集合的 `relPath` 与历史版本 `id`。
  - 回收站 `resolveTrashPath(target)` 要求绝对路径严格位于 `TRASH_DIR` 内（不等于目录本身）。
  - 配置源码 `resolveRawFile()` 拒绝含 `..` 的路径段，并要求位于博客根目录内；对象/数组编辑使用 `path.basename(file)` 限制在 `src/config`。
  - 媒体删除与 `GET /api/media/file` 只允许 `public/` 或 `src/assets/` 下的路径（目录前缀 + 分隔符判断）。
  - `/api/files` 与 `/api/open-folder` 使用 `startsWith(path.resolve(root))` 校验博客根目录前缀；`/api/open-folder` 仅打开目录，不返回文件内容。
  - 上述校验均为基于 `path.resolve` 的**词法路径校验**，不会 `realpath` 解析符号链接；`walk()` 依赖 `Dirent`，不会把符号链接当作文件或目录递归进入。
- **主题资源白名单**：`resolveThemeAsset(id, relPath)` 先校验主题 id 匹配 `THEME_ID_RE` 并找到主题目录；只允许 `theme.css` 或 `assets/` 前缀的路径，解析后必须位于主题目录内且必须是普通文件，否则返回 `null`（`/theme-assets/:id/*` 响应 404）。`/theme-assets/*` 在认证中间件之前注册，公开可读，登录页与主界面都能加载主题样式；主题的复制、导入、删除、打开目录等写操作则经过 `/api` 认证。
- **认证与凭据字段**：
  - 访问密码只保存 scrypt 哈希与盐（`hashPassword` 用 16 字节随机盐、keylen 64），`getPublicSettings()` 删除 `passwordHash`、`passwordSalt`，`PUT /api/settings` 剔除密码哈希、盐、`sessionVersion`、`hasPassword`，防止普通设置保存覆盖认证状态。
  - 会话 Cookie `aam_session` 使用 HMAC-SHA256 签名，载荷含 `v`（`sessionVersion`）、`sid`、`exp`，属性 `HttpOnly; SameSite=Strict; Path=/; Max-Age=<sessionDays*86400>`，请求为 HTTPS 时追加 `Secure`；签名密钥保存在 `data/session.secret`（长度不足 32 的旧值会重新生成；写盘失败退化为进程内临时密钥）。
  - 登录失败按 IP 限流：5 分钟窗口内最多 5 次；会话活动记录保存在内存（最多追踪 100 个会话）；`sessionVersion` 不一致的旧会话直接失效。
  - Git Token 不进入任何应用配置文件，只通过 `git credential approve` 的 stdin 交给系统凭据管理器；命令封装不把 token 拼进参数，保留了 `GIT_TERMINAL_PROMPT=0` 防止阻塞，同时靠 `GCM_INTERACTIVE=auto` 允许凭据管理器弹窗。
  - 桌面端 `desktop-config.json` 的 `update.token` 属于桌面更新配置，由 Electron 主进程读写，详见桌面更新文档。
- **接口访问边界**：
  - `/api` 认证中间件：除 `/api/health`、`/api/auth/status`、`/api/auth/login` 以及公开 GET（`/api/appearance`、`/api/themes`）外均需认证；回环地址在未开启 `requireAuthLocal` 时免登录；只读模式下非回环写请求（除 `PUT /api/appearance`）返回 403；空闲超时返回 401 `SESSION_IDLE` 并清除 Cookie。
  - 未选择博客目录时，除健康检查、设置、外观、主题、发现、网络、二维码与认证接口外，统一返回 400 `NO_BLOG`。
  - 媒体上传只接受 base64 data URL 且扩展名必须为图片；单张 15MB、请求体 40MB，超限直接拒绝。
  - 响应统一设置 `Cache-Control: no-store`；错误响应只返回 `error`、`detail` 与 `hint`，不主动输出密钥类字段；`request` 日志（`[API ERROR]`）仅记录 5xx 错误对象。

## 相关页面

- [API 参考](./API-Reference.md)
- [主题与多语言](./Themes-and-i18n.md)
- [桌面端与更新](./Desktop-and-Updates.md)
- [返回首页](./Home.md)
