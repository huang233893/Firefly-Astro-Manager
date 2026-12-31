# 主题与多语言

[← 返回 Wiki 首页](./Home.md)

Firefly Astro Manager 把**视觉主题**与**界面语言**都做成独立于业务逻辑的可配置层：主题是 `themes/` 或 `data/themes/` 下的独立文件，语言是 `public/locales/` 下的扁平 JSON 语言包。本文是主题作者与多语言贡献者的完整参考。

---

# 第一部分：主题系统

## 1. 设计原则

1. **主题与功能分离**：`public/css/app.css` 只负责布局、组件结构与响应式，所有颜色、边框、阴影、圆角、字体等视觉值统一写成 `var(--token)`。
2. **官方主题独立**：内置 `dark`（默认暗色）与 `light`（官方浅色），固定 id 不可删除、不可被同名自定义主题覆盖。
3. **用户主题独立存放**：自定义主题放在数据目录的 `themes/<id>/` 下，不修改程序目录，升级软件不丢失。
4. **无脚本执行**：主题只能提供 `theme.css` 与 `assets/` 静态资源，服务端不解析、不执行主题中的任何脚本。
5. **无闪烁首屏**：服务端在返回 `index.html` 时按当前外观设置注入主题 `<link>` 与 `theme-color`；前端加载后再接管切换。

## 2. 目录结构

```text
themes/                          # 官方内置主题（随仓库/安装包分发）
├─ dark/
│  ├─ theme.json                 # 主题清单
│  └─ theme.css                  # 完整令牌模板（带中文注释）
└─ light/
   ├─ theme.json
   └─ theme.css

data/themes/                     # 用户自定义主题
└─ my-theme/
   ├─ theme.json                 # 必须存在，id 必须等于目录名
   ├─ theme.css                  # 入口文件，文件名固定
   └─ assets/                    # 可选：图片、字体、背景等
      └─ bg.png
```

