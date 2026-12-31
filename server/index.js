import express from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  APP_ROOT,
  DATA_DIR,
  ensureDataDirs,
  getBlogRoot,
  getSettings,
  resolveListenOptions,
  setDataDir,
} from "./settings.js";
import { authState, checkSessionIdle, clearSessionCookie, dropSession, touchSession } from "./lib/auth.js";
import { localeMiddleware, t } from "./lib/i18n.js";
import { listThemes, resolveThemeAsset } from "./lib/themes.js";
import apiRouter from "./routes/api.js";

/** 无需登录即可访问的接口（登录状态查询、登录、健康检查） */
const AUTH_OPEN_PATHS = [/^\/api\/health$/, /^\/api\/auth\/(status|login)$/];

/** 未选择博客目录时仍然允许访问的接口 */
const NO_BLOG_OPEN_PATHS = [
  ...AUTH_OPEN_PATHS,
  /^\/api\/settings$/,
  /^\/api\/appearance$/,
  /^\/api\/themes(\/.*)?$/,
  /^\/api\/discover(\/.*)?$/,
  /^\/api\/network$/,
  /^\/api\/qrcode$/,
  /^\/api\/auth\/.*$/,
];

/** 登录前即可读取的外观信息（不包含敏感数据） */
const PUBLIC_GET_PATHS = [/^\/api\/appearance$/, /^\/api\/themes$/];

const INDEX_FILE = path.join(APP_ROOT, "public", "index.html");

/** 根据当前外观设置生成首屏主题 <link> 与 theme-color，避免刷新时主题闪烁 */
function buildThemeLinks() {
  const appearance = getSettings().appearance || {};
  const themes = listThemes();
  const byId = new Map(themes.map((item) => [item.id, item]));
  const safe = (id, fallback) => byId.get(id) || byId.get(fallback) || themes[0] || null;
  if (appearance.mode === "system") {
    const dark = safe(appearance.systemDarkTheme, "dark");
    const light = safe(appearance.systemLightTheme, "light") || dark;
    const darkId = dark?.id || "dark";
    const lightId = light?.id || darkId;
    const links =
      `<link rel="stylesheet" data-aam-theme="${darkId}" href="/theme-assets/${darkId}/theme.css" media="(prefers-color-scheme: dark)">` +
      `<link rel="stylesheet" data-aam-theme="${lightId}" href="/theme-assets/${lightId}/theme.css" media="(prefers-color-scheme: light)">`;
    const darkBg = dark?.preview?.bg || "#0a0c11";
    const lightBg = light?.preview?.bg || darkBg;
    const metas =
      `<meta name="theme-color" content="${darkBg}" media="(prefers-color-scheme: dark)">` +
      `<meta name="theme-color" content="${lightBg}" media="(prefers-color-scheme: light)">`;
    return { links, metas };
  }
  const theme = safe(appearance.theme, "dark");
  const id = theme?.id || "dark";
  return {
    links: `<link rel="stylesheet" data-aam-theme="${id}" href="/theme-assets/${id}/theme.css">`,
    metas: `<meta name="theme-color" content="${theme?.preview?.bg || "#0a0c11"}">`,
  };
}

