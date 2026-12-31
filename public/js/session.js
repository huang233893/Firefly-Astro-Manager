import { api } from "./api.js";
import { el } from "./ui.js";
import { t } from "./i18n.js";

/**
 * 远程会话空闲守卫：
 * - 页面可见且有操作时，定时调用 /auth/ping 刷新服务端最近活动时间（滑动过期）
 * - 页面切到后台 / 锁屏时停止续期，空闲时间自然累积
 * - 空闲临近上限时显示倒计时提示，可点「继续使用」立即续期
 * - 超过上限后下一次请求返回 SESSION_IDLE，由 api.js 通知切到登录页
 */

const ACTIVITY_EVENTS = ["mousemove", "mousedown", "keydown", "touchstart", "wheel", "scroll"];
const ACTIVE_WINDOW_MS = 2 * 60 * 1000; // 视为“正在使用”的活动窗口
const PING_INTERVAL_MS = 45 * 1000;
const TICK_MS = 10 * 1000;
const WARN_SEC = 60;

let idleMinutes = 0;
let timer = null;
let banner = null;
let countdownNode = null;
let lastActivityAt = Date.now();
let lastPingAt = 0;
let budgetSec = null;
let budgetAt = 0;
let stopped = false;

function leftSec(now) {
  if (budgetSec === null) return null;
  return budgetSec - Math.floor((now - budgetAt) / 1000);
}

async function ping() {
  if (stopped) return;
  lastPingAt = Date.now();
  try {
    const data = await api("/auth/ping", { method: "POST" });
    if (data && typeof data.idleLeftSec === "number") {
      budgetSec = data.idleLeftSec;
      budgetAt = Date.now();
    }
  } catch (error) {
    if (error.status === 401) {
      // 会话已失效：停止续期，登录页由 api.js 的事件触发
      stop();
      return;
    }
    budgetSec = null;
  }
}

function stop() {
  stopped = true;
  hideBanner();
  if (timer) clearInterval(timer);
  timer = null;
}

function showBanner(seconds) {
  if (!banner) {
    countdownNode = el("strong", {}, "");
    banner = el(
      "div",
      { class: "idle-warn", role: "status" },
      el("span", {}, t("session.idlePrefix")),
      countdownNode,
      el("span", {}, t("session.idleSuffix")),
      el(
        "button",
        {
          class: "btn",
          type: "button",
          onclick: () => {
            lastActivityAt = Date.now();
            hideBanner();
            ping();
          },
        },
        t("session.continueUsing"),
      ),
    );
    document.body.appendChild(banner);
  }
  countdownNode.textContent = String(Math.max(0, seconds));
}

function hideBanner() {
  banner?.remove();
  banner = null;
  countdownNode = null;
}

async function tick() {
  if (stopped || document.hidden) return; // 离开网页时不续期
  const now = Date.now();
  const idleFor = now - lastActivityAt;
  const left = leftSec(now);

  if (idleFor <= ACTIVE_WINDOW_MS) {
    hideBanner();
    if (now - lastPingAt >= PING_INTERVAL_MS) await ping();
    return;
  }
  if (left === null) return; // 未开启空闲限制（本机免登录）
  if (left > WARN_SEC) {
    hideBanner();
    return;
  }
  if (left > 0) {
    showBanner(left);
    return;
  }
  hideBanner();
  await ping(); // 触发服务端过期判定
}

export function startSessionGuard(options = {}) {
  const minutes = Number(options.idleMinutes) || 0;
  if (minutes <= 0) return;
  idleMinutes = minutes;
  if (timer) return;
  const mark = () => {
    lastActivityAt = Date.now();
    hideBanner();
  };
  for (const name of ACTIVITY_EVENTS) {
    window.addEventListener(name, mark, { passive: true });
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    lastActivityAt = Date.now();
    tick();
  });
  timer = setInterval(tick, TICK_MS);
  ping();
}