桌面安装版的数据目录位于 `%APPDATA%\Firefly Astro Manager\data\themes\`；网页/开发模式位于项目根目录 `data/themes/`。

## 3. `theme.json` 清单规范

服务端 `server/lib/themes.js` 的 `normalizeManifest()` 负责校验与归一化：

| 字段 | 必填 | 类型 | 校验 / 默认值 | 说明 |
|---|---|---|---|---|
| `id` | 是 | string | `^[a-z0-9][a-z0-9-]{1,39}$`；自定义主题目录名必须与 id 一致 | 主题唯一标识（2–40 位小写字母、数字、连字符） |
| `name` | 是 | string / 多语言对象 | 按 `zh-CN → en-US → zh-TW → 任意非空` 取值，截断 80 字符，缺省回退 `id` | 主题显示名 |
| `nameI18n` | 否 | `{ [locale]: string }` | 每个值去空白、截断 200 字符，过滤空值 | 外观页按当前界面语言优先显示 |
| `author` | 否 | string | 缺省 `"Unknown"`，截断 80 字符 | 作者 |
| `version` | 否 | string | 缺省 `"1.0.0"`，截断 32 字符 | 主题版本 |
| `colorScheme` | 是 | `"dark"` \| `"light"` | 其他值判定主题无效 | 写入 CSS `color-scheme`，并用于「跟随系统」槽位提示 |
| `description` | 否 | string / 多语言对象 | 同 name 规则，截断 400 字符 | 简介 |
| `descriptionI18n` | 否 | `{ [locale]: string }` | 同 nameI18n | 多语言简介 |
| `preview` | 推荐 | object | 缺失字段回退默认 `{ bg:"#0a0c11", panel:"#11141b", accent:"#5aa9ff", text:"#e6e9f0" }` | 主题卡片缩略色；`bg` 同时用于浏览器 `theme-color` 与 Electron 窗口底色 |

**完整示例（`themes/dark/theme.json`）**

```json
{
  "id": "dark",
  "name": "暗色",
  "nameI18n": {
    "en-US": "Dark",
    "zh-TW": "暗色"
  },
  "author": "Supermini233",
  "version": "1.0.0",
  "colorScheme": "dark",
  "description": "面板默认暗色主题，与原有界面保持一致",
  "descriptionI18n": {
    "en-US": "Default dark theme, matching the original interface",
    "zh-TW": "面板預設暗色主題，與原有介面保持一致"
  },
  "preview": {
    "bg": "#0a0c11",
    "panel": "#11141b",
    "accent": "#5aa9ff",
    "text": "#e6e9f0"
  }
}
```

**校验与容错行为**

- 缺少 `theme.json` 或 `theme.css`、JSON 解析失败、`id` 非法、`colorScheme` 非 `dark/light`：该主题被判定无效。
- 官方主题无效会记录错误日志并跳过；`data/themes/` 下的损坏主题被静默忽略，不影响面板启动与其它主题。
- 目录名以 `.` 开头的目录会被忽略；与官方主题同名的自定义目录不会被重复列出。
- 排序规则：官方主题在前（`dark`、`light`），自定义主题按 id 字典序。

## 4. `theme.css` 令牌参考

主题样式在 `public/css/app.css` 之后加载，因此：

- 在 `:root` 中覆盖令牌值即可整体换肤；
- 可在文件末尾追加任意 CSS 规则覆盖组件样式（类名以 `public/css/app.css` 为准）；
- 主题内相对路径资源（如 `url(assets/bg.png)`）会按 `/theme-assets/<id>/assets/bg.png` 正确解析；
- `app.css` 中的半透明派生色使用 `color-mix(in srgb, var(--token) N%, transparent)`，改核心色即可自动联动。

> 自定义主题**建议**完整定义下列 97 个令牌（可直接复制 `themes/dark` 或 `themes/light` 作为模板）；漏定义某个令牌时，依赖该令牌的组件会失去对应样式。

### 4.1 页面与表面（35 项）

| 令牌 | 暗色默认值 | 用途 |
|---|---|---|
| `--bg` | `#0a0c11` | 页面底层背景 |
| `--sidebar-bg` | `linear-gradient(180deg, #0e1117, #0b0e14)` | 侧边栏背景 |
| `--topbar-bg` | `rgba(14, 17, 23, 0.9)` | 顶栏背景 |
| `--topbar-bg-mobile` | `rgba(10, 12, 17, 0.94)` | 移动端吸顶栏背景 |
| `--overlay-bg` | `rgba(4, 6, 10, 0.72)` | 遮罩 / 弹窗背景 |
| `--overlay-bg-soft` | `rgba(4, 6, 10, 0.6)` | 轻遮罩 |
| `--panel` | `#11141b` | 卡片 / 面板主背景 |
| `--panel-2` | `#161a23` | 次级面板 |
| `--panel-3` | `#1c2130` | 三级面板 / 嵌套块 |
| `--stat-bg` | `linear-gradient(160deg, #141924, #10131a)` | 仪表盘统计块背景 |
| `--input-bg` | `#0d1118` | 输入框背景 |
| `--button-bg` | `#182030` | 按钮背景 |
| `--button-bg-hover` | `#1e2839` | 按钮悬停背景 |
| `--button-ghost-hover` | `#161d29` | 幽灵按钮悬停背景 |
| `--chip-bg` | `#131822` | 顶栏 chip 背景 |
| `--badge-bg` | `#151b26` | 徽标背景 |
| `--row-hover` | `#151a24` | 列表行悬停 |
| `--row-hover-alt` | `#161c27` | 列表行交替悬停 |
| `--subtle-bg` | `#141a24` | 弱强调背景块 |
| `--table-head-bg` | `#12161f` | 表头背景 |
| `--code-bg` | `#0b0f16` | 行内代码 / 代码块背景 |
| `--console-bg` | `#05070a` | 运行日志控制台背景 |
| `--editor-bg` | `#0c1017` | 文章 / 源码编辑器背景 |
| `--preview-panel-bg` | `#0f131b` | Markdown 预览面板背景 |
| `--preview-bg` | `#ffffff` | Markdown 预览正文白底 |
| `--qr-bg` | `#ffffff` | 二维码底色 |
| `--media-base` | `#0b0f15` | 图片卡片棋盘底色 |
| `--media-check` | `#12161f` | 图片透明棋盘格交替色 |
| `--toast-bg` | `#1a2130` | 提示条背景 |
| `--progress-track` | `#1a2130` | 进度条轨道 |
| `--chip-tag-bg` | `#1d2738` | 标签 chip 背景 |
| `--chip-tag-border` | `#2c3a50` | 标签 chip 边框 |
| `--badge-dot-bg` | `#23324a` | 侧栏导航数字徽标背景 |
| `--friend-avatar-bg` | `#1b2331` | 友链头像占位背景 |
| `--warn-panel-bg` | `rgba(38, 28, 14, 0.97)` | 警告浮层背景 |