function sendIndexHtml(res) {
  try {
    let html = fs.readFileSync(INDEX_FILE, "utf8");
    const themeHead = buildThemeLinks();
    html = html.replace("<!-- THEME_LINKS -->", themeHead.links);
    html = html.replace(/<meta name="theme-color" content="[^"]*"\s*\/?>/, themeHead.metas);
    const lang = getSettings().appearance?.language;
    if (lang && ["zh-CN", "zh-TW", "en-US"].includes(lang)) {
      html = html.replace(/<html lang="[^"]*">/, `<html lang="${lang}">`);
    }
    res.type("html").send(html);
  } catch (error) {
    res.status(500).type("text/plain").send(error.message);
  }
}

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  // 图片以 base64 data URL 上传（上限 15MB → base64 约 20MB），这里放宽到 40MB
  app.use(express.json({ limit: "40mb" }));
  app.use((req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.use(localeMiddleware);

  // 主题静态资源（theme.css 与 assets/），无需登录即可读取，保证登录页也能正常套用主题
  app.get("/theme-assets/:id/*", (req, res) => {
    const abs = resolveThemeAsset(req.params.id, req.params[0]);
    if (!abs) {
      res.status(404).type("text/plain").send("Theme asset not found");
      return;
    }
    res.sendFile(abs);
  });

  // 远程访问认证：本机回环免登录，其他来源必须携带有效会话；只读模式下禁止远程写操作
  app.use("/api", (req, res, next) => {
    const full = `/api${req.path}`;
    const publicGet = req.method === "GET" && PUBLIC_GET_PATHS.some((re) => re.test(full));
    if (AUTH_OPEN_PATHS.some((re) => re.test(full)) || publicGet) {
      next();
      return;
    }
    const state = authState(req);
    if (!state.authenticated) {
      res.status(401).json({
        error: t("server.auth.unauthorized"),
        code: "UNAUTHORIZED",
      });
      return;
    }
    // 无操作自动退出：会话空闲超时则要求重新登录，否则刷新最近活动时间（滑动过期）
    if (state.session) {
      const idle = checkSessionIdle(state.session, req);
      if (idle.idle) {
        dropSession(state.session.sid);
        clearSessionCookie(res);
        res.status(401).json({
          error: t("server.auth.sessionIdle"),
          code: "SESSION_IDLE",
        });
        return;
      }
      touchSession(state.session, req);
    }
    const web = getSettings().web || {};
    const isWrite = !["GET", "HEAD", "OPTIONS"].includes(req.method);
    // 外观偏好只影响当前设备的显示，不属于博客内容修改，只读远程也允许保存
    const appearanceWrite = req.method === "PUT" && full === "/api/appearance";
    if (web.readOnly && !state.loopback && isWrite && !appearanceWrite) {
      res.status(403).json({
        error: t("server.auth.readOnly"),
        code: "READ_ONLY",
      });
      return;
    }
    next();
  });

  // 首次启动尚未选择博客目录时，除白名单接口外统一返回 NO_BLOG，引导前端进入引导页
  app.use("/api", (req, res, next) => {
    const full = `/api${req.path}`;
    if (NO_BLOG_OPEN_PATHS.some((re) => re.test(full))) {
      next();
      return;
    }
    if (!getBlogRoot()) {
      res.status(400).json({
        error: t("server.common.noBlog"),
        code: "NO_BLOG",
      });
      return;
    }
    next();
  });

  app.use("/api", apiRouter);
  app.use(express.static(path.join(APP_ROOT, "public"), { index: false }));
  app.use((req, res) => {
    if (req.path.startsWith("/api/")) {
      res.status(404).json({ error: t("server.common.apiNotFound", { path: req.path }) });
      return;
    }
    sendIndexHtml(res);
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    const status = error.status || 500;
    if (status >= 500) console.error("[API ERROR]", error);
    res.status(status).json({
      error: error.message || t("server.common.internalError"),
      detail: error.detail || null,
      // hint 可能挂在 error 上，也可能放在 detail.hint 里
      hint: error.hint || error.detail?.hint || null,
    });
  });

  return app;
}

/** 获取本机局域网 IPv4 地址 */
export function lanAddresses() {
  const list = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const addr of addrs || []) {
      if (addr.family === "IPv4" && !addr.internal) list.push({ name, address: addr.address });
    }
  }
  return list;
}

/**
 * 启动内嵌服务。
 * @param {object} options
 * @param {number} [options.port] 端口，0 表示自动选择空闲端口
 * @param {string} [options.host]
 * @param {string} [options.dataDir] 数据目录（Electron 打包后指向 userData/data）
 */
export function startServer({ port = 0, host = "127.0.0.1", dataDir } = {}) {
  if (dataDir) setDataDir(dataDir);
  ensureDataDirs();
  const app = createApp();
  return new Promise((resolve, reject) => {
    const server = app.listen(port, host);
    server.once("listening", () => {
      const actualPort = server.address().port;
      resolve({
        server,
        port: actualPort,
        host,
        url: `http://127.0.0.1:${actualPort}/`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
    server.once("error", reject);
  });
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() ===
    path.resolve(fileURLToPath(import.meta.url)).toLowerCase();

if (isDirectRun) {
  const listen = resolveListenOptions();
  startServer({ port: listen.port, host: listen.host })
    .then(({ server, port }) => {
      const url = `http://127.0.0.1:${port}/`;
      console.log("┌───────────────────────────────────────────────┐");
      console.log("│   Firefly Astro Manager · 博客运维面板        │");
      console.log("│   by Supermini233                             │");
      console.log("└───────────────────────────────────────────────┘");
      console.log(`  面板地址 : ${url}`);
      if (listen.remote) {
        console.log(`  监听地址 : ${listen.host}:${port}（已开启远程访问，远程需要登录）`);
        for (const item of lanAddresses()) {
          console.log(`  局域网   : http://${item.address}:${port}/  (${item.name})`);
        }
      } else {
        console.log(`  监听地址 : 127.0.0.1:${port}（仅本机可访问，可在设置中开启远程访问）`);
      }
      console.log(`  博客目录 : ${getBlogRoot() || "（尚未选择，请打开面板完成引导）"}`);
      console.log(`  数据目录 : ${DATA_DIR}`);
      console.log("  Ctrl+C 退出");

      const shutdown = (signal) => {
        console.log(`\n收到 ${signal}，正在退出…`);
        server.close(() => process.exit(0));
        setTimeout(() => process.exit(0), 3000);
      };
      process.on("SIGINT", () => shutdown("SIGINT"));
      process.on("SIGTERM", () => shutdown("SIGTERM"));
    })
    .catch((error) => {
      console.error("启动失败：", error.message);
      process.exit(1);
    });
}
