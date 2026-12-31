# Firefly Astro Manager 项目 Wiki

> 面向 Firefly 主题 Astro 博客的本地运维面板 —— 桌面端优先、本地优先、数据不出本机。

[![Release](https://img.shields.io/github/v/release/huang233893/Firefly-Astro-Manager?style=flat-square&label=release&color=3f8cff)](https://github.com/huang233893/Firefly-Astro-Manager/releases)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-0078D6?style=flat-square)](#)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A520-339933?style=flat-square&logo=nodedotjs&logoColor=white)](#)

作者：**Supermini233** · 仓库：[huang233893/Firefly-Astro-Manager](https://github.com/huang233893/Firefly-Astro-Manager) · 当前文档对应版本：**1.2.0**

---

## 项目简介

Firefly Astro Manager 是一个用来管理 **Firefly 主题 Astro 博客** 的本地软件。它直接读写博客仓库里的 `src/content`、`src/config`、`public`、`src/assets` 等文件，通过本机 `git` 命令完成发布，不依赖任何云端服务。

它同时提供两种运行形态：

| 形态 | 入口 | 适用场景 |
|---|---|---|
| **桌面程序** | `npm run desktop` 或安装包 | 日常本地运维：托盘常驻、开机自启、自动更新、文件夹选择、系统凭据等桌面能力 |
| **网页面板** | `npm start` → `http://127.0.0.1:4322/` | 开发调试，以及通过局域网 / 组网工具在手机、平板上远程管理 |

两种形态共用同一套 Express 服务与前端界面；桌面程序会在主进程内嵌启动 Express，并监听随机回环端口，因此无需额外部署。

---

## 文档导航

| 文档 | 内容 |
|---|---|
| **首页（当前页）** | 项目定位、能力总览、文档索引、快速开始、仓库地图 |
| [架构总览](./Architecture.md) | 进程与运行时模型、启动时序、中间件管道、核心数据流、安全模型、扩展点与设计取舍 |
| [前端与页面](./Frontend-and-Pages.md) | 无构建前端架构、启动流程、hash 路由、核心模块、12 个页面逐页说明、样式与响应式、PWA |
| [API 参考](./API-Reference.md) | 84 个接口的完整清单：方法、路径、参数、响应、权限、错误码、SSE 与调用示例 |
| [数据与存储](./Data-and-Storage.md) | 应用数据目录与博客目录、`settings.json` 全字段、文章 / 集合 / 配置 / 媒体 / 备份 / Git / 主题的磁盘约定与校验规则 |
| [主题与多语言](./Themes-and-i18n.md) | 完整主题编写指南（清单字段、全部 CSS 令牌、覆盖与资源规则、热重载）与 i18n 架构、命名空间、新增语言步骤 |
| [桌面端与自动更新](./Desktop-and-Updates.md) | Electron 生命周期、窗口 / 托盘 / 关闭行为、`window.desktop` API、更新状态机、安装版与便携版更新流程、打包配置 |
| [开发与发布](./Development-and-Release.md) | 本地开发、npm 脚本、版本管理、发布脚本、上传助手、自测与发布检查清单 |
| [排障与 FAQ](./Troubleshooting.md) | 常见故障定位：启动 / 端口 / 登录 / 更新 / Git / 主题 / 多语言 / 运行与打包 |

> 每个子页面顶部都有返回本页的链接，页脚附相关页面跳转。阅读完整文档建议从 [架构总览](./Architecture.md) 开始。

---

## 核心能力

| 模块 | 能力摘要 |
|---|---|
| 📊 **仪表盘** | 文章总数 / 草稿 / 置顶 / 加密统计、分类与标签分布、最近更新、Git 状态、环境信息、快捷入口 |
| 📝 **文章管理** | 新建 / 编辑 / 重命名 / 复制 / 删除（回收站或永久）、Markdown 预览、草稿筛选、搜索、历史版本对比与恢复 |
| 💬 **说说与日志** | `dynamic` 动态说说、`changelog` 更新日志、`spec` 固定页面的增删改 |
| 🔗 **友链管理** | 友链卡片增删改、上下移、启用开关、筛选排序、粘贴申请文本自动解析、友链页设置与说明编辑 |
| ⚙️ **配置中心** | 基于 TypeScript AST 的结构化编辑 `src/config/*.ts`：对象字段、顶层数组、源码模式；保留注释与格式 |
| 🖼️ **图片资源** | 浏览 `public` / `src/assets` 图片、上传、引用计数、复制 Markdown 链接、引用保护删除 |
| ✅ **内容体检** | 检查 frontmatter、日期、封面、重复标题 / slug / 标签、空正文、依赖与 Git 状态等 |
| 🚀 **Git 上传** | 初始化、远端与身份、暂存 / diff / 提交 / 推送 / 拉取 / 历史；Token 进入系统凭据管理器，支持切换 SSH |
| ▶️ **本地运行** | 启动 `astro dev` / `build` / `preview`、实时日志（SSE）、停止进程、预览端口探测 |
| 💾 **备份恢复** | 一键备份内容与配置、恢复、删除；恢复前自动再次备份当前状态 |
| 📱 **Web 远程访问** | 访问密码、只读模式、局域网地址与二维码、会话滑动过期、无操作自动退出、退出所有设备 |
| 🌐 **多语言与主题** | 简体中文 / 繁體中文 / English；独立主题文件与令牌系统，官方 `dark` / `light`，支持复制 / 导入 / 热重载 |
| 🪟 **桌面增强** | 托盘常驻、关闭行为询问、开机自启、单实例、主题底色同步、自动更新（安装版静默安装 / 便携版手动替换） |

---

## 快速开始

### 环境要求

- Windows 10 / 11 x64
- Node.js ≥ 20（使用安装包运行时无需安装）
- `git` 已加入 PATH（使用 Git 上传功能时）
- 目标博客需包含 `astro.config.mjs`（或 `.ts/.js/.mts`）与 `src/content`

### 源码运行

```powershell
git clone https://github.com/huang233893/Firefly-Astro-Manager.git
cd Firefly-Astro-Manager
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
npm install

npm run desktop     # 桌面开发模式
npm start           # 网页模式：http://127.0.0.1:4322/
```

### 接口回归自测

```powershell
npm start                    # 终端 A：启动服务
node scripts/selftest.mjs    # 终端 B：运行 69 项接口回归检查
```

> 自测脚本默认连接 `http://127.0.0.1:4322`，并假定目标博客目录为 `D:\Astroblogtest`、文章总数为 84；详见 [开发与发布](./Development-and-Release.md)。

---

## 技术栈

| 层 | 技术 | 说明 |
|---|---|---|
| 桌面壳 | Electron 45（CJS） | 单实例、托盘、窗口状态、开机自启、自动更新 |
| 服务端 | Node.js ≥ 20 + Express 4（ESM） | REST API、SSE 日志、静态资源、服务端渲染首屏主题注入 |
| 前端 | 原生 HTML / CSS / ES Modules | **无构建步骤**、无框架、hash 路由、按页面动态 `import()` |
| 内容解析 | `gray-matter`、`js-yaml`、`marked`、`pinyin-pro` | frontmatter 读写、YAML 序列化自检、Markdown 预览、中文 slug 生成 |
| 配置编辑 | TypeScript Compiler API | AST 节点级替换，保留注释与排版，写入前做语法校验 |
| 存储 | JSON 文件 + 文件系统 + 本机 `git` | 无数据库；设置、历史、回收站、备份、主题均在数据目录 |
| 远程访问 | `scrypt` 密码哈希、HMAC 签名 Cookie | 本机回环免登录；远程登录、限流、只读、空闲超时 |
| 主题 | CSS Custom Properties | 视觉规则全部在 `themes/<id>/theme.css`，逻辑与主题解耦 |
| 多语言 | 扁平 JSON 语言包 | 前端运行时、服务端 `AsyncLocalStorage`、Electron 主进程三端共享语言包 |
| 发布 | `electron-builder` + 自研脚本 | NSIS 安装版 + 单文件便携版、`latest.yml`、`SHA256SUMS.txt` |

---

## 系统架构简图

```mermaid
flowchart TD
  subgraph Desktop["桌面形态（Electron）"]
    M["Electron 主进程 main.cjs<br/>单实例 / 托盘 / 窗口 / 更新"]
    P["preload.cjs<br/>window.desktop"]
    R["Chromium 渲染进程<br/>加载 http://127.0.0.1:随机端口"]
    M --> P --> R
  end

  subgraph Web["网页形态"]
    W["浏览器 / 手机浏览器"]
  end

  subgraph Server["内嵌 Express 服务（与 Electron 主进程同进程 / 或独立 Node 进程）"]
    MW["中间件：JSON 解析 → 语言 → 认证 → 只读 → NO_BLOG"]
    API["routes/api.js<br/>84 个 REST / SSE 接口"]
    LIB["server/lib/*<br/>posts / configs / git / procs / backup / themes ..."]
    MW --> API --> LIB
  end

  subgraph Storage["数据与目标博客"]
    D["应用数据目录<br/>settings.json / history / trash / backups / themes"]
    B["Astro 博客仓库<br/>src/content / src/config / public / .git"]
  end

  R -->|HTTP / SSE| MW
  W -->|HTTP / SSE| MW
  LIB --> D
  LIB --> B
  M -->|外部进程| G["git / astro dev|build|preview"]
  M -->|更新| GH["GitHub Releases"]
```

更详细的进程模型、启动顺序与请求管道见 [架构总览](./Architecture.md)。

---

## 仓库地图

```text
Astro-Ai-Manager/
├─ electron/                 # 桌面主进程（CJS）
│  ├─ main.cjs               # 单实例、内嵌服务、窗口、菜单、托盘、IPC、生命周期
│  ├─ preload.cjs            # 暴露 window.desktop
│  ├─ updater.cjs            # 自动更新（electron-updater + 便携版流程）
│  └─ i18n.cjs               # 主进程多语言
├─ server/                   # Express 服务端（ESM）
│  ├─ index.js               # 应用装配、中间件管道、首屏注入、startServer()
│  ├─ settings.js            # 设置、数据目录、博客目录校验与发现
│  ├─ routes/api.js          # 全部 REST / SSE 路由
│  └─ lib/                   # posts / collections / configs / git / procs / backup / validate / media / themes / auth / i18n / frontmatter / fsx
├─ public/                   # 前端（无构建）
│  ├─ index.html
│  ├─ css/app.css            # 布局结构 + CSS 令牌引用
│  ├─ locales/               # zh-CN / zh-TW / en-US 语言包
│  ├─ js/                    # api / app / ui / i18n / theme / login / session / onboarding / update-ui
│  └─ js/pages/              # 12 个页面模块（含外观页）
├─ themes/                   # 官方主题（dark / light）
├─ scripts/                  # make-icons / version / release / publish / selftest
├─ docs/wiki/                # 本 Wiki
├─ build/                    # 打包图标
├─ electron-builder.yml      # NSIS + portable + GitHub publish
├─ package.json              # 版本唯一来源与 npm scripts
└─ data/                     # 开发/网页模式数据目录（gitignore）
```

各目录职责与模块边界详见 [架构总览](./Architecture.md)；数据目录内部结构见 [数据与存储](./Data-and-Storage.md)。

---

## 数据位置速查

| 场景 | 位置 |
|---|---|
| 网页 / 开发模式数据 | 项目根目录 `data/`（`settings.json`、`history/`、`trash/`、`backups/`、`themes/`、`task.log` 等） |
| 桌面安装版数据 | `%APPDATA%\Firefly Astro Manager\data\` |
| 桌面配置 | `%APPDATA%\Firefly Astro Manager\desktop-config.json`（关闭行为、自动启动、更新配置等） |
| 窗口状态 | `%APPDATA%\Firefly Astro Manager\window-state.json` |
| 目标博客 | 由 `settings.json` 的 `blogRoot` 指定（首次启动在引导页选择） |

> 网页模式与桌面模式的数据目录互相独立，首次使用桌面版需要重新选择一次博客目录。

---

## 设计原则与已知边界

- **本地优先**：所有数据、历史、备份、主题与凭据都留在本机；仅在检查更新时访问 GitHub。
- **无构建前端**：修改 `public/` 下文件后刷新即可生效，不引入打包器与新依赖。
- **主题与功能分离**：`public/css/app.css` 只保留结构布局并引用 `var(--token)`；具体视觉由主题文件提供。
- **写入安全**：文章写入前做 frontmatter 序列化回读自检；配置写入前做 AST 语法校验与备份；路径接口做目录前缀校验。
- **三语同步**：所有界面与提示文案必须在三份语言包中保持 key 与占位符一致；缺失回退简体中文。
- **主要边界**：桌面端仅提供 Windows 10/11 x64 产物；Git、Astro 运行依赖本机安装的 `git` 与博客自身的 `node_modules`；运行任务日志 / Git 原始输出为外部程序输出，不做翻译。

---

## 相关链接

- 源码仓库：[https://github.com/huang233893/Firefly-Astro-Manager](https://github.com/huang233893/Firefly-Astro-Manager)
- 下载安装：[Releases](https://github.com/huang233893/Firefly-Astro-Manager/releases/latest)
- 问题反馈：[Issues](https://github.com/huang233893/Firefly-Astro-Manager/issues)
- 作者主页：[Supermini233](https://github.com/huang233893)
- 返回项目：[README.md](../../README.md)