### 4.2 边框（5 项）

| 令牌 | 暗色默认值 | 用途 |
|---|---|---|
| `--line` | `#242a38` | 主边框 |
| `--line-soft` | `#1c212d` | 弱分隔线 |
| `--line-strong` | `#33405a` | 强调边框 |
| `--line-dashed` | `#232a38` | 虚线边框 |
| `--hint-border` | `#2b3549` | 提示框边框 |

### 4.3 文字（17 项）

| 令牌 | 暗色默认值 | 用途 |
|---|---|---|
| `--text` | `#e6e9f0` | 主文字 |
| `--text-dim` | `#9aa3b5` | 次要文字 |
| `--text-faint` | `#6b7488` | 弱化文字 / 占位 |
| `--text-accent` | `#cfe6ff` | 强调文字 |
| `--text-accent-2` | `#a9c8ee` | 次级强调文字 |
| `--text-link` | `#bcd4f5` | 链接文字 |
| `--chip-tag-muted` | `#7f8da3` | 标签弱文字 |
| `--hint-text` | `#9fb6d4` | 提示文字 |
| `--on-accent` | `#071018` | 强调色上的文字 |
| `--on-primary` | `#ffffff` | 主按钮上的文字 |
| `--console-text` | `#b9c6d8` | 控制台普通输出 |
| `--console-time` | `#435061` | 控制台时间戳 |
| `--console-system` | `#7fd8b0` | 控制台系统消息 |
| `--console-stderr` | `#ff9d9d` | 控制台标准错误 |
| `--diff-add-text` | `#a6f0cf` | Git diff 新增文字 |
| `--diff-del-text` | `#ffb3b3` | Git diff 删除文字 |
| `--diff-meta` | `#6d84a8` | Git diff 元信息 |

### 4.4 品牌与状态（16 项）

| 令牌 | 暗色默认值 | 用途 |
|---|---|---|
| `--accent` | `#5aa9ff` | 主题主强调色 |
| `--accent-2` | `#49d3a1` | 辅助强调色 |
| `--accent-gradient-end` | `#7b6bff` | 强调渐变终点色 |
| `--success-text` | `#8ff0c5` | 成功文字 |
| `--warn` | `#ffb454` | 警告色 |
| `--warn-text` | `#ffd08f` | 警告文字 |
| `--warn-text-strong` | `#ffce90` | 强警告文字 |
| `--warn-text-idle` | `#ffcf8a` | 空闲提示文字 |
| `--danger` | `#ff6b6b` | 危险色 |
| `--danger-text` | `#ff9d9d` | 危险文字 |
| `--danger-text-strong` | `#ffb0b0` | 强危险文字 |
| `--info-text` | `#9dc4ff` | 信息文字 |
| `--stat-accent` | `#8fc7ff` | 统计块强调色 |
| `--stat-green` | `#7ee2b8` | 统计块绿色（正常） |
| `--stat-warn` | `#ffcb7a` | 统计块黄色 |
| `--stat-red` | `#ff9a9a` | 统计块红色 |

### 4.5 按钮与进度（9 项）

