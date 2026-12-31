import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR, getSettings } from "../settings.js";

const COOKIE_NAME = "aam_session";
const SCRYPT_KEYLEN = 64;

/* ---------------- 密码哈希（scrypt 加盐） ---------------- */

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(password), salt, SCRYPT_KEYLEN).toString("hex");
  return { salt, hash };
}

export function verifyPassword(password, salt, hash) {
  if (!salt || !hash) return false;
  try {
    const derived = crypto.scryptSync(String(password), salt, SCRYPT_KEYLEN);
    const expected = Buffer.from(String(hash), "hex");
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/* ---------------- 会话签名密钥 ---------------- */

const secretCache = new Map();

function getSessionSecret() {
  const file = path.join(DATA_DIR, "session.secret");
  if (secretCache.has(file) && fs.existsSync(file)) return secretCache.get(file);
  try {
    if (fs.existsSync(file)) {
      const existing = fs.readFileSync(file, "utf8").trim();
      if (existing.length >= 32) {
        secretCache.set(file, existing);
        return existing;
      }
    }
  } catch {
    /* 读取失败则重新生成 */
  }
  const secret = crypto.randomBytes(32).toString("hex");
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, secret, "utf8");
  } catch {
    /* 写入失败时退化为进程内临时密钥 */
  }
  secretCache.set(file, secret);
  return secret;
}

/* ---------------- Cookie 与签名会话 ---------------- */

function parseCookies(req) {
  const raw = req.headers?.cookie || "";
  const out = {};
  for (const part of raw.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      out[key] = part.slice(index + 1).trim();
    }
  }
  return out;
}

function sign(payload) {
  return crypto.createHmac("sha256", getSessionSecret()).update(payload).digest("base64url");
}

export function issueSession(res, req) {
  const settings = getSettings();
  const days = Math.max(1, Math.min(365, Number(settings.web?.sessionDays) || 7));
  const exp = Date.now() + days * 24 * 60 * 60 * 1000;
  const sid = crypto.randomBytes(12).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({ v: Number(settings.web?.sessionVersion) || 1, sid, exp }),
    "utf8",
  ).toString("base64url");
  const token = `${payload}.${sign(payload)}`;
  const secure = req?.secure ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${days * 86400}${secure}`,
  );
  registerSession(sid, req);
  return token;
}

/* ---------------- 会话活动记录（用于无操作自动退出） ---------------- */

const MAX_TRACKED_SESSIONS = 100;
const activity = new Map();

function idleLimitMs() {
  const minutes = Number(getSettings().web?.idleMinutes) || 0;
  return minutes > 0 ? minutes * 60000 : 0;
}

function clientMeta(req) {
  return {
    ip: req?.socket?.remoteAddress || "",
    ua: String(req?.headers?.["user-agent"] || "").slice(0, 160),
  };
}

function registerSession(sid, req) {
  if (!sid) return;
  const now = Date.now();
  activity.set(sid, { lastSeenAt: now, loginAt: now, ...clientMeta(req) });
  if (activity.size > MAX_TRACKED_SESSIONS) {
    const oldest = [...activity.entries()].sort((a, b) => a[1].lastSeenAt - b[1].lastSeenAt);
    for (const [key] of oldest.slice(0, activity.size - MAX_TRACKED_SESSIONS)) activity.delete(key);
  }
}

/** 刷新会话最近活动时间（滑动过期） */
export function touchSession(session, req) {
  if (!session?.sid) return;
  const now = Date.now();
  const item = activity.get(session.sid);
  if (item) {
    item.lastSeenAt = now;
  } else {
    // 服务重启后内存记录丢失：以本次请求作为新的起点，避免重启即踢人
    activity.set(session.sid, { lastSeenAt: now, loginAt: now, ...clientMeta(req) });
  }
}

/** 判断会话是否因长时间无操作而过期；返回剩余空闲秒数（关闭时为 null） */
export function checkSessionIdle(session, req) {
  const limit = idleLimitMs();
  if (!limit || !session?.sid) return { idle: false, leftSec: null };
  const now = Date.now();
  const item = activity.get(session.sid);
  if (!item) {
    activity.set(session.sid, { lastSeenAt: now, loginAt: now, ...clientMeta(req) });
    return { idle: false, leftSec: Math.round(limit / 1000) };
  }
  const left = limit - (now - item.lastSeenAt);
  return { idle: left <= 0, leftSec: Math.max(0, Math.round(left / 1000)) };
}

export function dropSession(sid) {
  if (sid) activity.delete(sid);
}

export function clearSessions() {
  activity.clear();
}

export function idleMinutesSetting() {
  return Number(getSettings().web?.idleMinutes) || 0;
}

export function clearSessionCookie(res) {
  res.setHeader("Set-Cookie", `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`);
}

export function getSession(req) {
  const token = parseCookies(req)[COOKIE_NAME];
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = sign(payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data.exp || data.exp < Date.now()) return null;
    const version = Number(getSettings().web?.sessionVersion) || 1;
    if (Number(data.v) !== version) return null;
    return data;
  } catch {
    return null;
  }
}

/* ---------------- 登录限流（按 IP，5 次 / 5 分钟） ---------------- */

const WINDOW_MS = 5 * 60 * 1000;
const MAX_FAILS = 5;
const attempts = new Map();

export function checkLoginRate(ip) {
  const item = attempts.get(ip);
  if (!item) return { blocked: false, remaining: MAX_FAILS };
  if (Date.now() - item.firstAt > WINDOW_MS) {
    attempts.delete(ip);
    return { blocked: false, remaining: MAX_FAILS };
  }
  if (item.count >= MAX_FAILS) {
    return {
      blocked: true,
      retryAfterSec: Math.max(1, Math.ceil((WINDOW_MS - (Date.now() - item.firstAt)) / 1000)),
    };
  }
  return { blocked: false, remaining: MAX_FAILS - item.count };
}

export function recordLoginFailure(ip) {
  const item = attempts.get(ip);
  if (!item || Date.now() - item.firstAt > WINDOW_MS) {
    attempts.set(ip, { count: 1, firstAt: Date.now() });
  } else {
    item.count += 1;
  }
}

export function clearLoginFailures(ip) {
  attempts.delete(ip);
}

/* ---------------- 请求身份判定 ---------------- */

export function isLoopback(req) {
  const addr = req.socket?.remoteAddress || req.connection?.remoteAddress || "";
  return addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";
}

/**
 * 汇总当前请求的认证状态：
 * - 回环地址（桌面窗口 / 本机浏览器）默认免登录，除非开启 requireAuthLocal
 * - 其他来源必须携带有效会话 Cookie
 */
export function authState(req) {
  const settings = getSettings();
  const web = settings.web || {};
  const loopback = isLoopback(req);
  const hasPassword = Boolean(web.passwordHash && web.passwordSalt);
  const localBypass = loopback && !web.requireAuthLocal;
  const session = getSession(req);
  return {
    loopback,
    remote: !loopback,
    hasPassword,
    localBypass,
    session,
    authenticated: localBypass || Boolean(session),
  };
}
