import { api } from "./api.js";
import { el, clear, toast, loadingState } from "./ui.js";

const ICONS = {
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  posts: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/>',
  collections: '<path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.5 8.5 8.5 0 0 1-3.9-.9L3 21l1.9-5.1A8.5 8.5 0 1 1 21 11.5z"/>',
  friends: '<circle cx="9" cy="8" r="3.2"/><path d="M2.6 20a6.4 6.4 0 0 1 12.8 0"/><path d="M16.4 5.6a3 3 0 0 1 0 5.8"/><path d="M17.6 14.2a5.4 5.4 0 0 1 3.8 5.2"/>',
  configs: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3"/><path d="M1 14h6M9 8h6M17 16h6"/>',
  media: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  validate: '<path d="M22 11.1V12a10 10 0 1 1-5.9-9.1"/><path d="m9 11 3 3L22 4"/>',
  git: '<circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/><path d="M6 15V3"/>',
  run: '<circle cx="12" cy="12" r="9"/><path d="m10 8 6 4-6 4z"/>',
  backups: '<path d="M21 8v13H3V8"/><path d="M1 3h22v5H1z"/><path d="M10 12h4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
};

const ROUTES = [
  { key: "dashboard", label: "仪表盘", sub: "博客整体状态与快捷入口", module: "./pages/dashboard.js" },
  { key: "posts", label: "文章管理", sub: "新建 / 编辑 / 删除 / 重命名博客文章", module: "./pages/posts.js" },
  { key: "collections", label: "说说与日志", sub: "动态说说、更新日志、固定页面", module: "./pages/collections.js" },
  { key: "friends", label: "友链管理", sub: "友情链接列表、启用开关与友链页设置", module: "./pages/friends.js" },
  { key: "configs", label: "配置中心", sub: "结构化修改 src/config 下的 TypeScript 配置", module: "./pages/configs.js" },
  { key: "media", label: "图片资源", sub: "public 与 src/assets 图片浏览、上传与引用", module: "./pages/media.js" },
  { key: "validate", label: "内容体检", sub: "frontmatter 与项目结构检查", module: "./pages/validate.js" },
  { key: "git", label: "Git 上传", sub: "暂存、提交、推送与远端管理", module: "./pages/git.js" },
  { key: "run", label: "本地运行", sub: "开发服务器、构建与日志", module: "./pages/run.js" },
  { key: "backups", label: "备份恢复", sub: "内容与配置快照", module: "./pages/backups.js" },
  { key: "settings", label: "设置", sub: "博客路径、端口与偏好", module: "./pages/settings.js" },
];

const STATE = {
  settings: null,
  dashboard: null,
  dashboardAt: 0,
  loaded: false,
};

const cleanups = [];
/** 页面挂载序号：并发挂载（如 hashchange 与手动调用同时触发）时只保留最新一次 */
let mountSeq = 0;