| 令牌 | 暗色默认值 | 用途 |
|---|---|---|
| `--primary-btn-start` | `#2f7fe0` | 主按钮渐变起点 |
| `--primary-btn-end` | `#3c9bff` | 主按钮渐变终点 |
| `--primary-btn-border` | `#4a9bff` | 主按钮边框 |
| `--primary-btn-hover-start` | `#3a8cf0` | 主按钮悬停渐变起点 |
| `--primary-btn-hover-end` | `#54a9ff` | 主按钮悬停渐变终点 |
| `--update-progress-start` | `#3f8cff` | 更新进度条起点 |
| `--update-progress-end` | `#7ee2b8` | 更新进度条终点 |
| `--bar-gradient-start` | `#3c8cf5` | 通用进度条渐变起点 |
| `--bar-gradient-end` | `#5fd3ff` | 通用进度条渐变终点 |

### 4.6 滚动条与阴影（8 项）

| 令牌 | 暗色默认值 | 用途 |
|---|---|---|
| `--scrollbar-thumb` | `#2a3142` | 滚动条滑块 |
| `--scrollbar-thumb-hover` | `#37405a` | 滚动条滑块悬停 |
| `--shadow-card` | `0 24px 60px rgba(0, 0, 0, 0.45)` | 卡片阴影 |
| `--shadow-drawer` | `12px 0 40px rgba(0, 0, 0, 0.45)` | 抽屉阴影 |
| `--shadow-modal` | `0 24px 60px rgba(0, 0, 0, 0.55)` | 弹窗阴影 |
| `--shadow-popover` | `0 10px 28px rgba(0, 0, 0, 0.4)` | 浮层阴影 |
| `--shadow-toast` | `0 10px 30px rgba(0, 0, 0, 0.4)` | 提示条阴影 |
| `--shadow-mobile-topbar` | `0 6px 18px rgba(0, 0, 0, 0.28)` | 移动端顶栏阴影 |

### 4.7 圆角与字体（7 项）

| 令牌 | 暗色默认值 | 用途 |
|---|---|---|
| `--radius` | `10px` | 标准圆角 |
| `--radius-sm` | `8px` | 小圆角 |
| `--radius-xs` | `6px` | 超小圆角 |
| `--radius-lg` | `12px` | 大圆角 |
| `--radius-xl` | `16px` | 特大圆角 |
| `--font` | `"Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", system-ui, -apple-system, sans-serif` | 正文字体 |
| `--mono` | `"Cascadia Code", "JetBrains Mono", Consolas, "Courier New", monospace` | 等宽字体 |

> 除 `:root` 令牌外，主题文件还应设置 `color-scheme: dark;` 或 `color-scheme: light;`，使原生滚动条、表单控件与浏览器底色匹配。

## 5. 编写自定义主题

### 5.1 三种创建方式

| 方式 | 操作 | 位置 |
|---|---|---|
| 复制官方主题（推荐） | 外观页主题卡片点击「复制为自定义主题」，填写 2–40 位小写 id 与名称 | 服务端复制到 `data/themes/<id>/` 并重写 `theme.json` |
| 手动复制 | 把 `themes/dark` 或 `themes/light` 整个目录复制到 `data/themes/my-theme/`，改 `theme.json` 的 `id` 为目录名 | 直接文件操作 |
| 导入文件夹（桌面版） | 外观页点击「导入主题文件夹」选择本地文件夹 | 校验后复制到 `data/themes/<id>/` |

注意：

- `duplicateTheme` 会把新主题 `version` 重置为 `1.0.0`，并删除 `nameI18n` / `descriptionI18n`，避免沿用原主题的本地化名称。
- `importThemeFolder` 要求源文件夹含合法 `theme.json`（无需目录名等于 id，系统按 `id` 建目录）与 `theme.css`；若 id 与官方主题冲突或自定义目录已存在则返回 409。
- 自定义主题 id 不能是 `dark` / `light`，否则复制文件会覆盖官方主题。

### 5.2 最小示例

`data/themes/sunset/theme.json`：

```json
{
  "id": "sunset",
  "name": "日落",
  "nameI18n": { "en-US": "Sunset", "zh-TW": "日落" },
  "author": "you",
  "version": "1.0.0",
  "colorScheme": "dark",
  "description": "暖橙色调的日落主题",
  "preview": {
    "bg": "#1a1014",
    "panel": "#22151a",
    "accent": "#ff8a5c",
    "text": "#f6e7df"
  }
}
```

