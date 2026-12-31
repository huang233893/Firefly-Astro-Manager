/**
 * 前端主题运行时：
 * - 主题是独立的文件（themes/dark、themes/light 与 data/themes/<id>）
 * - 服务端在返回 index.html 时已按当前设置注入对应的 <link>（无闪烁）
 * - 切换主题 / 跟随系统 / 热重载由本模块动态更新 <link> 完成
 */
const DEFAULT_APPEARANCE = {
  language: "auto",
  mode: "manual",
  theme: "dark",
  systemDarkTheme: "dark",
  systemLightTheme: "light",
};

const state = {
  appearance: { ...DEFAULT_APPEARANCE },
  themes: [],
};

let systemMedia = null;
let systemListenerBound = false;

export function getThemeState() {
  return state;
}

export function findTheme(id) {
  return state.themes.find((item) => item.id === id) || null;
}

/** 主题显示名：优先使用清单中的多语言名称 */
export function themeDisplayName(theme, locale) {
  if (!theme) return "";
  return theme.nameI18n?.[locale] || theme.name || theme.id;
}

function removeThemeLinks() {
  document.querySelectorAll("link[data-aam-theme]").forEach((node) => node.remove());
}

function appendThemeLink(href, media, id) {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = href;
  link.dataset.aamTheme = id;
  if (media) link.media = media;
  document.head.appendChild(link);
  return link;
}

function resolveTheme(id, fallbackId) {
  return findTheme(id) || findTheme(fallbackId) || state.themes[0] || null;
}

function updateChrome(theme) {
  const bg = theme?.preview?.bg;
  if (bg) {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", bg);
    try {
      window.desktop?.setWindowBackground?.(bg);
    } catch {
      /* 非桌面环境忽略 */
    }
  }
}

function applyThemeLinks(appearance, themes = state.themes) {
  state.themes = themes;
  state.appearance = { ...DEFAULT_APPEARANCE, ...(appearance || {}) };
  try {
    localStorage.setItem("aam.appearance", JSON.stringify(state.appearance));
  } catch {
    /* 忽略存储失败 */
  }
  removeThemeLinks();

  const meta = document.querySelector('meta[name="theme-color"]');
  if (state.appearance.mode === "system") {
    const dark = resolveTheme(state.appearance.systemDarkTheme, "dark");
    const light = resolveTheme(state.appearance.systemLightTheme, "light");
    if (dark) appendThemeLink(`${dark.cssUrl}?v=${dark.mtime}`, "(prefers-color-scheme: dark)", dark.id);
    if (light) appendThemeLink(`${light.cssUrl}?v=${light.mtime}`, "(prefers-color-scheme: light)", light.id);
    systemMedia = window.matchMedia?.("(prefers-color-scheme: light)") || null;
    const pick = () => (systemMedia?.matches ? light : dark);
    const sync = () => updateChrome(pick());
    if (!systemListenerBound && systemMedia) {
      systemMedia.addEventListener?.("change", () => {
        updateChrome(systemMedia.matches ? resolveTheme(state.appearance.systemLightTheme, "light") : resolveTheme(state.appearance.systemDarkTheme, "dark"));
      });
      systemListenerBound = true;
    }
    sync();
  } else {
    const theme = resolveTheme(state.appearance.theme, "dark");
    if (theme) appendThemeLink(`${theme.cssUrl}?v=${theme.mtime}`, null, theme.id);
    updateChrome(theme);
  }
  if (meta && !meta.getAttribute("content")) {
    /* 主题没有 preview 时保留原值 */
  }
}

/** 保存外观后立即应用 */
export function applyAppearance(appearance, themes) {
  applyThemeLinks(appearance, themes || state.themes);
}

/** 启动时拉取外观与主题列表并应用（失败时保留服务端注入的默认主题） */
export async function initTheme() {
  try {
    const [appearanceRes, themesRes] = await Promise.all([
      fetch("/api/appearance", { cache: "no-store" }),
      fetch("/api/themes", { cache: "no-store" }),
    ]);
    if (!appearanceRes.ok || !themesRes.ok) return state;
    const appearance = await appearanceRes.json();
    const payload = await themesRes.json();
    applyThemeLinks(appearance, Array.isArray(payload.themes) ? payload.themes : []);
  } catch {
    /* 离线或初始化失败：使用服务端注入的默认主题 */
  }
  return state;
}

/** 重新读取主题列表与当前外观（用于新建/导入/删除自定义主题、热重载） */
export async function refreshThemeState() {
  const [appearanceRes, themesRes] = await Promise.all([
    fetch("/api/appearance", { cache: "no-store" }),
    fetch("/api/themes", { cache: "no-store" }),
  ]);
  if (!appearanceRes.ok || !themesRes.ok) throw new Error("theme state fetch failed");
  const appearance = await appearanceRes.json();
  const payload = await themesRes.json();
  applyThemeLinks(appearance, Array.isArray(payload.themes) ? payload.themes : []);
  return state;
}

/** 主题 CSS 的 mtime 汇总，用于判断是否需要热重载 */
export function themeMtimeSnapshot() {
  return state.themes.map((item) => `${item.id}:${item.mtime}`).join("|");
}
