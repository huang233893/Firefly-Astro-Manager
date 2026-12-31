import express from "express";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { marked } from "marked";
import {
  APP_ROOT,
  SUPPORTED_LANGUAGES,
  THEME_ID_RE,
  THEME_MODES,
  blogPaths,
  discoverBlogs,
  getBlogRoot,
  getPublicSettings,
  getSettings,
  saveSettings,
} from "../settings.js";
import {
  authState,
  checkLoginRate,
  checkSessionIdle,
  clearLoginFailures,
  clearSessionCookie,
  clearSessions,
  dropSession,
  getSession,
  hashPassword,
  issueSession,
  recordLoginFailure,
  verifyPassword,
} from "../lib/auth.js";
import { HttpError, exists, formatBytes, relativePosix } from "../lib/fsx.js";
import {
  clearTrash,
  createPost,
  deletePost,
  deleteTrashItem,
  duplicatePost,
  getPostStats,
  listHistory,
  listPosts,
  listTrash,
  readHistory,
  readPost,
  renamePost,
  restoreHistory,
  restoreTrash,
  updatePost,
} from "../lib/posts.js";
import {
  collectionNames,
  createCollectionItem,
  deleteCollectionItem,
  listCollection,
  readCollectionItem,
  updateCollectionItem,
} from "../lib/collections.js";
import {
  insertConfigArrayItem,
  listConfigModules,
  listEditableFiles,
  moveConfigArrayItem,
  readConfigModule,
  readConfigRaw,
  removeConfigArrayItem,
  updateConfigValue,
  writeConfigRaw,
} from "../lib/configs.js";
import {
  commit,
  diff,
  getLog,
  getStatus,
  init,
  isRepo,
  pull,
  push,
  saveCredential,
  setIdentity,
  setRemote,
  sshKeyInfo,
  stage,
  switchRemoteToSsh,
  unstage,
} from "../lib/git.js";
import {
  clearLogs,
  getRunStatus,
  startTask,
  stopTask,
  subscribe,
} from "../lib/procs.js";
import {
  backupSummary,
  createBackup,
  deleteBackup,
  listBackups,
  restoreBackup,
} from "../lib/backup.js";
import { validateBlog } from "../lib/validate.js";
import { deleteMedia, listMedia, uploadMedia } from "../lib/media.js";
import { t } from "../lib/i18n.js";
import { deleteCustomTheme, duplicateTheme, importThemeFolder, listThemes, openThemeFolder } from "../lib/themes.js";

const router = express.Router();

const wrap = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