function icon(name) {
  return el("span", {
    class: "ico",
    html: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ""}</svg>`,
  });
}

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, "");
  const [pathPart, queryPart] = raw.split("?");
  const page = pathPart || "dashboard";
  const params = new URLSearchParams(queryPart || "");
  return { page, params };
}

export function navigate(page, params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") search.set(key, value);
  }
  const qs = search.toString();
  location.hash = `#/${page}${qs ? `?${qs}` : ""}`;
}

function renderNav() {
  const nav = document.getElementById("nav");
  clear(nav);
  for (const route of ROUTES) {
    nav.appendChild(
      el(
        "a",
        {
          class: "nav-item",
          href: `#/${route.key}`,
          dataset: { key: route.key },
        },
        icon(route.key),
        el("span", {}, route.label),
      ),
    );
  }
}

async function getDashboard(force = false) {
  const now = Date.now();
  if (!force && STATE.dashboard && now - STATE.dashboardAt < 4000) return STATE.dashboard;
  STATE.dashboard = await api("/dashboard");
  STATE.dashboardAt = now;
  return STATE.dashboard;
}

function paintShell(data) {
  const git = data.git;
  const gitChip = document.getElementById("gitChip");
  if (!git.initialized) {
    gitChip.textContent = "git: 未初始化";
    gitChip.className = "chip warn";
  } else {
    const dirty = git.files.length;
    gitChip.textContent = `git: ${git.branch || "?"}${dirty ? ` · ${dirty} 项改动` : " · 干净"}${
      git.ahead ? ` · ↑${git.ahead}` : ""
    }${git.behind ? ` · ↓${git.behind}` : ""}`;
    gitChip.className = `chip ${dirty ? "warn" : "ok"}`;
  }
  const rootChip = document.getElementById("rootChip");
  rootChip.textContent = data.env.blogRoot;
  rootChip.title = data.env.blogRoot;

  const switcher = document.getElementById("blogSwitch");
  if (switcher) {
    const list = [...new Set([data.env.blogRoot, ...(data.settings.recentBlogs || [])])].filter(Boolean);
    switcher.replaceChildren(
      ...list.map((dir) => el("option", { value: dir }, dir)),
    );
    switcher.value = data.env.blogRoot;
    switcher.hidden = list.length < 2;
  }

  document.getElementById("footAstro").textContent = String(data.env.astroVersion).replace("^", "");
  document.getElementById("footPosts").textContent = String(data.stats.total);
  const env = document.getElementById("footEnv");
  env.textContent = data.env.dependenciesInstalled ? "依赖已安装" : "缺依赖";
  env.style.color = data.env.dependenciesInstalled ? "#7ee2b8" : "#ffb454";
}

async function mountPage() {
  const seq = (mountSeq += 1);
  const { page, params } = parseHash();
  const route = ROUTES.find((item) => item.key === page) || ROUTES[0];
  document.querySelectorAll(".nav-item").forEach((item) => {
    item.classList.toggle("active", item.dataset.key === route.key);
  });
  document.getElementById("pageTitle").textContent = route.label;
  document.getElementById("pageSub").textContent = route.sub;

  for (const cleanup of cleanups.splice(0)) {
    try {
      cleanup();
    } catch {
      /* ignore */
    }
  }

  const view = document.getElementById("view");
  clear(view);
  view.appendChild(loadingState("正在加载…"));

  try {
    const dashboard = await getDashboard();
    if (seq !== mountSeq) return;
    paintShell(dashboard);
    STATE.settings = { ...(STATE.settings || {}), ...dashboard.settings, blogPaths: dashboard.env.blogRoot };
    const module = await import(route.module);
    if (seq !== mountSeq) return;
    clear(view);
    // 每次挂载使用独立容器，过期挂载即使继续执行也只会写入已移除的容器，避免内容重复
    const pageRoot = el("div", { class: "page" });
    view.appendChild(pageRoot);
    await module.mount(pageRoot, {
      params,
      navigate,
      dashboard,
      settings: STATE.settings,
      onCleanup: (fn) => cleanups.push(fn),
      refreshShell: async (force = true) => {
        const data = await getDashboard(force);
        paintShell(data);
        return data;
      },
      toast,
    });
  } catch (error) {
    if (seq !== mountSeq) return;
    if (error.payload?.code === "NO_BLOG") {
      const { showOnboarding } = await import("./onboarding.js");
      showOnboarding();
      return;
    }
    clear(view);
    view.appendChild(
      el(
        "div",
        { class: "err-box" },
        el("strong", {}, "页面加载失败："),
        el("div", { style: { marginTop: "6px" } }, error.message),
        el("div", { class: "tiny", style: { marginTop: "8px" } }, "请确认博客路径设置正确，后端服务运行正常。"),
      ),
    );
  }
}

function bindMobileNav() {
  const app = document.querySelector(".app");
  const toggle = document.getElementById("menuToggle");
  const backdrop = document.getElementById("sidebarBackdrop");
  const close = () => app?.classList.remove("sidebar-open");
  toggle?.addEventListener("click", () => app?.classList.toggle("sidebar-open"));
  backdrop?.addEventListener("click", close);
  document.getElementById("nav")?.addEventListener("click", (event) => {
    if (event.target.closest(".nav-item")) close();
  });
  window.addEventListener("hashchange", close);
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  if (!/^https?:$/.test(location.protocol)) return;
  navigator.serviceWorker.register("/sw.js").catch(() => {
    /* 局域网 HTTP 或 Electron 下可能无法注册，忽略即可 */
  });
}

function bindAuthEvents() {
  window.addEventListener("aam-unauthorized", async (event) => {
    const { showLogin } = await import("./login.js");
    const idle = event.detail?.code === "SESSION_IDLE";
    showLogin({
      message: idle ? "长时间未操作，已自动退出登录，请重新登录" : "登录状态已失效，请重新登录",
    });
  });
}

function bindTop() {
  document.getElementById("btnReload").addEventListener("click", () => {
    STATE.dashboardAt = 0;
    mountPage();
    toast("已刷新", "success", 1200);
  });
  window.addEventListener("hashchange", mountPage);
  document.getElementById("blogSwitch")?.addEventListener("change", async (event) => {
    const dir = event.target.value;
    try {
      await api("/settings", { method: "PUT", body: { blogRoot: dir } });
      toast(`已切换到 ${dir}`, "success", 1500);
      location.reload();
    } catch (error) {
      toast(error.message, "error", 5000);
      event.target.value = STATE.settings?.blogRoot || dir;
    }
  });
}

async function boot() {
  renderNav();
  bindTop();
  bindMobileNav();
  bindAuthEvents();
  registerServiceWorker();
  if (window.desktop?.update) {
    import("./update-ui.js")
      .then((mod) => mod.initUpdateUI())
      .catch(() => {});
  }
  try {
    const auth = await api("/auth/status");
    if (!auth.authenticated) {
      const { showLogin } = await import("./login.js");
      showLogin();
      return;
    }
    if (auth.idleMinutes > 0 && !auth.localBypass) {
      const { startSessionGuard } = await import("./session.js");
      startSessionGuard({ idleMinutes: auth.idleMinutes });
    }
  } catch (error) {
    if (error.payload?.code === "UNAUTHORIZED") {
      const { showLogin } = await import("./login.js");
      showLogin();
      return;
    }
    /* 其他错误继续走常规流程，由页面报错兜底 */
  }
  try {
    const settings = await api("/settings");
    if (!settings.blogRoot) {
      const { showOnboarding } = await import("./onboarding.js");
      showOnboarding();
      return;
    }
  } catch {
    /* 设置读取失败时继续走常规页面加载流程，由页面报错兜底 */
  }
  // 首次打开没有 hash 时用 replaceState 补上默认路由，不触发 hashchange，避免与下面的 mountPage 并发挂载两次
  if (!location.hash) history.replaceState(null, "", "#/dashboard");
  await mountPage();
}

boot();
