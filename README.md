<div align="center">

# Firefly Astro Manager

**面向 Firefly 主题 Astro 博客的本地运维桌面软件**

[![Release](https://img.shields.io/github/v/release/huang233893/Firefly-Astro-Manager?style=flat-square&label=release&color=3f8cff)](https://github.com/huang233893/Firefly-Astro-Manager/releases)
[![Downloads](https://img.shields.io/github/downloads/huang233893/Firefly-Astro-Manager/total?style=flat-square&color=7ee2b8)](https://github.com/huang233893/Firefly-Astro-Manager/releases)
![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-0078D6?style=flat-square)
![Electron](https://img.shields.io/badge/Electron-45-47848F?style=flat-square&logo=electron&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A520-339933?style=flat-square&logo=nodedotjs&logoColor=white)
[![Stars](https://img.shields.io/github/stars/huang233893/Firefly-Astro-Manager?style=flat-square&color=ffb454)](https://github.com/huang233893/Firefly-Astro-Manager/stargazers)

作者：**Supermini233**

</div>

---

**Firefly Astro Manager** 是一个 Windows 桌面软件，用来管理 Firefly 主题的 Astro 博客。它直接读写博客的 `src/content`、`src/config` 等文件，并通过本地 `git` 命令完成发布；**所有数据与操作都留在本机，不依赖任何服务器**。

- 🖥️ **桌面形态**：Electron 内嵌本地 Express 服务（仅监听 `127.0.0.1` 随机空闲端口），窗口直接加载界面，无终端黑框、不弹浏览器
- 🌐 **网页形态**：保留 `npm start`，浏览器访问 `http://127.0.0.1:4322/`，并支持手机 / 局域网远程访问
- 📝 **目标博客约定**：Firefly 6.x（Astro 7.x），文章位于 `src/content/posts/**/*.md`，配置位于 `src/config/*.ts`，frontmatter 字段顺序 `title / published / description / image / tags / category / slug / draft / pinned / lang / author / password / passwordHint / license* / sourceLink`
- 🔄 **自动更新**：基于 GitHub Release 检查 / 下载 / 安装新版本（安装版静默安装、便携版手动替换）

> [!IMPORTANT]
> 本仓库是 **Firefly Astro Manager 软件本身** 的源码仓库（`huang233893/Firefly-Astro-Manager`），**不是** Astro 博客项目的内容仓库；博客文章、配置与本地数据不会被上传到这里。

## 项目文档 Wiki

完整项目文档位于仓库 [`docs/wiki/`](docs/wiki/Home.md)：

| 文档 | 内容 |
|---|---|
| [📖 Wiki 首页](docs/wiki/Home.md) | 项目定位、能力总览、快速开始、系统架构图、仓库地图与文档索引 |
| [🏗️ 架构总览](docs/wiki/Architecture.md) | 进程与运行时模型、启动时序、请求管道、核心数据流、安全模型、扩展点 |
| [🖥️ 前端与页面](docs/wiki/Frontend-and-Pages.md) | 无构建前端、hash 路由、核心模块、12 个页面详解、响应式与 PWA |
| [🔌 API 参考](docs/wiki/API-Reference.md) | 84 个 REST / SSE 接口的完整参数、响应、权限与错误码 |
| [💾 数据与存储](docs/wiki/Data-and-Storage.md) | 数据目录、`settings.json` 全字段、文章 / 集合 / 配置 / 媒体 / 备份 / Git / 主题的磁盘格式 |
| [🎨 主题与多语言](docs/wiki/Themes-and-i18n.md) | 自定义主题清单与 97 个 CSS 令牌、热重载、i18n 架构与新增语言指南 |
| [🪟 桌面端与自动更新](docs/wiki/Desktop-and-Updates.md) | Electron 生命周期、托盘与关闭行为、`window.desktop` API、更新流程、打包配置 |
| [🚀 开发与发布](docs/wiki/Development-and-Release.md) | 本地开发、npm 脚本、版本管理、发布脚本、上传助手、自测与发布清单 |
| [🧰 排障与 FAQ](docs/wiki/Troubleshooting.md) | 启动 / 端口 / 登录 / 更新 / Git / 主题 / 多语言 / 运行 / 打包常见问题 |

## 目录

- [Firefly Astro Manager](#firefly-astro-manager)
  - [项目文档 Wiki](#项目文档-wiki)
  - [目录](#目录)
  - [功能亮点](#功能亮点)
  - [下载安装](#下载安装)
  - [快速开始](#快速开始)
    - [源码运行（桌面开发模式）](#源码运行桌面开发模式)
    - [网页方式运行](#网页方式运行)
    - [接口回归自测](#接口回归自测)
  - [功能详解](#功能详解)
  - [多语言与自定义主题](#多语言与自定义主题)
    - [多语言](#多语言)
    - [自定义主题](#自定义主题)
  - [软件更新](#软件更新)
  - [Web 远程访问与移动端](#web-远程访问与移动端)
  - [打包与发布](#打包与发布)
    - [本地打包](#本地打包)
    - [打包产物](#打包产物)
    - [发布新版本](#发布新版本)
      - [方式一：上传助手（推荐）](#方式一上传助手推荐)
      - [方式二：直接使用发布脚本](#方式二直接使用发布脚本)
    - [版本号管理（统一入口）](#版本号管理统一入口)
    - [打包配置要点（`electron-builder.yml`）](#打包配置要点electron-builderyml)
  - [目录结构](#目录结构)
  - [常用接口](#常用接口)
  - [常见问题](#常见问题)

## 功能亮点

| 模块 | 能做什么 |
|---|---|
| 📊 **仪表盘** | 文章总数、草稿 / 置顶 / 加密、分类与标签分布、最近更新、git 状态、运行环境、快捷操作 |
| 📝 **文章管理** | 新建 / 编辑 / 删除（回收站或永久）/ 重命名 / 复制 / 草稿筛选 / 搜索 / Markdown 预览 / 历史版本查看与恢复 |
| 💬 **说说与日志** | 动态说说（`dynamic`）、更新日志（`changelog`）、固定页面（`spec`）的增删改 |
| 🔗 **友链管理** | 友链卡片列表、筛选排序、启用开关、增删改与上移下移、粘贴申请文本自动填表、友链页设置与说明编辑 |
| ⚙️ **配置中心** | 结构化修改 `src/config/*.ts`（含顶层数组导出），支持源码模式整文件编辑，保留注释与排版 |
| 🖼️ **图片资源** | 浏览 `public` 与 `src/assets` 图片、上传、复制 Markdown 链接、引用计数、删除保护 |
| ✅ **内容体检** | 检查 frontmatter、日期、封面、标签 / 标题 / slug 重复、空正文、依赖与 git 状态等 |
| 🚀 **Git 上传** | 初始化仓库、远端与身份、暂存 / diff / 提交 / 推送 / 拉取 / 历史；Token 存系统凭据管理器、一键切换 SSH |
| ▶️ **本地运行** | 启动 `astro dev` / `build` / `preview`、实时日志、停止进程、探测预览端口 |
| 💾 **备份恢复** | 一键备份内容与配置、恢复、删除，恢复前自动再备份 |
| 📱 **Web 远程访问** | 访问密码、只读模式、局域网地址与二维码、无操作自动退出、退出所有设备 |
| 🌐 **多语言与主题** | 简体中文 / 繁體中文 / English 界面（含服务端提示与托盘/对话框）；独立主题文件（官方 `dark`、`light`），可复制官方主题自行编写 CSS，支持导入主题文件夹与热重载 |
| 🪟 **桌面增强** | 托盘常驻、关闭行为询问、开机自启、首次启动引导、顶部博客切换、自动更新 |

## 下载安装

前往 [**Releases**](https://github.com/huang233893/Firefly-Astro-Manager/releases/latest) 下载最新版本：

| 文件 | 适用场景 |
|---|---|
| `Firefly-Astro-Manager-<版本>-setup.exe` | **安装版**（推荐）：可选安装目录、创建桌面与开始菜单快捷方式、可在系统里卸载，支持自动更新后静默安装 |
| `Firefly-Astro-Manager-<版本>-portable.exe` | **便携版**：双击即用，无需安装；更新时下载新版后提示手动替换 |
| `latest.yml` / `SHA256SUMS.txt` | 自动更新清单与校验文件（由软件自动使用，无需手动下载） |

**环境要求**

| 项目 | 要求 |
|---|---|
| 操作系统 | Windows 10 / 11 x64 |
| Node.js | ≥ 20（仅源码运行 / 打包需要，使用安装包无需安装） |
| npm | 随 Node 自带即可 |
| git | 已安装并在 PATH 中（使用「Git 上传」功能时需要） |
| 目标博客 | Astro 项目，含 `astro.config.mjs` 与 `src/content`；建议已安装依赖（`node_modules`） |

> [!NOTE]
> 目标博客自身声明了 pnpm 也不影响本软件：本地运行功能会直接调用博客 `node_modules/astro/bin/astro.mjs`，不依赖 pnpm。

**首次使用**

1. 启动软件，进入引导页：自动扫描本机 Astro 博客，或点击「浏览文件夹…」/手动输入路径选择博客根目录（目录需包含 `astro.config.mjs` 与 `src/content`）。
2. 选择博客后进入仪表盘，即可开始管理文章、配置与发布。
3. 桌面版数据保存在 `%APPDATA%\Firefly Astro Manager\data`（网页版在项目 `data/` 下）。

## 快速开始

### 源码运行（桌面开发模式）

```powershell
git clone https://github.com/huang233893/Firefly-Astro-Manager.git
cd Firefly-Astro-Manager

# 安装依赖（国内建议设置 Electron 镜像加速）
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
npm install

# 启动桌面程序
npm run desktop
```

> [!TIP]
> 若 `node_modules\electron\dist\electron.exe` 不存在（postinstall 被跳过或下载失败），执行：
> `node node_modules/electron/install.js`

### 网页方式运行

```powershell
npm start          # 默认 http://127.0.0.1:4322/，端口取 data/settings.json 的 port
```

### 接口回归自测

先启动服务（`npm start`），另开终端执行：

```powershell
node scripts/selftest.mjs
```

脚本会真实地新建 / 保存 / 恢复 / 删除一篇测试文章（位于 `src/content/posts/__selftest__/` 并在结束时清理），验证完会核对博客文章数保持不变、无残留 `.git` 与 `public/uploads`。

## 功能详解

<details>
<summary><b>展开查看各功能的实现原理</b></summary>

| 菜单 | 功能 | 实现原理 |
|---|---|---|
| 仪表盘 | 文章总数、草稿 / 置顶 / 加密、分类与标签分布、最近更新、git 状态、运行环境、快捷操作 | `GET /api/dashboard` 聚合 `listPosts` 统计（gray-matter 解析全部文章 frontmatter）、`git status`、`package.json` 依赖信息、备份摘要与集合计数 |
| 文章管理 | 新建 / 编辑 / 删除（回收站或永久）/ 重命名 / 复制 / 草稿筛选 / 搜索 / Markdown 预览 / 历史版本查看与恢复 | 自研 `stringifyPost` 按 Firefly 字段顺序输出 YAML，写前用 gray-matter 回读做**序列化自检**（日期、多行字符串均按语义比较）；每次保存前自动写入历史版本到数据目录 `history/`；删除默认移入数据目录 `trash/` 并记录清单；重命名会同步重算 `slug`（中文转拼音） |
| 说说与日志 | 动态说说（`dynamic`）、更新日志（`changelog`）、固定页面（`spec`）的增删改 | `server/lib/collections.js` 按集合定义校验必填字段与更新日志类型，文件名自动按时间 / 版本号生成；`spec` 支持 `.md/.mdx/.markdown` |
| 友链管理 | 友链卡片列表、搜索 / 状态 / 标签筛选、按权重或名称排序、启用开关、新增 / 编辑 / 删除 / 上移下移、粘贴友链申请文本自动填表、友链页设置（标题 / 描述 / 评论 / 随机排序）、友链页说明（`spec/friends.mdx`）编辑 | 读取 `src/config/friendsConfig.ts` 的 `friendsConfig` 数组与 `friendsPageConfig`；单字段用 `POST /api/configs/value` 只替换对应字面量，新增 / 删除 / 排序走 `POST /api/configs/array/{insert,remove,move}` 在 AST 层增删元素，**保留数组内注释与 import**；每次写入前做 TS 语法校验并备份 |
| 配置中心 | 结构化修改 `src/config/*.ts` 中的对象导出与**顶层数组导出**（友链、设备、书签导航、字体列表），支持源码模式整文件编辑 | 用 TypeScript Compiler API 解析为 AST，只替换目标字面量节点，**保留注释、导入与排版**；写入前用 `ts.transpileModule` 做语法校验，通过后才写入并备份原文件到 `history/config/`；敏感字段（token / password）默认隐藏；每个字段以「名称 + 当前值 + 编辑按钮」展示，点击后在弹窗中按类型提供文本框 / 开关 / JSON 数组编辑（桌面与移动端同一套入口，避免窄屏挤压溢出） |
| 图片资源 | 浏览 `public` 与 `src/assets` 图片、上传、复制 Markdown 链接、引用计数、删除保护 | 扫描图片并用文章文本统计文件名出现次数；上传为 base64 data URL（单张上限 15MB），默认写入 `public/uploads/YYYY/MM`；被引用的图片需勾选强制删除 |
| 内容体检 | 检查 frontmatter 完整性、日期合法性、本地封面是否存在、标签重复、标题 / slug 重复、空正文、`.gitignore`、依赖是否安装、git 是否初始化等 | `server/lib/validate.js` 遍历全部文章生成 error / warn / info 三级问题清单 |
| Git 上传 | 初始化仓库、设置远端与提交身份、暂存 / 取消暂存、查看 diff、提交、推送、拉取、提交历史；GitHub Token 保存到系统凭据管理器、一键切换 SSH 远端 | `server/lib/git.js` 封装本机 `git` 命令（`GIT_TERMINAL_PROMPT=0` 避免卡交互，保留 Git Credential Manager 弹窗能力），解析 `status --porcelain=v1`；空仓库分支通过 `symbolic-ref --short HEAD` 回退识别；推送失败时识别认证错误并给出 Token / SSH 指引，且明确提示「本地提交已保存、仅推送失败」，可一键重试推送 |
| 本地运行 | 启动 `astro dev` / `build` / `preview`、实时日志、停止进程、探测预览端口 | `server/lib/procs.js` 用博客自带 `node_modules/astro/bin/astro.mjs` 启动（绕开缺失的 pnpm）；日志通过 SSE `/api/run/stream` 实时推送并落盘 `task.log`；Electron 下自动使用 `npm_node_execpath` 或 `ELECTRON_RUN_AS_NODE=1` 启动子进程；停止时 `taskkill /T /F` 结束进程树 |
| 备份恢复 | 一键备份内容与配置、恢复、删除 | 把 `src/content/{posts,dynamic,changelog,spec}`、`src/config`、`astro.config.mjs`、`package.json`、`_frontmatter.json` 复制到数据目录 `backups/<时间戳>/` 并写 `manifest.json`；恢复前自动再备份一次当前状态 |
| 设置 | 博客根目录、预览端口、时区偏移、编辑器字号、历史版本上限、自动备份开关、Git 默认值、最近使用的博客、重新扫描、**Web 远程访问** | 持久化到数据目录 `settings.json`；切换博客时校验 `astro.config.mjs` + `src/content`，并记录最近 5 个有效博客；远程访问密码使用 `scrypt` 加盐哈希存储，`GET /api/settings` 不返回密码字段 |
| 外观（多语言与主题） | 界面语言（跟随系统 / 简体中文 / 繁體中文 / English）、主题库、固定主题 / 跟随系统、复制官方主题为自定义主题、导入主题文件夹、打开主题目录、自动热重载 | 前端 `i18n.js` + `theme.js`；服务端 `server/lib/i18n.js`（`AsyncLocalStorage` 按 `X-AAM-Lang` 请求语言本地化错误与配置中心字段标签）与 `server/lib/themes.js`（扫描官方 `themes/` 与数据目录 `themes/`，校验并安全提供 `/theme-assets/<id>/theme.css`）；服务端在返回 `index.html` 时注入首屏主题与 `theme-color`，避免刷新闪烁；Electron 托盘/菜单/对话框由 `electron/i18n.cjs` 提供多语言；设置保存在 `settings.json` 的 `appearance` 段 |
| Web 远程访问 | 开关、监听端口、访问密码、只读模式、本机也需登录、**无操作自动退出**、局域网地址列表、二维码、退出所有设备 | 开启后服务监听 `0.0.0.0`（默认端口 4322）；本机回环地址免登录，远程请求需登录（HMAC 签名 `HttpOnly + SameSite=Strict` Cookie，默认 7 天）；登录失败按 IP 限流（5 次 / 5 分钟）；只读模式下拒绝远程写请求；空闲超时按 `web.idleMinutes`（默认 30 分钟）判定，服务端记录会话最近活动时间、`POST /api/auth/ping` 由页面在可见且有操作时续期，超时返回 `401 SESSION_IDLE`；二维码由后端 `qrcode` 生成 SVG |
| 移动端适配 | ≤900px 抽屉式侧栏（汉堡按钮 + 遮罩）、单列网格、**仪表盘 8 个状态块两列紧凑排布**、表格横向滚动、弹窗全屏、输入框 16px 防缩放、安全区适配 | 纯 CSS 媒体查询 + `public/js/app.js` 抽屉开关逻辑，无需单独移动端页面 |
| PWA | 可添加到手机主屏幕（独立窗口打开） | `manifest.webmanifest` + `sw.js`（仅缓存静态外壳，`/api` 永远走网络）+ 多尺寸图标 `icon-180/192/512.png`；注意 Service Worker 需要 HTTPS 或 localhost，局域网 HTTP 下仅能使用 manifest |
| 托盘常驻 | 关闭窗口时询问「隐藏到系统托盘 / 退出应用 / 取消」并可勾选「记住我的选择」；托盘单击恢复窗口，右键菜单：显示主界面、在浏览器中打开、复制远程访问地址、打开数据目录、退出 | Electron `Tray`（图标 `public/tray.png`）；`desktop-config.json` 保存关闭行为 `closeAction`（ask / tray / quit）；窗口 `close` 事件拦截并隐藏，隐藏后内嵌服务与远程访问继续运行 |
| 开机自启 | 设置 → 桌面与托盘 开关（默认关闭），开机后带 `--hidden` 启动直接常驻托盘 | `app.setLoginItemSettings` 写入系统启动项；主进程检测 `--hidden` 参数时不显示窗口，仅保留托盘 |
| 软件更新 | 基于 GitHub Release 检查 / 下载 / 安装新版本；安装版静默安装重启，便携版下载后提示手动替换；更新日志弹窗、跳过版本、强制更新标记、预发布通道、代理与 Token | 主进程 [updater.cjs](electron/updater.cjs) 封装 `electron-updater`（`autoDownload=false`），启动 15 秒后静默检查、之后按间隔（6 小时 / 每天 / 每周）自动检查；更新源 `huang233893/Firefly-Astro-Manager`；便携版通过 `PORTABLE_EXECUTABLE_FILE/DIR` 识别，走 GitHub API 下载 `-portable.exe` 到临时目录并校验 `SHA256SUMS.txt`；设置页「软件更新」卡片与菜单 / 托盘「检查更新」共用同一状态推送（`update:state`） |
| 首次启动引导 | 自动扫描本机 Astro 博客、原生选文件夹、手填路径验证 | 前端 [onboarding.js](public/js/onboarding.js) 调 `/api/discover`：扫描各磁盘一级目录与桌面 / 文档 / 项目目录（最多 3 层、带时间预算），按 Firefly 特征（`src/config/siteConfig.ts`、主题名、文章数、依赖、git）打分排序 |
| 顶部博客切换 | 最近使用过的博客一键切换 | 顶栏下拉读取 `settings.recentBlogs`，切换即 `PUT /api/settings` 并刷新界面 |

</details>

**其它细节**

- 图片上传请求体上限 40MB（base64 膨胀），单张图片上限 15MB，避免 413
- 未选择博客目录时，除健康检查、设置、发现接口外的 API 统一返回 `NO_BLOG`，前端自动进入引导页
- 桌面版数据目录：`%APPDATA%\Firefly Astro Manager\data`（网页版为项目下 `data/`）

## 多语言与自定义主题

### 多语言

- 内置 **简体中文 / 繁體中文 / English** 三种界面语言，入口在侧边栏「外观 → 界面语言」（`#/appearance`），默认「跟随系统」。
- 覆盖范围：全部页面与弹窗、提示与确认框、服务端返回的错误 / 体检 / 配置中心模块与字段标签、Electron 托盘菜单 / 关闭询问 / 关于 / 更新提示。
- 不翻译：博客文章等用户内容、frontmatter 数据、配置值、Astro 子进程日志、Git 提交模板、外部命令输出。
- 语言包：`public/locales/zh-CN.json`、`zh-TW.json`、`en-US.json`（扁平 key，三份 key 完全对齐；缺失时回退简体中文）。新增语言时复制一份语言包、在 `public/js/i18n.js` 的 `SUPPORTED_LOCALES` / `LANGUAGE_OPTIONS`、`server/lib/i18n.js` 与 `server/settings.js` 的 `SUPPORTED_LANGUAGES` 中登记语言码即可。
- 语言偏好保存在 `settings.json` 的 `appearance.language`（`auto` / `zh-CN` / `zh-TW` / `en-US`），切换后界面自动刷新；桌面版同步通知主进程刷新托盘与菜单。远程只读模式下也允许切换外观偏好。

### 自定义主题

主题是**独立文件**，与软件代码、功能逻辑分离；默认视觉规则全部位于主题文件中，前端 `public/css/app.css` 只保留布局结构与 `var(--token)` 引用。

```
themes/                      # 官方内置主题（随安装包分发）
├─ dark/                     # 默认暗色主题，同时是编写模板（带注释）
│  ├─ theme.json
│  └─ theme.css
└─ light/                    # 官方浅色主题
   ├─ theme.json
   └─ theme.css

data/themes/                 # 用户自定义主题（桌面版：%APPDATA%\Firefly Astro Manager\data\themes）
└─ my-theme/
   ├─ theme.json             # id 必须与目录名一致
   ├─ theme.css              # 入口文件，文件名固定
   └─ assets/                # 可选：图片 / 字体等相对引用资源
```

**theme.json**

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | 是 | 小写字母、数字或连字符，`^[a-z0-9][a-z0-9-]{1,39}$`，必须与目录名一致 |
| `name` | 是 | 主题显示名；`nameI18n` 可选，按语言提供显示名 |
| `author` | 否 | 作者，缺省 `Unknown` |
| `version` | 否 | 版本号，缺省 `1.0.0` |
| `colorScheme` | 是 | `dark` 或 `light`（用于 `color-scheme` 与「跟随系统」槽位） |
| `description` | 否 | 简介；`descriptionI18n` 可选 |
| `preview` | 推荐 | `{ "bg", "panel", "accent", "text" }`，外观页主题卡片缩略色与浏览器 `theme-color` |

**theme.css 令牌**

官方 `themes/dark/theme.css` 列出全部令牌并带中文注释，`themes/light/theme.css` 是对应的浅色实现。主要分组：

- 页面与表面：`--bg`、`--sidebar-bg`、`--topbar-bg`、`--overlay-bg`、`--panel` / `--panel-2` / `--panel-3`、`--input-bg`、`--button-bg`、`--chip-bg`、`--row-hover`、`--table-head-bg`、`--code-bg`、`--console-bg`、`--editor-bg` 等
- 边框与文字：`--line` / `--line-soft` / `--line-strong`、`--text` / `--text-dim` / `--text-faint`、`--text-accent`、`--text-on-*` 等
- 品牌与状态：`--accent`、`--accent-2`、`--accent-gradient-end`、`--success-text`、`--warn`、`--danger`、`--info-text`、`--stat-*` 等
- 形状与字体：`--radius` / `--radius-sm` / `--radius-xs` / `--radius-lg` / `--radius-xl`、`--font`、`--mono`
- 阴影与滚动条：`--shadow-card` / `--shadow-modal` / `--shadow-popover` / `--shadow-toast`、`--scrollbar-thumb` 等

`app.css` 中所有半透明派生色使用 `color-mix(in srgb, var(--token) N%, transparent)`，只需修改核心色即可整体联动。主题是在 `app.css` 之后加载的独立样式表，**除了改令牌，也可以在 `theme.css` 末尾追加任意 CSS 覆盖组件样式**（类名以 `public/css/app.css` 为准），实现完全不同的视觉效果；主题内相对路径资源（如 `url(assets/bg.png)`）会自动按 `/theme-assets/<id>/...` 解析。

**使用与编写步骤**

1. 打开侧边栏「外观」，在主题库中点击「使用」即时切换；切换方式可选「固定主题」或「跟随系统」（分别指定系统深色 / 浅色时使用的主题，默认 `dark` / `light`）。
2. 编写自己的主题：点击官方主题卡片上的「复制为自定义主题」，输入 2–40 位小写 id（如 `my-theme`）与名称，即会复制完整目录到 `data/themes/<id>/`；也可手动复制 `themes/dark` 或 `themes/light` 到 `data/themes/<id>/`，或点击「导入主题文件夹」选择本地文件夹导入（桌面版）。
3. 点击「打开主题目录」用编辑器修改 `theme.json` / `theme.css`；也可直接修改 `data/themes/` 下的文件。
4. 保存后回到「外观」页点击「重新加载」，或等待页面自动热重载（约 3 秒轮询 / 窗口重新聚焦时检查文件 mtime）。
5. 删除自定义主题：在对应卡片点击「删除」（正在使用时自动回退到 `dark`）。损坏或缺少 manifest 的主题会被忽略并回退，不影响面板启动。

**相关接口**：`GET/PUT /api/appearance`、`GET /api/themes`、`POST /api/themes/duplicate`、`POST /api/themes/import`、`POST /api/themes/open`、`DELETE /api/themes/:id`、`GET /theme-assets/:id/*`（公开提供主题样式与资源，供登录页与主界面加载；所有写操作需要登录，只读远程仅可切换、不可增删主题）。

## 软件更新

软件内置基于 **GitHub Release** 的更新系统，更新源为本仓库（`huang233893/Firefly-Astro-Manager`）：

- **检查策略**：默认开启自动检查，启动 15 秒后静默检查一次，之后每 6 小时检查一次（设置页可改为每天 / 每周 / 仅启动时）；也可在「设置 → 软件更新」、菜单「帮助 → 检查更新」、托盘右键「检查更新」手动触发
- **安装版（NSIS）**：下载完成后弹窗「立即重启并安装」，自动退出、静默安装并重启
- **便携版**：检查仍走 `electron-updater`，下载改为通过 GitHub API 获取 Release 中的 `-portable.exe` 到 `%TEMP%\firefly-astro-manager-update\`，并用 Release 内 `SHA256SUMS.txt` 校验 SHA256；完成后提供「打开所在文件夹 / 稍后 / 立即运行新版并退出」，由你手动替换原便携版文件
- **强制更新**：Release 正文包含 `[重要]`、`[强制更新]` 或 `[mandatory]` 时，弹窗标记「重要更新」且不提供「跳过此版本」
- **跳过版本**：非强制更新可「跳过此版本」，保存到桌面配置 `update.skippedVersion`；自动检查遇到已跳过版本只记录状态、不弹窗，手动检查仍会提示
- **高级设置**：更新通道（stable / beta，beta 允许预发布版本）、自定义 `owner/repo`、GitHub Token（提升 API 限额）、HTTP 代理（同时作用于 `electron-updater` 与便携版直链下载）；配置保存在 `%APPDATA%\Firefly Astro Manager\desktop-config.json` 的 `update` 段
- **开发调试变量**：`AAM_UPDATE_API_BASE` 可指向 mock GitHub API；`AAM_UPDATE_DEV_CONFIG=1` 启用 `forceDevUpdateConfig` 读取 `dev-app-update.yml`

## Web 远程访问与移动端

1. 在电脑上打开「设置 → Web 远程访问」，先设置访问密码（至少 8 位，需填当前密码时说明已设置过）。
2. 勾选「启用远程访问」，按需选择端口（默认 4322）、是否开启只读模式；点击「保存远程访问设置」。
3. 重启服务 / 应用使监听地址生效：桌面版点击「保存并重启应用」，网页版 `Ctrl+C` 后重新 `npm start`。
4. 设置页「访问地址与二维码」会列出本机所有局域网地址并生成二维码；手机连接同一 Wi-Fi 后扫码或输入地址，用访问密码登录即可。
5. Windows 防火墙若拦截访问，用管理员终端执行（端口按实际修改）：

   ```powershell
   netsh advfirewall firewall add rule name="Firefly Astro Manager Web" dir=in action=allow protocol=TCP localport=4322
   ```

> [!WARNING]
> 仅在局域网使用 HTTP + 密码；需要公网访问时，推荐通过 Tailscale、Cloudflare Tunnel 或反向代理（自带 HTTPS）转发到本机端口，**不要把端口直接映射到公网**。忘记密码可关闭软件后删除数据目录 `settings.json` 中的 `web.passwordHash` / `web.passwordSalt` 再重新设置。

- **移动端**：宽度 ≤900px 自动切换为抽屉侧栏（左上角 ☰ 打开），改为页面级滚动 + 吸顶顶栏，卡片与表格不溢出、内容集合等长文本按小标签自动换行，编辑器、弹窗均已适配触屏；支持 PWA「添加到主屏幕」
- **桌面版托盘与开机自启**：关闭窗口默认询问「隐藏到系统托盘 / 退出应用」，可勾选「记住我的选择」；后续可在「设置 → 桌面与托盘」修改关闭行为、开启或关闭「开机自动启动」（默认关闭，开机后直接常驻托盘）

## 打包与发布

打包使用 `electron-builder`，产物输出到 `release/`。

### 本地打包

```powershell
# 安装依赖（含 devDependencies：electron、electron-builder）
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
npm install

# 打包（NSIS 安装包 + 单文件便携版，win x64）
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
$env:ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/"
$env:CSC_IDENTITY_AUTO_DISCOVERY="false"
npm run dist
```

- `ELECTRON_BUILDER_BINARIES_MIRROR` 用于加速下载 nsis / 7zip / winCodeSign 等打包工具
- `CSC_IDENTITY_AUTO_DISCOVERY=false` 跳过代码签名（未配置证书时打包仍会成功，仅提示未签名）
- 首次打包会下载 Electron 运行时与 NSIS 工具，耗时取决于网络
- 仅构建免安装目录（调试用）：`npx electron-builder --win --dir`
- 重新生成图标：修改 `scripts/make-icons.mjs` 后执行 `node scripts/make-icons.mjs`，会同时刷新 `build/icon.ico`、`build/icon.png`、`public/icon.png`

### 打包产物

| 文件 | 说明 |
|---|---|
| `release\Firefly-Astro-Manager-<版本>-setup.exe` | NSIS 安装包：可选安装目录、创建桌面与开始菜单快捷方式、可在系统里卸载 |
| `release\Firefly-Astro-Manager-<版本>-portable.exe` | 单文件便携版：双击即用，无需安装 |
| `release\win-unpacked\Firefly Astro Manager.exe` | 免安装解包目录，可直接运行调试 |
| `release\Firefly-Astro-Manager-<版本>-setup.exe.blockmap` | 增量更新用 blockmap |
| `release\latest.yml` | 更新清单（版本、安装包地址、sha512、大小、发布日期），`electron-updater` 与发布脚本使用 |
| `release\SHA256SUMS.txt` | 发布产物 SHA256 校验文件（由 `npm run release` 生成，便携版下载后校验用） |

### 发布新版本

#### 方式一：上传助手（推荐）

`npm run upload` 会先做安全校验（只允许操作本软件仓库 `huang233893/Firefly-Astro-Manager`，不会上传到任何博客项目仓库），再帮你提交源码并发布 Release：

```powershell
npm run upload                                          # 交互式菜单（上传仓库 / 发布 Release / 两者）
npm run upload -- repo                                  # 只上传源码仓库（git 提交并推送到 main）
npm run upload -- repo --message "feat: 新增功能"        # 自定义提交说明
npm run upload -- release patch --notes "更新说明"       # 只发布 Release（自动升级版本并上传）
npm run upload -- release 1.2.0 --skip-build --notes "…" # 使用已有产物发布
npm run upload -- all patch --notes "更新说明"           # 先上传源码仓库，再发布 Release
npm run upload -- repo --dry-run                        # 只预览将要提交的文件，不提交、不推送
```

- 上传助手会校验 `package.json`、`origin` 远端与暂存文件：不是软件仓库、远端不匹配、或暂存区出现 `node_modules/`、`release/`、`data/`、`.trae/`、日志等文件时会**取消并终止**
- Token 可设置环境变量 `$env:GH_TOKEN`、写入被忽略的 `.trae/gh-token.txt`，或在交互模式下按提示输入（不回显、不保存）

#### 方式二：直接使用发布脚本

1. 在 GitHub 仓库生成具有 **Contents 写权限** 的 Token，并设置环境变量：`$env:GH_TOKEN="ghp_xxx"`。
2. 执行发布脚本（会自动升级版本号 → 打包 → 校验产物 → 生成 `SHA256SUMS.txt` → 创建 Release 并上传全部产物）：

```powershell
npm run release -- patch                                  # 补丁版本 +1 并发布
npm run release -- minor --notes "新增功能…"               # 次版本 +1，自定义更新说明
npm run release -- 1.2.0-beta.1 --prerelease --notes-file CHANGELOG.md
npm run release -- patch --dry-run                        # 只构建并打印发布计划，不上传、不改版本号
```

> [!IMPORTANT]
> 更新说明中的 `[重要]` / `[强制更新]` / `[mandatory]` 会触发强制更新标记。
> 发布失败时脚本会自动恢复 `package.json` 的版本号；重复发布同一版本会复用已有 Release 并覆盖同名资源。

### 版本号管理（统一入口）

版本号**唯一来源**是 `package.json` 的 `version` 字段，其它位置全部自动读取，无需手改：

- Electron 主进程 `app.getVersion()`（关于菜单、软件更新里的当前版本）
- 网页版 `GET /api/app/version`
- 打包产物名 `Firefly-Astro-Manager-<版本>-setup.exe` / `-portable.exe` 与 `latest.yml`
- 发布脚本 `scripts/release.mjs`（自动计算并写回版本号）

推荐用版本管理脚本修改（会同时同步 `package.json` 与 `package-lock.json`）：

```powershell
npm run ver                 # 查看当前版本
npm run ver -- patch        # 1.0.0 → 1.0.1
npm run ver -- minor        # 1.0.0 → 1.1.0
npm run ver -- major        # 1.0.0 → 2.0.0
npm run ver -- set 1.1.0    # 指定版本号
npm run ver -- check        # 校验 package.json 与 package-lock.json 是否一致
```

`npm run release` / `npm run upload -- release` 会自动调用同一套版本逻辑（`scripts/version.mjs`），发布失败时同时恢复两个文件的版本号。

### 打包配置要点（`electron-builder.yml`）

- `asar: false`：不打包成 asar，服务端 ESM 模块、静态资源与子进程调用在解包目录下最稳定
- `files` 仅包含 `electron/`、`server/`、`public/`、`package.json`；排除 `data/`、`scripts/`、`release/`、`.trae/`
- 生产依赖（express、electron-updater、gray-matter、js-yaml、marked、pinyin-pro、typescript）由 electron-builder 自动打入；`electron` 与 `electron-builder` 不会进入安装包
- `publish` 配置指向 GitHub Release（`huang233893/Firefly-Astro-Manager`），打包时生成 `latest.yml`；`npm run dist` 固定带 `--publish never`，只本地构建，上传由 `npm run release` 完成
- 打包后 `resources\app-update.yml` 由 electron-builder 自动生成，`electron-updater` 以此连接更新源
- 应用图标：`build/icon.ico`（多尺寸 16~256，内嵌 PNG）
- 打包后数据目录为 `%APPDATA%\Firefly Astro Manager\data`（不写安装目录，避免权限问题）

## 目录结构

```text
Astro-Ai-Manager/
├─ electron/
│  ├─ main.cjs              # Electron 主进程：单实例、选空闲端口、内嵌服务、窗口、菜单、托盘、退出清理
│  ├─ i18n.cjs              # 主进程多语言：读取语言包，按外观设置 / 系统语言提供 t()
│  ├─ preload.cjs           # 预加载脚本：暴露 window.desktop（选文件夹、重启、语言/主题同步、更新状态订阅等）
│  └─ updater.cjs           # 更新系统：electron-updater 检查/下载/安装、便携版手动替换、代理/Token/通道
├─ themes/                  # 官方内置主题（随包分发，独立于软件代码）
│  ├─ dark/                 # 默认暗色主题（含 theme.json、带注释的 theme.css 模板）
│  └─ light/                # 官方浅色主题
├─ server/
│  ├─ index.js              # Express 入口，导出 startServer({ port, dataDir })；注入首屏主题与语言上下文
│  ├─ settings.js           # 设置读写（含 appearance）、数据目录注入、博客目录校验与自动发现
│  ├─ routes/api.js         # 全部 REST 接口与 SSE 日志流
│  └─ lib/
│     ├─ i18n.js            # 服务端多语言：语言包加载、AsyncLocalStorage 请求语言、t()
│     ├─ themes.js          # 主题扫描与校验、复制/导入/删除/打开目录、安全提供主题资源
│     ├─ fsx.js             # 路径安全、目录遍历、通用工具
│     ├─ frontmatter.js     # frontmatter 解析 / 序列化 / 日期格式化
│     ├─ posts.js           # 文章 CRUD、历史版本、回收站
│     ├─ collections.js     # dynamic / changelog / spec 集合
│     ├─ configs.js         # TS 配置 AST 结构化编辑与源码读写
│     ├─ git.js             # git 命令封装
│     ├─ procs.js           # astro dev/build/preview 进程管理与日志
│     ├─ backup.js          # 快照备份与恢复
│     ├─ validate.js        # 内容体检
│     └─ media.js           # 图片扫描、上传、删除
├─ public/                  # 前端（原生 HTML/CSS/ES Module，无构建步骤）
│  ├─ index.html
│  ├─ icon.png
│  ├─ css/app.css           # 结构与布局（全部视觉值使用主题令牌）
│  ├─ locales/              # 语言包 zh-CN.json / zh-TW.json / en-US.json
│  └─ js/{api,i18n,theme,ui,app,onboarding,update-ui}.js + js/pages/*.js（12 个页面模块，含外观页）
├─ scripts/
│  ├─ make-icons.mjs        # 纯 Node 生成 build/icon.ico、build/icon.png、public/icon.png
│  ├─ publish.mjs           # 上传助手：校验目标仓库 → 提交推送源码 / 发布 Release（防止误上传到博客仓库）
│  ├─ release.mjs           # 发布新版本：升级版本号 → 打包 → 生成 SHA256SUMS → 上传 GitHub Release
│  ├─ version.mjs           # 版本号统一管理：package.json 唯一来源，同步 package-lock.json
│  └─ selftest.mjs          # 接口回归自测脚本（69 项，含多语言与主题用例）
├─ build/                   # 打包资源（icon.ico / icon.png）
├─ docs/wiki/               # 完整项目 Wiki（架构 / API / 数据 / 主题与多语言 / 桌面与更新 / 开发发布 / 排障）
├─ electron-builder.yml     # 打包配置（NSIS + portable + GitHub publish）
├─ package.json
└─ release/                 # 打包产物输出目录（已 gitignore）
```

## 常用接口

远程访问相关：`GET /api/auth/status`、`POST /api/auth/login`、`POST /api/auth/logout`、`POST /api/auth/logout-all`、`POST /api/auth/password`、`GET /api/network`、`POST /api/qrcode`。

| 接口 | 说明 |
|---|---|
| `GET /api/health` | 服务健康检查 |
| `GET /api/app/version` | 当前软件版本（网页版「设置 → 软件更新」展示用） |
| `GET /api/settings` / `PUT /api/settings` | 读取 / 保存设置（切换博客也走这里） |
| `GET /api/discover` | 扫描本机 Astro 博客候选列表 |
| `GET /api/dashboard` | 仪表盘聚合数据 |
| `GET /api/posts` / `POST /api/posts` / `PUT /api/posts` / `DELETE /api/posts` | 文章列表 / 新建 / 保存 / 删除 |
| `GET /api/posts/history` / `POST /api/posts/history/restore` | 历史版本列表 / 整体恢复 |
| `GET /api/configs` / `GET /api/configs/one` / `POST /api/configs/value` / `PUT /api/configs/raw` | 配置列表 / 读取 AST 树 / 结构化写值 / 源码写入 |
| `POST /api/configs/array/insert` / `remove` / `move` | 数组元素级新增 / 删除 / 交换顺序（AST 编辑，保留注释，用于友链等列表） |
| `GET /api/run/stream` | SSE 实时日志（dev/build） |
| `POST /api/run/start` / `POST /api/run/stop` | 启动 / 停止本地运行任务 |
| `GET /api/git/status` / `POST /api/git/commit` / `POST /api/git/push` | git 状态 / 提交 / 推送 |
| `GET /api/validate` | 内容体检 |
| `GET /api/backups` / `POST /api/backups` / `POST /api/backups/restore` | 备份列表 / 创建 / 恢复 |
| `GET /api/appearance` / `PUT /api/appearance` | 读取 / 保存外观设置（语言、主题模式、主题、跟随系统槽位）；GET 公开、PUT 允许只读远程 |
| `GET /api/themes` | 列出官方与自定义主题（含 `preview`、`cssUrl`、`mtime`） |
| `POST /api/themes/duplicate` / `POST /api/themes/import` / `POST /api/themes/open` / `DELETE /api/themes/:id` | 复制官方主题、导入文件夹、打开主题目录、删除自定义主题 |
| `GET /theme-assets/:id/*` | 公开提供主题样式与资源（仅允许主题目录内文件，防目录穿越） |

## 常见问题

1. **首次打开没有自动识别到博客**：在引导页点击「重新扫描」，或用「浏览文件夹…」/手动输入路径；要求目录含 `astro.config.mjs`（或 `.ts/.js/.mts`）与 `src/content`。
2. **本地运行提示找不到 astro**：说明博客目录还没安装依赖，先在博客目录执行一次包管理器安装（如 `pnpm install` 或 `npm install`）。
3. **git 推送失败提示认证**：先在系统终端执行一次 `git config --global credential.helper manager` 并完成一次登录，或改用 SSH 远端。
4. **保存文章报 YAML 序列化自检未通过**：说明某个字段含极特殊的字符，软件会取消写入并返回期望值与实际值，按提示调整该字段即可。
5. **修改预览端口后何时生效**：点击「本地运行 → 启动」时读取最新端口；面板自身端口在桌面版中自动分配，无需配置。
6. **桌面版数据在哪**：`%APPDATA%\Firefly Astro Manager\data`（设置、历史版本、回收站、备份、任务日志）；网页版在项目 `data/` 下。
7. **网页方式与桌面方式数据不互通**：两者数据目录不同（项目 `data/` vs `%APPDATA%`），首次使用桌面版需重新选择一次博客目录。
8. **检查更新提示「未找到 Release」**：说明更新仓库还没有发布任何版本，或 `owner/repo` 填错；用 `npm run release` 发布首个版本，或在设置页「高级设置」改为正确的仓库。
9. **便携版更新后如何替换**：下载完成后在弹窗点击「打开所在文件夹」，把新版本 `Firefly-Astro-Manager-<版本>-portable.exe` 复制到原便携版所在位置替换旧文件即可；也可直接点「立即运行新版并退出」使用临时目录中的新版。
10. **更新检查失败 / 限流**：GitHub API 未登录时限流较低，可在「软件更新 → 高级设置」填写 GitHub Token；网络需要代理时填写代理地址（如 `http://127.0.0.1:7890`）。

---

<div align="center">

**Firefly Astro Manager** · 作者 [Supermini233](https://github.com/huang233893)

如果这个项目对你有帮助，欢迎点一个 ⭐ Star

</div>