`data/themes/sunset/theme.css`（可只写要改的令牌 + 追加样式；更稳妥的是以官方主题为底）：

```css
:root {
  color-scheme: dark;
  --bg: #1a1014;
  --panel: #22151a;
  --panel-2: #2a1a20;
  --accent: #ff8a5c;
  --accent-2: #ffc36b;
  --topbar-bg: rgba(26, 16, 20, 0.92);
  --sidebar-bg: linear-gradient(180deg, #21141a, #170e12);
  --line: #3a2550;
}

/* 追加自定义视觉：主题在 app.css 之后加载，可直接覆盖组件类 */
.sidebar {
  background-image: url(assets/pattern.png);
  background-size: cover;
}
```

### 5.3 切换、验证与热重载

1. 打开侧边栏「外观」（`#/appearance`），在主题库中点击「使用」即时生效。
2. 切换方式：
   - **固定主题**：`appearance.mode = "manual"`，使用 `appearance.theme`。
   - **跟随系统**：`appearance.mode = "system"`，深色系统使用 `systemDarkTheme`，浅色系统使用 `systemLightTheme`（默认 `dark` / `light`），由 `prefers-color-scheme` 媒体查询实时切换。
3. 修改 `theme.css` / `theme.json` 保存后：
   - 外观页约每 3 秒轮询一次主题 `mtime` 快照（并在窗口重新聚焦时检查），变化后自动调用 `refreshThemeState()` 重新拉取并应用；
   - 也可点击「重新加载」手动触发。
4. 外观页同时提供「打开主题目录」、复制、导入、删除入口。删除正在使用的自定义主题时，服务端自动把 `theme` / `systemDarkTheme` / `systemLightTheme` 中指向它的引用回退到 `dark` / `light`。
5. 主题损坏或不存在时：`resolveTheme()` 逐级回退（指定主题 → 默认深/浅主题 → 第一个可用主题），不影响面板使用。

### 5.4 主题相关 API 摘要

| 方法与路径 | 访问控制 | 说明 |
|---|---|---|
| `GET /api/appearance` | 公开（登录前可读） | 返回当前 `appearance` 对象 |
| `PUT /api/appearance` | 需登录；**只读远程也允许** | 仅保存外观偏好；校验 `language`、`mode`、主题 id 是否存在 |
| `GET /api/themes` | 公开（登录前可读） | 返回 `{ themes: [...] }`，每项含 `id/name/nameI18n/author/version/colorScheme/description/descriptionI18n/preview/source/cssUrl/mtime`，`cssUrl` 自动带 `?v=<mtime>` |
| `POST /api/themes/duplicate` | 需登录，只读远程禁止 | 请求体 `{ from?, id, name? }`；成功 201 |
| `POST /api/themes/import` | 需登录，只读远程禁止 | 请求体 `{ dir }`；成功 201 |
| `POST /api/themes/open` | 需登录，只读远程禁止 | 请求体 `{ id }`；在系统文件管理器中打开主题目录 |
| `DELETE /api/themes/:id` | 需登录，只读远程禁止 | 仅允许删除自定义主题；返回 `{ ok, id, appearance }` |
| `GET /theme-assets/:id/*` | 公开 | 仅允许 `theme.css` 或 `assets/` 下的文件，防目录穿越；登录页也可加载主题 |

字段级请求/响应说明见 [API 参考](./API-Reference.md)。

### 5.5 运行时行为（`public/js/theme.js`）