router.get("/health", (req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

/** 应用版本（网页版/关于页展示；桌面版更新请使用桌面程序内的更新入口） */
router.get(
  "/app/version",
  wrap(async (req, res) => {
    let version = "";
    let description = "";
    try {
      const pkg = JSON.parse(await fsp.readFile(path.join(APP_ROOT, "package.json"), "utf8"));
      version = pkg.version || "";
      description = pkg.description || "";
    } catch {
      /* 读取失败返回空 */
    }
    res.json({ version, description, updateSupported: false });
  }),
);

/* ---------------- 博客目录自动发现 ---------------- */

router.get(
  "/discover",
  wrap(async (req, res) => {
    const extra = req.query.dir ? [String(req.query.dir)] : [];
    const result = await discoverBlogs({ extraDirs: extra });
    res.json({
      ...result,
      current: getBlogRoot(),
      recent: getSettings().recentBlogs || [],
    });
  }),
);

router.post(
  "/discover/check",
  wrap(async (req, res) => {
    const dir = String((req.body || {}).dir || "").trim();
    if (!dir) throw new HttpError(400, t("server.api.discover.dirRequired"));
    const settings = await import("../settings.js");
    res.json({ valid: settings.isBlogRoot(dir), firefly: settings.isFireflyBlog(dir), dir });
  }),
);

/* ---------------- 设置 ---------------- */

router.get(
  "/settings",
  wrap(async (req, res) => {
    res.json({ ...getPublicSettings(), blogPaths: blogPaths() });
  }),
);

router.put(
  "/settings",
  wrap(async (req, res) => {
    const body = { ...(req.body || {}) };
    // 密码哈希、会话版本只能通过 /api/auth/* 接口修改，避免被普通设置保存覆盖
    if (body.web && typeof body.web === "object") {
      const { passwordHash, passwordSalt, sessionVersion, hasPassword, ...rest } = body.web;
      body.web = rest;
    }
    await saveSettings(body);
    res.json(getPublicSettings());
  }),
);

/* ---------------- 外观（语言与主题偏好） ---------------- */

router.get("/appearance", (req, res) => {
  res.json(getPublicSettings().appearance);
});

router.put(
  "/appearance",
  wrap(async (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const current = getPublicSettings().appearance;
    const next = { ...current };
    for (const key of ["language", "mode", "theme", "systemDarkTheme", "systemLightTheme"]) {
      if (body[key] !== undefined) next[key] = String(body[key]);
    }
    if (!SUPPORTED_LANGUAGES.includes(next.language)) {
      throw new HttpError(400, t("server.appearance.invalidLanguage"));
    }
    if (!THEME_MODES.includes(next.mode)) {
      throw new HttpError(400, t("server.appearance.invalidMode"));
    }
    const ids = new Set(listThemes().map((item) => item.id));
    for (const key of ["theme", "systemDarkTheme", "systemLightTheme"]) {
      if (!THEME_ID_RE.test(next[key]) || !ids.has(next[key])) {
        throw new HttpError(400, t("server.appearance.invalidTheme", { theme: next[key] || "" }));
      }
    }
    const saved = await saveSettings({ appearance: next });
    res.json(saved.appearance);
  }),
);

/* ---------------- 主题仓库 ---------------- */

router.get("/themes", (req, res) => {
  const themes = listThemes().map((theme) => ({
    ...theme,
    cssUrl: `${theme.cssUrl}?v=${theme.mtime}`,
  }));
  res.json({ themes });
});

router.post(
  "/themes/duplicate",
  wrap(async (req, res) => {
    const created = await duplicateTheme(req.body || {});
    res.status(201).json(created);
  }),
);

router.post(
  "/themes/import",
  wrap(async (req, res) => {
    const created = await importThemeFolder(req.body?.dir);
    res.status(201).json(created);
  }),
);

router.post(
  "/themes/open",
  wrap(async (req, res) => {
    res.json(await openThemeFolder(req.body?.id));
  }),
);

router.delete(
  "/themes/:id",
  wrap(async (req, res) => {
    const result = await deleteCustomTheme(req.params.id);
    const appearance = { ...getPublicSettings().appearance };
    let changed = false;
    if (appearance.theme === result.id) {
      appearance.theme = "dark";
      changed = true;
    }
    if (appearance.systemDarkTheme === result.id) {
      appearance.systemDarkTheme = "dark";
      changed = true;
    }
    if (appearance.systemLightTheme === result.id) {
      appearance.systemLightTheme = "light";
      changed = true;
    }
    if (changed) await saveSettings({ appearance });
    res.json({ ...result, appearance });
  }),
);

/* ---------------- 远程访问认证 ---------------- */

router.get("/auth/status", (req, res) => {
  const web = getSettings().web || {};
  const state = authState(req);
  const idle = state.session ? checkSessionIdle(state.session, req) : { leftSec: null };
  res.json({
    authenticated: state.authenticated,
    localBypass: state.localBypass,
    loopback: state.loopback,
    remote: state.remote,
    hasPassword: state.hasPassword,
    enabled: Boolean(web.enabled),
    readOnly: Boolean(web.readOnly),
    requireAuthLocal: Boolean(web.requireAuthLocal),
    sessionDays: Number(web.sessionDays) || 7,
    idleMinutes: Number(web.idleMinutes) || 0,
    idleLeftSec: idle.leftSec,
  });
});

/** 会话续期：页面有操作时定时调用，刷新最近活动时间（滑动过期） */
router.post(
  "/auth/ping",
  wrap(async (req, res) => {
    const state = authState(req);
    if (!state.authenticated) {
      res.status(401).json({ error: t("server.auth.unauthorized"), code: "UNAUTHORIZED" });
      return;
    }
    const web = getSettings().web || {};
    const idle = state.session ? checkSessionIdle(state.session, req) : { leftSec: null };
    res.json({
      ok: true,
      idleMinutes: Number(web.idleMinutes) || 0,
      idleLeftSec: idle.leftSec,
    });
  }),
);

router.post(
  "/auth/login",
  wrap(async (req, res) => {
    const ip = req.socket.remoteAddress || "unknown";
    const rate = checkLoginRate(ip);
    if (rate.blocked) {
      res.status(429).json({
        error: t("server.api.auth.rateLimited", { seconds: rate.retryAfterSec }),
        code: "RATE_LIMITED",
        retryAfterSec: rate.retryAfterSec,
      });
      return;
    }
    const web = getSettings().web || {};
    if (!web.passwordHash || !web.passwordSalt) {
      res.status(400).json({
        error: t("server.api.auth.noPassword"),
        code: "NO_PASSWORD",
      });
      return;
    }
    const password = String((req.body || {}).password || "");
    if (!password || !verifyPassword(password, web.passwordSalt, web.passwordHash)) {
      recordLoginFailure(ip);
      const next = checkLoginRate(ip);
      res.status(401).json({
        error: next.blocked
          ? t("server.api.auth.locked")
          : t("server.api.auth.badPassword", { remaining: next.remaining }),
        code: "BAD_PASSWORD",
      });
      return;
    }
    clearLoginFailures(ip);
    issueSession(res, req);
    res.json({ ok: true });
  }),
);

router.post("/auth/logout", (req, res) => {
  dropSession(getSession(req)?.sid);
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.post(
  "/auth/logout-all",
  wrap(async (req, res) => {
    const state = authState(req);
    if (!state.authenticated) throw new HttpError(401, t("server.api.auth.loginRequired"));
    const current = getSettings();
    await saveSettings({
      web: { sessionVersion: (Number(current.web?.sessionVersion) || 1) + 1 },
    });
    clearSessions();
    clearSessionCookie(res);
    res.json({ ok: true });
  }),
);

router.post(
  "/auth/password",
  wrap(async (req, res) => {
    const state = authState(req);
    if (!state.authenticated) throw new HttpError(401, t("server.api.auth.loginRequired"));
    const { currentPassword, newPassword } = req.body || {};
    const settings = getSettings();
    const web = settings.web || {};
    if (web.passwordHash && web.passwordSalt) {
      if (!verifyPassword(String(currentPassword || ""), web.passwordSalt, web.passwordHash)) {
        throw new HttpError(400, t("server.api.auth.currentPasswordWrong"));
      }
    }
    const next = String(newPassword || "");
    if (next.length < 8) throw new HttpError(400, t("server.api.auth.newPasswordTooShort"));
    const { salt, hash } = hashPassword(next);
    await saveSettings({
      web: {
        passwordSalt: salt,
        passwordHash: hash,
        sessionVersion: (Number(web.sessionVersion) || 1) + 1,
      },
    });
    // 重新签发当前会话，避免改密码后把自己踢下线
    issueSession(res, req);
    res.json({ ok: true });
  }),
);

/* ---------------- 网络地址与二维码 ---------------- */

router.get("/network", (req, res) => {
  const web = getSettings().web || {};
  const port = Number(web.port) || 4322;
  const interfaces = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const addr of addrs || []) {
      if (addr.family === "IPv4" && !addr.internal) interfaces.push({ name, address: addr.address });
    }
  }
  res.json({
    enabled: Boolean(web.enabled),
    host: web.host || "0.0.0.0",
    port,
    interfaces,
    urls: interfaces.map((item) => `http://${item.address}:${port}/`),
    readOnly: Boolean(web.readOnly),
    requireAuthLocal: Boolean(web.requireAuthLocal),
    sessionDays: Number(web.sessionDays) || 7,
    hasPassword: Boolean(web.passwordHash),
  });
});

router.post(
  "/qrcode",
  wrap(async (req, res) => {
    const text = String((req.body || {}).text || "").trim();
    if (!text) throw new HttpError(400, t("server.api.qrcode.missingContent"));
    if (text.length > 512) throw new HttpError(400, t("server.api.qrcode.tooLong"));
    const QRCode = (await import("qrcode")).default;
    const svg = await QRCode.toString(text, {
      type: "svg",
      margin: 1,
      width: 220,
      errorCorrectionLevel: "M",
    });
    res.json({ svg });
  }),
);

/* ---------------- 仪表盘 ---------------- */

async function environmentInfo() {
  const root = getBlogRoot();
  const paths = blogPaths();
  const pkgFile = paths.packageJson;
  let pkg = {};
  if (await exists(pkgFile)) {
    try {
      pkg = JSON.parse(await fsp.readFile(pkgFile, "utf8"));
    } catch {
      pkg = {};
    }
  }
  const dirExists = async (dir) => exists(dir);
  return {
    node: process.version,
    platform: process.platform,
    blogRoot: root,
    packageManager: pkg.packageManager || t("server.api.dashboard.packageManagerUndeclared"),
    astroVersion: pkg.dependencies?.astro || t("server.api.dashboard.unknownVersion"),
    dependenciesInstalled: await dirExists(path.join(root, "node_modules")),
    collections: {
      posts: await dirExists(paths.posts),
      dynamic: await dirExists(paths.dynamic),
      changelog: await dirExists(paths.changelog),
      spec: await dirExists(paths.spec),
    },
    deploy: {
      vercel: await dirExists(path.join(root, "vercel.json")),
      cloudflare: await dirExists(path.join(root, "wrangler.jsonc")),
    },
  };
}

router.get(
  "/dashboard",
  wrap(async (req, res) => {
    const [stats, posts, git, env, backups] = await Promise.all([
      getPostStats(),
      listPosts({ sort: "updated" }),
      getStatus(),
      environmentInfo(),
      backupSummary(),
    ]);
    let dynamicCount = 0;
    let changelogCount = 0;
    try {
      dynamicCount = (await listCollection("dynamic")).length;
      changelogCount = (await listCollection("changelog")).length;
    } catch {
      dynamicCount = 0;
    }
    res.json({
      stats,
      recent: posts.slice(0, 6),
      git,
      env,
      backups,
      collections: { dynamic: dynamicCount, changelog: changelogCount },
      settings: getPublicSettings(),
    });
  }),
);

/* ---------------- 文章 ---------------- */

router.get(
  "/posts",
  wrap(async (req, res) => {
    const items = await listPosts(req.query || {});
    res.json({ items, total: items.length });
  }),
);

router.get(
  "/posts/one",
  wrap(async (req, res) => {
    res.json(await readPost(req.query.path));
  }),
);

router.post(
  "/posts",
  wrap(async (req, res) => {
    res.status(201).json(await createPost(req.body || {}));
  }),
);

router.put(
  "/posts",
  wrap(async (req, res) => {
    res.json(await updatePost(req.body || {}));
  }),
);

router.delete(
  "/posts",
  wrap(async (req, res) => {
    res.json(await deletePost(req.body || {}));
  }),
);

router.post(
  "/posts/rename",
  wrap(async (req, res) => {
    res.json(await renamePost(req.body || {}));
  }),
);

router.post(
  "/posts/duplicate",
  wrap(async (req, res) => {
    res.json(await duplicatePost(req.body || {}));
  }),
);

router.get(
  "/posts/history",
  wrap(async (req, res) => {
    res.json({ items: await listHistory(String(req.query.path || "")) });
  }),
);

router.get(
  "/posts/history/one",
  wrap(async (req, res) => {
    res.json({
      raw: await readHistory(String(req.query.path || ""), String(req.query.id || "")),
    });
  }),
);

router.post(
  "/posts/history/restore",
  wrap(async (req, res) => {
    const { path: relPath, id } = req.body || {};
    res.json(await restoreHistory({ relPath, id }));
  }),
);

router.get(
  "/posts/trash",
  wrap(async (req, res) => {
    res.json({ items: await listTrash() });
  }),
);

router.post(
  "/posts/trash/restore",
  wrap(async (req, res) => {
    res.json(await restoreTrash(req.body || {}));
  }),
);

router.post(
  "/posts/trash/delete",
  wrap(async (req, res) => {
    res.json(await deleteTrashItem(req.body || {}));
  }),
);

router.post(
  "/posts/trash/clear",
  wrap(async (req, res) => {
    res.json(await clearTrash());
  }),
);

/* ---------------- 说说 / 更新日志 / 固定页 ---------------- */

router.get("/collections", (req, res) => {
  res.json({ items: collectionNames() });
});

router.get(
  "/collections/:name",
  wrap(async (req, res) => {
    res.json({ items: await listCollection(req.params.name) });
  }),
);

router.get(
  "/collections/:name/one",
  wrap(async (req, res) => {
    res.json(await readCollectionItem(req.params.name, req.query.path));
  }),
);

router.post(
  "/collections/:name",
  wrap(async (req, res) => {
    res.status(201).json(await createCollectionItem(req.params.name, req.body || {}));
  }),
);

router.put(
  "/collections/:name",
  wrap(async (req, res) => {
    res.json(await updateCollectionItem(req.params.name, req.body || {}));
  }),
);

router.delete(
  "/collections/:name",
  wrap(async (req, res) => {
    res.json(await deleteCollectionItem(req.params.name, req.query.path || (req.body || {}).relPath));
  }),
);

/* ---------------- 配置 ---------------- */

router.get(
  "/configs",
  wrap(async (req, res) => {
    const [modules, files] = await Promise.all([listConfigModules(), listEditableFiles()]);
    res.json({ modules, files });
  }),
);

router.get(
  "/configs/one",
  wrap(async (req, res) => {
    res.json(await readConfigModule(String(req.query.file || ""), req.query.export));
  }),
);

router.post(
  "/configs/value",
  wrap(async (req, res) => {
    res.json(await updateConfigValue(req.body || {}));
  }),
);

/* 数组元素级编辑：新增 / 删除 / 交换顺序（保留数组内注释） */
router.post(
  "/configs/array/insert",
  wrap(async (req, res) => {
    res.json(await insertConfigArrayItem(req.body || {}));
  }),
);

router.post(
  "/configs/array/remove",
  wrap(async (req, res) => {
    res.json(await removeConfigArrayItem(req.body || {}));
  }),
);

router.post(
  "/configs/array/move",
  wrap(async (req, res) => {
    res.json(await moveConfigArrayItem(req.body || {}));
  }),
);

router.get(
  "/configs/raw",
  wrap(async (req, res) => {
    res.json(await readConfigRaw(String(req.query.file || "")));
  }),
);

router.put(
  "/configs/raw",
  wrap(async (req, res) => {
    res.json(await writeConfigRaw((req.body || {}).file, (req.body || {}).raw));
  }),
);

/* ---------------- Git ---------------- */

router.get(
  "/git/status",
  wrap(async (req, res) => {
    res.json(await getStatus());
  }),
);

router.get(
  "/git/log",
  wrap(async (req, res) => {
    res.json({ items: await getLog(Number(req.query.limit) || 20) });
  }),
);

router.post(
  "/git/stage",
  wrap(async (req, res) => {
    res.json(await stage((req.body || {}).paths));
  }),
);

router.post(
  "/git/unstage",
  wrap(async (req, res) => {
    res.json(await unstage((req.body || {}).paths));
  }),
);

router.post(
  "/git/commit",
  wrap(async (req, res) => {
    res.json(await commit(req.body || {}));
  }),
);

router.post(
  "/git/push",
  wrap(async (req, res) => {
    res.json(await push(req.body || {}));
  }),
);

router.post(
  "/git/pull",
  wrap(async (req, res) => {
    res.json(await pull(req.body || {}));
  }),
);

router.post(
  "/git/init",
  wrap(async (req, res) => {
    res.json(await init(req.body || {}));
  }),
);

router.post(
  "/git/remote",
  wrap(async (req, res) => {
    res.json(await setRemote(req.body || {}));
  }),
);

router.post(
  "/git/identity",
  wrap(async (req, res) => {
    res.json(await setIdentity(req.body || {}));
  }),
);

router.get(
  "/git/ssh",
  wrap(async (req, res) => {
    res.json(await sshKeyInfo());
  }),
);

router.post(
  "/git/credential",
  wrap(async (req, res) => {
    res.json(await saveCredential(req.body || {}));
  }),
);

router.post(
  "/git/remote/ssh",
  wrap(async (req, res) => {
    res.json(await switchRemoteToSsh(req.body || {}));
  }),
);

router.get(
  "/git/diff",
  wrap(async (req, res) => {
    res.json({
      diff: await diff({
        file: req.query.file ? String(req.query.file) : undefined,
        staged: req.query.staged === "true",
      }),
    });
  }),
);

router.get(
  "/git/repo",
  wrap(async (req, res) => {
    res.json({ initialized: await isRepo() });
  }),
);

/* ---------------- 内容体检 ---------------- */

router.get(
  "/validate",
  wrap(async (req, res) => {
    res.json(await validateBlog());
  }),
);

/* ---------------- 媒体 ---------------- */

router.get(
  "/media",
  wrap(async (req, res) => {
    const items = await listMedia({ scope: String(req.query.scope || "all") });
    res.json({
      items,
      total: items.length,
      sizeLabel: formatBytes(items.reduce((sum, item) => sum + item.size, 0)),
    });
  }),
);

router.post(
  "/media/upload",
  wrap(async (req, res) => {
    res.status(201).json(await uploadMedia(req.body || {}));
  }),
);

router.delete(
  "/media",
  wrap(async (req, res) => {
    res.json(await deleteMedia(req.body || {}));
  }),
);

router.get(
  "/media/file",
  wrap(async (req, res) => {
    const root = getBlogRoot();
    const abs = path.resolve(root, String(req.query.path || ""));
    const publicDir = path.join(root, "public");
    const assetsDir = path.join(root, "src", "assets");
    const allowed = abs.startsWith(publicDir + path.sep) || abs.startsWith(assetsDir + path.sep);
    if (!allowed || !(await exists(abs))) throw new HttpError(404, t("server.api.media.fileNotFound"));
    res.sendFile(abs);
  }),
);

/* ---------------- 打开系统文件夹 ---------------- */

router.post(
  "/open-folder",
  wrap(async (req, res) => {
    const root = getBlogRoot();
    const target = req.body?.path ? path.resolve(root, String(req.body.path)) : root;
    if (!target.startsWith(path.resolve(root))) throw new HttpError(400, t("server.api.pathOutOfBounds"));
    const { spawn } = await import("node:child_process");
    if (process.platform === "win32") spawn("explorer.exe", [target], { detached: true }).unref();
    else if (process.platform === "darwin") spawn("open", [target], { detached: true }).unref();
    else spawn("xdg-open", [target], { detached: true }).unref();
    res.json({ opened: target });
  }),
);

/* ---------------- 备份 ---------------- */

router.get(
  "/backups",
  wrap(async (req, res) => {
    const items = await listBackups();
    res.json({ items, summary: await backupSummary() });
  }),
);

router.post(
  "/backups",
  wrap(async (req, res) => {
    res.status(201).json(await createBackup((req.body || {}).label));
  }),
);

router.post(
  "/backups/restore",
  wrap(async (req, res) => {
    res.json(await restoreBackup((req.body || {}).id));
  }),
);

router.delete(
  "/backups/:id",
  wrap(async (req, res) => {
    res.json(await deleteBackup(req.params.id));
  }),
);

/* ---------------- 本地运行 ---------------- */

router.get("/run/status", (req, res) => {
  res.json(getRunStatus());
});

router.post(
  "/run/start",
  wrap(async (req, res) => {
    const body = req.body || {};
    res.json(startTask(String(body.kind || "dev"), { force: body.force === true }));
  }),
);

router.get(
  "/run/probe",
  wrap(async (req, res) => {
    const net = await import("node:net");
    const port = getSettings().previewPort;
    const reachable = await new Promise((resolve) => {
      const socket = net.connect({ port, host: "127.0.0.1" });
      const done = (value) => {
        socket.destroy();
        resolve(value);
      };
      socket.setTimeout(800);
      socket.once("connect", () => done(true));
      socket.once("timeout", () => done(false));
      socket.once("error", () => done(false));
    });
    res.json({ port, reachable, url: `http://127.0.0.1:${port}/` });
  }),
);

router.post(
  "/run/stop",
  wrap(async (req, res) => {
    res.json(stopTask());
  }),
);

router.post("/run/clear", (req, res) => {
  res.json(clearLogs());
});

router.get("/run/stream", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();
  res.write(`event: snapshot\ndata: ${JSON.stringify(getRunStatus())}\n\n`);
  const unsubscribe = subscribe((event) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  });
  const ping = setInterval(() => res.write(": ping\n\n"), 25000);
  req.on("close", () => {
    clearInterval(ping);
    unsubscribe();
  });
});

/* ---------------- Markdown 预览 ---------------- */

router.post(
  "/markdown",
  wrap(async (req, res) => {
    const content = String((req.body || {}).content || "");
    marked.setOptions({ gfm: true, breaks: false });
    const html = await marked.parse(content);
    res.json({ html });
  }),
);

/* ---------------- 文件树（用于调试浏览） ---------------- */

router.get(
  "/files",
  wrap(async (req, res) => {
    const root = getBlogRoot();
    const rel = String(req.query.dir || ".");
    const abs = path.resolve(root, rel);
    if (!abs.startsWith(path.resolve(root))) throw new HttpError(400, t("server.api.pathOutOfBounds"));
    const entries = await fsp.readdir(abs, { withFileTypes: true });
    res.json({
      dir: relativePosix(root, abs),
      items: entries
        .filter((entry) => !entry.name.startsWith("."))
        .map((entry) => ({
          name: entry.name,
          dir: entry.isDirectory(),
          relPath: relativePosix(root, path.join(abs, entry.name)),
        }))
        .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)),
    });
  }),
);

export default router;
