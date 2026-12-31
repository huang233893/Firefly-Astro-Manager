import { getLocale, t } from "./i18n.js";

export async function api(path, { method = "GET", body, query } = {}) {
  let url = `/api${path}`;
  if (query && Object.keys(query).length) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== "") params.set(key, value);
    }
    const qs = params.toString();
    if (qs) url += `?${qs}`;
  }
  const headers = { "X-AAM-Lang": getLocale() };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const message = (data && data.error) || t("errors.httpFailed", { status: res.status });
    const error = new Error(message);
    error.status = res.status;
    error.payload = data;
    // 远程会话失效（未登录 / 长时间无操作自动退出）：通知应用切到登录页
    if (
      data &&
      (data.code === "SESSION_IDLE" || (data.code === "UNAUTHORIZED" && !path.startsWith("/auth/")))
    ) {
      window.dispatchEvent(
        new CustomEvent("aam-unauthorized", { detail: { code: data.code } }),
      );
    }
    throw error;
  }
  return data;
}

export const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