- **首屏**：服务端注入 `<link data-aam-theme="...">`（跟随系统时为两条带 `media` 的 link），并替换 `<meta name="theme-color">` 与 `<html lang>`。
- **`initTheme()`**：并行请求 `/api/appearance` 与 `/api/themes`，成功后 `applyThemeLinks()` 接管，并写入 `localStorage("aam.appearance")` 供内联脚本下次首屏判断语言。
- **动态切换**：移除所有 `link[data-aam-theme]`，按模式插入新 link（带 `?v=mtime` 避免缓存）；更新 `theme-color`；桌面端调用 `window.desktop.setWindowBackground(preview.bg)` 同步窗口底色以避免缩放时闪白。
- **跟随系统**：绑定 `matchMedia("(prefers-color-scheme: light)")` 的 `change` 事件，系统切换时更新 `theme-color` / 窗口底色。
- **热重载**：`themeMtimeSnapshot()` 汇总所有主题 `id:mtime` 字符串，外观页定时比较快照决定是否刷新。

---

# 第二部分：多语言（i18n）

## 6. 支持范围与语言解析

| 语言 | 语言码 | 默认 |
|---|---|---|
| 简体中文 | `zh-CN` | ✅ 基准语言与回退语言 |
| 繁體中文 | `zh-TW` | |
| English | `en-US` | |

- 外观设置 `appearance.language` 支持 `auto` / `zh-CN` / `zh-TW` / `en-US`，默认 `auto`（跟随系统 / 浏览器语言）。
- 语言标签归一化规则（三端一致）：
  - `zh-tw` / `zh-hk` / `zh-mo` 或包含 `hant` → `zh-TW`
  - 其他 `zh*` → `zh-CN`
  - `en*` → `en-US`
  - 其他返回 `null`

**各端解析优先级**

| 端 | 解析顺序 |
|---|---|
| 前端 | `appearance.language`（非 auto）→ `navigator.languages` / `navigator.language` → `zh-CN` |
| 服务端 | `X-AAM-Lang` 请求头 → 设置中的 `appearance.language`（非 auto）→ `Accept-Language`（按 q 权重）→ `zh-CN` |
| Electron 主进程 | `appearance.language`（非 auto）→ 系统语言（`app.getLocale()` 等）→ `zh-CN` |

服务端响应会附带 `Content-Language: <locale>`；前端 `api.js` 每个请求都带 `X-AAM-Lang: <当前前端语言>`，因此服务端错误与提示总与用户当前界面语言一致。

## 7. 语言包格式与命名空间

语言包位于：

```text
public/locales/
├─ zh-CN.json     # 基准语言，1210 个 key
├─ zh-TW.json     # 与基准 key / 占位符完全对齐
└─ en-US.json     # 与基准 key / 占位符完全对齐
```

**格式约定**

- 扁平 JSON 对象，键为点分命名空间，例如 `"shell.footPosts": "文章"`。
- 占位符使用 `{name}`，如 `"shell.gitDirty": " · {count} 处修改"`；三份语言包同一 key 的占位符集合必须一致。
- 复数：当 `t(key, { count })` 传入数字 `count` 时，按 `Intl.PluralRules` 选择 `key.one` / `key.other` 等分类键，缺失时回退 `key.other`。
- 缺失回退链：当前语言 → `zh-CN` → 返回 key 字符串本身。
- 中文基准语言中占位符 `{}` 与英文单复数键需保持成对出现。

**当前命名空间分布（每份 1210 个 key）**

| 命名空间 | 数量 | 主要内容 |
|---|---|---|
| `appearance` | 49 | 外观页：语言、主题库、复制/导入/删除、热重载 |
| `backups` | 54 | 备份恢复页 |
| `collections` | 38 | 说说 / 日志 / 固定页面 |
| `common` | 9 | 通用操作文案（保存/取消等，前端与服务端共用部分） |
| `configs` | 50 | 配置中心页面与模块/字段元数据 |
| `dashboard` | 60 | 仪表盘 |
| `electron` | 55 | Electron 托盘、菜单、对话框、关于、关闭询问 |
| `errors` | 1 | 通用 HTTP 失败文案 |
| `friends` | 97 | 友链管理（含申请文本解析与友链页设置） |
| `git` | 91 | Git 上传 / 凭据 / SSH / diff / 历史 |
| `login` | 7 | 远程登录页与登录提示 |
| `media` | 20 | 图片资源 |
| `nav` | 24 | 12 个导航项标题（`nav.<key>`）与副标题（`nav.<key>.sub`） |
| `onboarding` | 21 | 首次启动引导 |
| `posts` | 107 | 文章列表、编辑器、历史、回收站 |
| `run` | 24 | 本地运行与日志 |
| `server` | 266 | 服务端错误、校验提示、配置中心字段标签、主题与认证提示等 |
| `session` | 3 | 会话守卫提示 |
| `settings` | 108 | 设置页（含远程访问、桌面与托盘、软件更新入口） |
| `shell` | 22 | 外壳：品牌、顶栏、侧边栏底部、主题/语言切换通用文案 |
| `update` | 81 | 更新弹窗、状态、便携版、高级设置、错误提示 |
| `validate` | 23 | 内容体检问题文案 |
| **合计** | **1210** | 三份语言包 key 数量与占位符保持一致 |

