# 排障与 FAQ

[← 返回 Wiki 首页](./Home.md)

本页按功能域汇总常见问题的现象、原因与处理方式。涉及实现原理的部分可跳转 [架构总览](./Architecture.md)、[数据与存储](./Data-and-Storage.md)、[桌面端与自动更新](./Desktop-and-Updates.md)、[主题与多语言](./Themes-and-i18n.md)。

---

## 0. 快速定位

| 检查项 | 方法 |
|---|---|
| 服务是否存活 | 浏览器访问 `http://127.0.0.1:4322/api/health`，正常返回 `{ "ok": true, "time": "..." }` |
| 当前软件版本 | `GET /api/app/version`，或查看侧边栏底部 `vX.Y.Z` |
| 运行日志 | 网页/桌面任务日志位于数据目录 `task.log`（运行页 SSE 实时查看） |
| 桌面端启动报错 | 在终端执行 `npm run desktop` 观察主进程输出；打包版可查看启动错误弹窗内容 |
| 前端错误 | 打开开发者工具（网页版 F12；桌面版可用快捷键或先以网页模式复现）查看 Console / Network |
| 数据目录 | 网页/开发：项目 `data/`；桌面安装版：`%APPDATA%\Firefly Astro Manager\data\` |
| 接口回归 | `node scripts/selftest.mjs`（需先启动服务，详见 [开发与发布](./Development-and-Release.md)） |

---

## 1. 安装、启动与桌面端

| 现象 | 原因 | 处理 |
|---|---|---|
| `node_modules\electron\dist\electron.exe` 不存在 / `npm run desktop` 启动失败 | Electron postinstall 被跳过或下载中断 | 执行 `node node_modules/electron/install.js`，或设置 `ELECTRON_MIRROR` 后重新 `npm install` |
| 依赖安装很慢 / 卡住 | 默认源网络受限 | 设置 `$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"`；打包时再设置 `ELECTRON_BUILDER_BINARIES_MIRROR` |
| 双击桌面程序无窗口 | 上次关闭时选择「隐藏到系统托盘」，或开机自启带 `--hidden` | 查看系统托盘图标，单击恢复窗口，或右键托盘「显示主界面」 |
| 关闭窗口后程序仍在后台 | 关闭行为被设为「隐藏到系统托盘」或勾选了「记住我的选择」 | 设置 → 桌面与托盘修改关闭行为，或右键托盘退出；配置保存在 `desktop-config.json` 的 `closeAction` |
| 启动弹出错误框 / 闪退 | 内嵌服务启动失败（端口占用等）或数据目录无写权限 | 查看错误内容；检查 `%APPDATA%\Firefly Astro Manager` 是否可写；释放冲突端口；用 `npm run desktop` 从终端启动看详细报错 |
| 点击链接没有打开浏览器 | 仅 `http(s)` 外链会被 `shell.openExternal` 打开 | 确认链接协议正确；本地文件路径使用界面中的「打开文件夹 / 打开位置」按钮 |
| 数据目录找不到 | 网页模式与桌面模式数据目录不同 | 网页/开发在项目 `data/`；桌面在 `%APPDATA%\Firefly Astro Manager\data\` |
| 网页版配置好博客，桌面版打开却是引导页 | 两者数据目录独立 | 在桌面版引导页重新选择博客目录（或在设置中重新选择） |

> 桌面端关闭行为、托盘、开机自启与 `desktop-config.json` 字段详见 [桌面端与自动更新](./Desktop-and-Updates.md)。

---

## 2. 端口、远程访问与登录

| 现象 | 原因 | 处理 |
|---|---|---|
| 网页版启动报 `EADDRINUSE` | 4322（或 `PORT` / `settings.port`）被占用 | 关闭占用进程；或设置环境变量 `PORT`；或修改 `settings.json` 的 `port` |
| 桌面版不监听 4322 | 未开启远程访问时桌面版监听 `127.0.0.1` 随机空闲端口 | 正常设计；需要局域网访问请在设置中开启远程访问并重启应用 |
| 开启远程访问保存失败 | 未设置密码或端口不在 1024–65535 | 先设置 ≥8 位访问密码；端口使用 1024–65535 的整数 |
| 手机无法访问局域网地址 | 防火墙拦截 / 不在同一网络 / 未重启服务 | 用管理员终端添加防火墙规则：`netsh advfirewall firewall add rule name="Firefly Astro Manager Web" dir=in action=allow protocol=TCP localport=4322`；确认同一 Wi-Fi；开启远程访问后需重启应用或服务 |
| 本机也需要登录 | 开启了 `web.requireAuthLocal` | 在设置中关闭「本机也需登录」，或用密码登录 |
| 忘记访问密码 | 密码以 `scrypt` 加盐哈希保存，无法找回 | 关闭软件后编辑数据目录 `settings.json`，删除 `web.passwordHash` 与 `web.passwordSalt`，重启后在设置页重新设置密码 |
| 登录提示被锁定 / 429 | 同一 IP 5 分钟内失败 5 次触发限流 | 等待锁定时间结束（响应带 `retryAfterSec`），确认密码后重试 |
| 页面突然回到登录页并提示空闲退出 | 超过 `web.idleMinutes` 无操作，服务端返回 `SESSION_IDLE` | 重新登录即可；可在设置中调整或关闭「无操作自动退出」 |
| 远程只读模式下无法保存 | `web.readOnly` 拦截远程写请求 | 仅允许读取与切换本机外观（`PUT /api/appearance`）；需要修改内容时关闭只读模式或在本机操作 |
| 所有设备登录失效 | 修改密码 / 退出所有设备会递增 `sessionVersion` | 各设备重新登录 |
| 局域网 HTTP 下无法安装 PWA | Service Worker 需要 HTTPS 或 localhost | 局域网 HTTP 仅能使用 manifest；公网/远程建议使用 Tailscale、Cloudflare Tunnel 或反向代理提供 HTTPS |

> 安全提示：不要把监听端口直接映射到公网；远程访问应通过 HTTPS 反向代理或组网工具。详见 [架构总览](./Architecture.md) 的安全模型。

---

## 3. 首次引导与博客目录

| 现象 | 原因 | 处理 |
|---|---|---|
| 首次打开没有识别到博客 | 目录不在扫描范围，或缺少 Astro 博客特征文件 | 引导页点击「重新扫描」；或用「浏览文件夹…」/手动输入路径；目录必须含 `astro.config.mjs`（或 `.ts/.js/.mts`）与 `src/content`（或 `src/content.config.*`） |
| 提示博客目录无效 | 路径不存在或缺少 `astro.config.*` / `src/content` | 选择博客仓库根目录，而不是 `src` 或 `dist` 子目录 |
| 顶部博客切换下拉不显示 | `recentBlogs` 中只有 1 个有效目录 | 至少切换/选择过 2 个不同博客目录后才会出现下拉 |
| 切换博客失败或跳回引导页 | 新目录校验失败，或原目录被删除/移动 | 重新选择有效博客目录；`getSettings()` 会对不存在的 `blogRoot` 自动清空 |
| 想清空当前博客重新引导 | 需要重新选择 | 停止服务，编辑数据目录 `settings.json` 将 `blogRoot` 置为空字符串（或删除该文件会重置全部设置，慎用） |

自动发现扫描规则（深度、时间预算、评分）见 [数据与存储](./Data-and-Storage.md)。

---

## 4. 文章、历史版本与回收站

| 现象 | 原因 | 处理 |
|---|---|---|
| 保存文章报「YAML 序列化自检未通过」 | 某字段包含极特殊字符（日期、多行文本等），gray-matter 回读结果与期望不一致 | 按返回的期望值/实际值调整该字段；软件会取消写入，不会破坏原文件 |
| 编辑器 `Ctrl+S` 没反应 | 焦点不在编辑器或页面有未关闭弹窗 | 点击编辑器后重试，或使用界面保存按钮 |
| 文章列表看不到刚创建的文章 | 草稿筛选 / 搜索词 / 排序过滤 | 检查筛选条件；确认保存成功且文件位于 `src/content/posts/**/*.md` |
| 重命名后 slug 变了 | 重命名会同步重算 slug（中文转拼音） | 如不希望变化，可在编辑器中手动填写 `slug` 字段 |
| 想恢复误删文章 | 默认删除只是移入数据目录 `trash/` | 文章页回收站中恢复；若已永久删除，可从 `data/backups/` 或 `data/history/` 找回 |
| 历史版本缺失 / 数量受限 | 历史保留数量受 `historyLimit` 限制（默认 30） | 在设置中调大上限；重要修改前先手动创建备份 |
| 文章被占用 / 写入失败 | 文件被其他程序锁定或权限不足 | 关闭占用程序；确认对博客目录有读写权限 |

frontmatter 字段顺序、历史与回收站存储格式见 [数据与存储](./Data-and-Storage.md)。

---

## 5. 配置中心与友链

| 现象 | 原因 | 处理 |
|---|---|---|
| 配置页提示语法校验失败（422） | 编辑后的 TypeScript 无法通过 `ts.transpileModule` 语法校验 | 按错误位置修正语法；软件不会写入非法文件 |
| 保存配置后注释或格式丢失 | 使用了「源码模式」整文件保存，或修改的配置文件不在支持范围 | 优先使用结构化字段 / 数组操作（AST 替换会保留注释与 import）；源码模式需自行保持格式 |
| 友链新增 / 排序无效 | 目标文件或导出数组不符合解析预期 | 确认 `src/config/friendsConfig.ts` 导出 `friendsConfig` 数组，且写入前通过语法校验 |
| 敏感字段显示为空 / 被遮蔽 | 配置中心对 token / password 等字段默认隐藏显示 | 这是界面展示行为；点击编辑可重新填写，注意不要在不信任的设备上暴露 |
| 修改不生效 | 博客开发服务器未刷新，或改错了配置文件 | 重启/刷新 Astro 开发服务；确认改的是博客实际使用的 `src/config/*.ts` |
| 原文件损坏想回滚 | 配置写入前会备份原文件 | 到数据目录 `history/config/` 查找备份并人工恢复 |

配置中心支持的文件、分组、AST 行为与备份位置见 [数据与存储](./Data-and-Storage.md)。

---

## 6. 本地运行（dev / build / preview）

| 现象 | 原因 | 处理 |
|---|---|---|
| 启动提示找不到 Astro | 博客目录未安装依赖，缺少 `node_modules/astro/bin/astro.mjs` | 在博客目录执行一次 `pnpm install` 或 `npm install`；本软件直接调用该入口，不依赖 pnpm 命令 |
| 启动后立即退出 / 报错 | 博客配置错误、端口占用、缺少环境变量 | 在运行页查看日志，或看数据目录 `task.log`；在博客目录手动执行 `astro dev` 排查 |
| 预览端口无法访问 | 预览服务未启动或端口与 `previewPort` 不一致 | 点击探测预览端口；修改 `previewPort` 后，在「本地运行」重新启动任务生效 |
| 无法停止任务 | 子进程树残留 | 点击停止（Windows 使用 `taskkill /T /F` 结束进程树）；仍无法结束时在任务管理器结束对应 Node 进程 |
| 刷新页面后日志为空 | 日志在内存缓冲中，页面重连会先收到 `snapshot` | 重连 SSE 会自动收到最新状态与缓冲；历史完整日志在 `task.log` |
| 修改端口后仍访问旧端口 | 设置修改不会自动重启正在运行的任务 | 停止并重新启动 `preview` |

启动命令解析、SSE 事件与日志格式见 [数据与存储](./Data-and-Storage.md) 与 [API 参考](./API-Reference.md)。

---

## 7. Git 上传

| 现象 | 原因 | 处理 |
|---|---|---|
| 提示 `git` 不可用 / 命令失败 | 系统未安装 Git 或未加入 PATH | 安装 Git for Windows 并重新打开终端/软件，确认 `git --version` 可用 |
| 推送失败：认证失败 | 未配置凭据或 Token 失效 | 先在系统终端执行 `git config --global credential.helper manager` 并完成一次登录；或在 Git 页保存 GitHub Token 到系统凭据管理器；或改用 SSH 远端（页面提供一键切换与 SSH 公钥信息） |
| 推送失败但提示本地提交已保存 | 提交成功、远端认证/网络失败 | 本地 commit 不会丢；修复认证或网络后在 Git 页重新推送即可 |
| 拉取冲突 / 工作区不干净 | 远端有新提交且本地有未提交修改 | 先提交或暂存本地变更，再执行拉取；按 Git 提示解决冲突 |
| 仓库分支显示不对 | 空仓库或默认分支不是 `main` | 软件会通过 `symbolic-ref` 回退识别分支；可在设置 / Git 页设置远端与分支 |
| 提交作者信息错误 | 未配置提交身份 | 在 Git 页设置 `user.name` / `user.email` |
| 仓库未初始化 | 博客目录不是 Git 仓库 | 在 Git 页点击初始化仓库，再设置远端 |

Git 命令封装、凭据存储与认证错误识别见 [数据与存储](./Data-and-Storage.md)。

---

## 8. 图片资源与备份

| 现象 | 原因 | 处理 |
|---|---|---|
| 上传图片失败 / 413 | 单张超过 15MB，或请求体超过 40MB 限制 | 压缩图片到 15MB 以下 |
| 上传提示仅支持图片 | 扩展名不在支持列表 | 支持 png / jpg / jpeg / webp / avif / gif / svg / ico / bmp |
| 无法删除图片 | 图片在文章 / 说说 / 页面中被引用 | 界面会显示引用计数，需勾选强制删除；或先移除引用 |
| 图片列表为空 | 博客缺少 `public` 或 `src/assets` 目录 | 确认博客目录结构；上传时系统会自动创建所需目录 |
| 备份恢复后内容不对 | 恢复会用备份覆盖当前内容 | 恢复前系统会自动再备份当前状态，可从自动生成的新备份恢复；建议恢复前确认备份时间 |
| 备份列表为空 / 创建失败 | 数据目录或博客目录权限不足，或博客缺少可备份内容 | 检查写权限；查看接口返回的错误详情 |
| 想整体迁移数据 | 需要同时带走设置、历史、备份、自定义主题 | 关闭软件后复制整个数据目录；博客本身通过 Git 或文件复制迁移 |

媒体与备份的目录、清单格式见 [数据与存储](./Data-and-Storage.md)。

---

## 9. 主题与外观

| 现象 | 原因 | 处理 |
|---|---|---|
| 外观页看不到自定义主题 | 目录位置不对、缺少 `theme.json` / `theme.css`、清单非法或目录名与 id 不一致 | 放到 `data/themes/<id>/`，确保 `theme.json` 的 `id` 与目录名一致、`colorScheme` 为 `dark/light`、`theme.css` 存在；查看服务端控制台是否有校验日志；刷新或等待约 3 秒热重载 |
| 主题 id 无法保存 / 复制失败 | id 不满足 `^[a-z0-9][a-z0-9-]{1,39}$`（2–40 位小写字母/数字/连字符），或与官方/已有主题冲突 | 换一个合法且未占用的 id |
| 导入主题失败 | 源文件夹缺少合法清单或 CSS，或 id 与官方主题/已有自定义主题冲突 | 修正源目录后重试；不要导入 id 为 `dark` / `light` 的主题 |
| 主题显示异常 / 部分区域无样式 | `theme.css` 漏定义令牌，或 CSS 语法错误 | 以 `themes/dark/theme.css` / `themes/light/theme.css` 为模板补齐 97 个令牌；检查 CSS 语法 |
| 自定义主题背景图不显示 | 资源未放在 `assets/` 下，或使用了非法路径 | 仅 `theme.css` 与 `assets/` 可被 `/theme-assets/:id/*` 访问；CSS 中写相对路径如 `url(assets/bg.png)` |
| 切换系统深浅色后底色不更新 | 主题缺少 `preview.bg`，或未使用跟随系统模式 | 补全 `preview.bg`；在「外观」选择「跟随系统」并指定深/浅槽位主题 |
| 删除主题后界面异常 | 删除的是当前正在使用的主题 | 服务端会自动将引用回退到 `dark` / `light`；刷新外观页确认 |
| 只读远程无法新建/删除主题 | 主题写操作受只读模式限制 | 只读远程只允许切换外观（含已安装主题）；在桌面/本机操作主题管理 |
| 修改 `theme.css` 后不生效 | 浏览器缓存或热重载尚未触发 | 等待约 3 秒或窗口重新聚焦，或点击「重新加载」；仍不生效可强制刷新页面 |

主题清单字段、全部令牌、热重载与 API 详见 [主题与多语言](./Themes-and-i18n.md)。

---

## 10. 多语言

| 现象 | 原因 | 处理 |
|---|---|---|
| 界面出现原始 key（如 `posts.xxx`） | 当前语言包缺少该 key，且 `zh-CN` 也缺失 | 在三份语言包中补齐 key；确认 JSON 合法 |
| 部分文案仍是旧语言 / 混合语言 | 语言切换后页面需要刷新，或浏览器缓存了旧语言包 | 外观页切换语言会自动刷新；若手动改文件，清除 `localStorage` 中的 `aam.locale.*` 缓存并刷新 |
| 服务端报错语言与界面不一致 | 请求缺少 `X-AAM-Lang` 或服务端设置语言不同 | 正常前端请求会自动携带 `X-AAM-Lang`；第三方调用请显式加该请求头或 `Accept-Language` |
| 跟随系统语言判断不符合预期 | 浏览器 / 系统语言标签归一化规则 | `zh-TW/zh-HK/zh-MO/zh-Hant` → 繁體中文，其他 `zh*` → 简体中文，`en*` → English；可在外观页手动指定语言 |
| 桌面托盘 / 对话框语言未更新 | 主进程语言未同步 | 切换语言后前端会调用 `window.desktop.setLocale()`；若未生效，重启桌面应用 |
| 修改语言后首屏闪烁 | 语言包缓存缺失（首次使用该语言） | 在外观页切换时前端会先预取并缓存目标语言包；可刷新一次让缓存写入 |

新增文案 / 新增语言步骤见 [主题与多语言](./Themes-and-i18n.md)。

---

## 11. 自动更新

| 现象 | 原因 | 处理 |
|---|---|---|
| 检查更新提示「未找到 Release」 | 仓库尚未发布任何 Release，或自定义 `owner/repo` 错误 | 使用 `npm run release` 发布版本，或在「设置 → 软件更新 → 高级设置」修正仓库 |
| 检查更新 403 / 限流 | GitHub API 未登录限额较低 | 在高级设置填写 GitHub Token（仅用于提高 API 限额，保存在本机 `desktop-config.json`） |
| 网络超时 / 无法连接 GitHub | 需要代理 | 在高级设置填写 HTTP 代理（如 `http://127.0.0.1:7890`），同时作用于更新检查与便携版下载 |
| 收不到 beta 版本 | 更新通道为 stable | 将更新通道改为 beta；或检查 Release 是否为 prerelease |
| 自动检查不弹窗 | 当前版本已是最新、已跳过该版本，或自动检查间隔未到 | 手动在「设置 → 软件更新」或托盘/菜单「检查更新」触发；「跳过此版本」只影响自动检查 |
| 弹窗没有「跳过此版本」 | Release 说明包含 `[重要]` / `[强制更新]` / `[mandatory]` | 强制更新不允许跳过，按提示下载安装 |
| 安装版下载完成但无法安装 | 权限不足或安装包被安全软件拦截 | 以合适权限运行；检查安全软件；安装版会退出并静默安装后重启 |
| 便携版更新后还是旧版 | 便携版不会自动覆盖自身，需要手动替换 | 下载完成后点击「打开所在文件夹」，用新 `Firefly-Astro-Manager-<版本>-portable.exe` 替换旧文件；或点击「立即运行新版并退出」 |
| 便携版提示校验失败 | `SHA256SUMS.txt` 缺失或不匹配，或下载损坏 | 重新检查更新；确认 Release 同时上传了 `SHA256SUMS.txt` 与 `-portable.exe` |
| 开发模式无法检查更新 | Electron 开发模式默认不读取 `app-update.yml` | 设置 `AAM_UPDATE_DEV_CONFIG=1` 并使用 `dev-app-update.yml`；可用 `AAM_UPDATE_API_BASE` 指向 mock GitHub API 调试 |
| 想重新接收已跳过的版本 | `update.skippedVersion` 已保存 | 删除 `desktop-config.json` 中 `update.skippedVersion`，或等待更高版本发布（手动检查仍会提示已跳过版本） |

更新状态机、便携版流程与配置字段详见 [桌面端与自动更新](./Desktop-and-Updates.md)。

---

## 12. 自测、打包与发布

| 现象 | 原因 | 处理 |
|---|---|---|
| `selftest.mjs` 报连接失败 | 服务未启动或端口不是 4322 | 先 `npm start`；或设置 `$env:BASE="http://127.0.0.1:<port>/api"` |
| 自测文章数断言失败（期望 84） | 测试脚本写死了演示博客路径 `D:\Astroblogtest` 与文章总数 84 | 换成你自己的测试博客，或按实际修改脚本中的 `BLOG` 与断言后再运行 |
| 自测结束有残留文件 | 中途失败或进程被强制终止 | 检查 `src/content/posts/__selftest__/`、`.git`、`public/uploads` 与 `.trae/tmpgit` 等测试临时物并手动清理 |
| 打包失败：下载 Electron / NSIS 工具失败 | 网络受限 | 设置 `ELECTRON_MIRROR` 与 `ELECTRON_BUILDER_BINARIES_MIRROR`；重试 `npm run dist` |
| 打包提示未签名 / 证书警告 | 未配置代码签名证书 | 设置 `$env:CSC_IDENTITY_AUTO_DISCOVERY="false"` 跳过签名，不影响本地打包 |
| 发布脚本报 401 / 403 | `GH_TOKEN` 缺失、过期或权限不足 | 重新生成具有 Contents 写权限的 Token；设置 `$env:GH_TOKEN` 或在 `.trae/gh-token.txt` 提供；确认仓库为 `huang233893/Firefly-Astro-Manager` |
| 版本号不一致 | 手动改了 `package.json` 没同步 lock | 执行 `npm run ver -- check`，必要时 `npm run ver -- set <版本>` 同步 `package.json` 与 `package-lock.json` |
| 上传助手拒绝提交 | 暂存区包含被禁止路径（`node_modules/`、`release/`、`data/`、`.trae/`、日志等）或远端不匹配 | 取消暂存这些文件后重试；用 `--dry-run` 先预览 |
| 重复发布同一版本 | Release 已存在 | 发布脚本会复用已有 Release 并覆盖同名资源；确保产物版本一致 |

完整脚本参数、发布清单与回滚行为见 [开发与发布](./Development-and-Release.md)。

---

## 13. 重置与数据安全建议

- **优先备份**：任何手工修改数据目录或博客文件前，先复制 `data/` 或使用软件内备份功能。
- **仅重置设置**：停止服务后删除/重命名数据目录 `settings.json`，重启会生成默认设置（会丢失博客路径、外观偏好与远程访问配置）。
- **仅重置访问密码**：删除 `settings.json` 中 `web.passwordHash`、`web.passwordSalt` 后重启重新设置。
- **仅重置主题偏好**：删除 `settings.json` 的 `appearance` 段，重启回退到默认暗色 + 跟随系统语言。
- **清理前端缓存**：浏览器开发者工具 → Application → Local Storage 删除 `aam.locale.*` / `aam.appearance`；必要时注销 Service Worker 并硬刷新。
- **不要**把整个 `data/` 或 `desktop-config.json` 分享给他人：可能包含 Git Token、远程访问配置、会话密钥与个人绝对路径。

---

[← 返回 Wiki 首页](./Home.md) · 相关页面：[架构总览](./Architecture.md) · [数据与存储](./Data-and-Storage.md) · [桌面端与自动更新](./Desktop-and-Updates.md) · [开发与发布](./Development-and-Release.md)