## 8. 前端 i18n 运行时（`public/js/i18n.js`）

| API / 行为 | 说明 |
|---|---|
| `SUPPORTED_LOCALES` / `LANGUAGE_OPTIONS` | 支持的语言列表与下拉选项（`native` 为语言自称，不随界面语言变化） |
| `normalizeLocale(tag)` / `detectBrowserLocale()` / `resolveLocale(setting)` | 语言标签归一化与解析 |
| `initI18n(setting)` | 设置当前语言；同步读取 `localStorage("aam.locale.<locale>")` 缓存保证立即可用，再并行拉取当前语言与 `zh-CN`（`cache:"no-store"`）刷新并写缓存；失败时继续使用缓存 |
| `setLocaleSetting(setting)` | 仅切换运行时与缓存，不重绘页面 |
| `t(key, params)` | 插值、复数、回退 |
| `getLocale()` / `getLanguageSetting()` | 读取当前语言码与设置值 |
| `applyStaticI18n(root)` | 翻译 `data-i18n`（textContent）、`data-i18n-title`、`data-i18n-placeholder`、`data-i18n-aria-label` |
| `translateStaticWithCatalog(locale, data)` | 供静态外壳内联脚本复用的轻量翻译 |

**防闪烁（FOUC）流程**

1. 服务端返回 `index.html` 时若 `appearance.language` 为明确语言，直接替换 `<html lang>`。
2. `index.html` 底部内联脚本在模块加载前读取 `localStorage("aam.appearance")` 的 `language`（或 `navigator.languages`），用 `localStorage("aam.locale.<locale>")` 缓存的语言包翻译所有 `data-i18n*` 节点与 `document.title`。
3. 模块加载后 `initI18n()` 拉取最新语言包并再次 `applyStaticI18n()`。

**切换语言流程（外观页）**

1. 预取并缓存目标语言包（避免刷新后短暂空白）。
2. `PUT /api/appearance` 保存 `language`。
3. 桌面端调用 `window.desktop.setLocale(language)` 通知主进程刷新托盘/菜单/对话框语言。
4. 刷新页面，让所有模块与静态文案按新语言重新初始化。

## 9. 服务端 i18n 运行时（`server/lib/i18n.js`）

- 使用 `AsyncLocalStorage` 保存请求语言；`localeMiddleware` 在请求进入时解析语言并 `storage.run({ locale }, next)`。
- `t(key, params)` 在任意服务端模块中读取当前请求语言；`translate(locale, key, params)` 可显式指定语言；`runWithLocale(locale, fn)` 用于后台任务（如子进程/定时回调）注入语言上下文。
- 语言包按语言缓存在 `Map`，避免每次读盘；`clearLocaleCache()` 可清空缓存（更新语言文件后使用）。
- 所有服务端错误信息、体检规则文案、配置中心的模块/字段标签均来自 `server.*` 等 key，因此远程或桌面端都能得到本地化反馈。
- `GET /` 返回时根据设置的明确语言替换 `<html lang="...">`（仅 `zh-CN` / `zh-TW` / `en-US`）。
- 语言包加载失败或 key 缺失时回退 `zh-CN`，再回退 key 本身。

## 10. Electron 主进程 i18n（`electron/i18n.cjs`）

- CJS 模块，直接从 `public/locales/*.json` 读取语言包；`setLocaleSetting(setting, systemLocale)` 按外观设置或系统语言解析并加载当前语言。
- 暴露 `t(key, params)`、`getLocale()`、`normalizeLocale()`、`SUPPORTED`。
- 用于托盘右键菜单、应用菜单、关闭询问对话框、关于信息、更新提示与主进程错误框。
- 渲染进程启动和切换语言时通过 `window.desktop.setLocale(language)` 通知主进程刷新语言缓存。

## 11. 翻译覆盖范围

**已翻译**

- 全部前端页面、弹窗、确认框、空状态、按钮、提示与 `toast`。
- 服务端返回的错误、校验信息、体检结果、配置中心模块与字段标签。
- Electron 托盘菜单、菜单栏、关闭询问、对话框、更新界面与主进程提示。
- 主题清单支持 `nameI18n` / `descriptionI18n`；外观页按当前语言展示。

**不翻译**

- 用户博客内容（文章、说说、配置值、frontmatter 数据）。
- Astro 子进程日志、Git 命令原始输出、外部程序报错。
- Git 提交模板（`settings.git.commitTemplate`）与用户输入。
- 用户自行编写且未提供多语言字段的主题名称（回退 `name` 或 `id`）。

## 12. 新增文案与新增语言

### 12.1 新增一条界面文案

1. 在 `public/locales/zh-CN.json` 添加 key（键名按现有命名空间规范），再同步添加到 `zh-TW.json`、`en-US.json`。
2. 确保三份语言包的占位符（`{name}` 等）一致；复数同时添加 `.one` / `.other`（按目标语言需要）。
3. 前端 JS 用 `t("namespace.key", params)`；静态 HTML 用 `data-i18n` / `data-i18n-title` / `data-i18n-placeholder` / `data-i18n-aria-label`。服务端用 `t("server.*")`，Electron 用 `t("electron.*")`。

### 12.2 新增一门语言（清单）

| 步骤 | 文件 | 改动 |
|---|---|---|
| 1 | `public/locales/<code>.json` | 复制 `zh-CN.json` 并翻译全部 key，保持占位符与复数键对齐 |
| 2 | `public/js/i18n.js` | 加入 `SUPPORTED_LOCALES`；在 `LANGUAGE_OPTIONS` 添加选项（`native` 写该语言自称） |
| 3 | `public/index.html` | 更新首屏内联脚本的语言匹配分支（`zh`/`en` 之外的标签需要新增判断） |
| 4 | `server/lib/i18n.js` | 加入 `SUPPORTED_LOCALES`；必要时扩展 `normalizeLocale()` |
| 5 | `server/settings.js` | 加入 `SUPPORTED_LANGUAGES`（外观校验依赖它） |
| 6 | `server/index.js` | `sendIndexHtml()` 中的 `<html lang>` 白名单数组加入新语言码 |
| 7 | `electron/i18n.cjs` | 加入 `SUPPORTED`；必要时扩展 `normalizeLocale()` |
| 8 | 主题清单（可选） | 在主题 `nameI18n` / `descriptionI18n` 中补充该语言 |
| 9 | `scripts/selftest.mjs` | 扩展语言包三端对齐校验（当前按三份语言包断言） |
| 10 | 文档 | 更新本页、[前端与页面](./Frontend-and-Pages.md) 与 README 的语言列表 |

### 12.3 校验命令

```powershell
node --check public/js/app.js
node -e "for (const l of ['zh-CN','zh-TW','en-US']) { const d=JSON.parse(require('fs').readFileSync('public/locales/'+l+'.json','utf8')); console.log(l, Object.keys(d).length); }"
```

确认三份语言包 key 数量一致（当前为 1210），并可用 `scripts/selftest.mjs` 的语言包对齐用例做回归。

---

[← 返回 Wiki 首页](./Home.md) · 相关页面：[前端与页面](./Frontend-and-Pages.md) · [数据与存储](./Data-and-Storage.md) · [API 参考](./API-Reference.md)
