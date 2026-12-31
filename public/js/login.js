import { api } from "./api.js";
import { el, clear, toast } from "./ui.js";

/** 远程访问登录页（未登录或会话失效时显示） */
export function showLogin({ message } = {}) {
  const app = document.querySelector(".app");
  if (app) app.style.display = "none";
  document.getElementById("onboarding")?.remove();
  document.getElementById("login-screen")?.remove();

  const root = el("div", { id: "login-screen", class: "login-screen" });
  const passwordInput = el("input", {
    type: "password",
    class: "login-input",
    placeholder: "访问密码",
    autocomplete: "current-password",
  });
  const submitButton = el("button", { type: "submit", class: "btn primary login-submit" }, "登录");
  const errorBox = el("div", { class: "login-error" }, message || "");
  let state = { hasPassword: true, readOnly: false, enabled: true };

  const form = el(
    "form",
    {
      class: "login-form",
      onsubmit: async (event) => {
        event.preventDefault();
        const password = passwordInput.value;
        if (!password) {
          errorBox.textContent = "请输入访问密码";
          return;
        }
        submitButton.disabled = true;
        errorBox.textContent = "";
        try {
          await api("/auth/login", { method: "POST", body: { password } });
          toast("登录成功", "success", 1200);
          location.reload();
        } catch (error) {
          errorBox.textContent = error.message;
          passwordInput.select();
          submitButton.disabled = false;
        }
      },
    },
    el("label", { class: "login-label" }, "访问密码"),
    passwordInput,
    errorBox,
    submitButton,
  );

  const tips = el("div", { class: "login-tips" });
  const renderTips = () => {
    clear(tips);
    if (!state.hasPassword) {
      tips.appendChild(
        el(
          "div",
          { class: "hint-box", style: { marginTop: "12px" } },
          "这台电脑尚未设置访问密码。请先在运行软件的电脑上打开「设置 → Web 远程访问」设置密码，然后再回来登录。",
        ),
      );
    } else if (state.readOnly) {
      tips.appendChild(
        el(
          "div",
          { class: "hint-box", style: { marginTop: "12px" } },
          "当前已开启只读模式：登录后只能查看，不能修改或推送内容。",
        ),
      );
    }
  };

  root.appendChild(
    el(
      "div",
      { class: "login-card" },
      el(
        "div",
        { class: "login-head" },
        el("div", { class: "brand-mark lg" }, "F"),
        el(
          "div",
          {},
          el("h1", {}, "Firefly Astro Manager"),
          el("p", { class: "muted" }, "远程访问需要登录"),
        ),
      ),
      form,
      tips,
      el(
        "div",
        { class: "tiny faint", style: { textAlign: "center", marginTop: "14px" } },
        "Firefly Astro Manager · by Supermini233",
      ),
    ),
  );
  document.body.appendChild(root);
  renderTips();
  passwordInput.focus();

  api("/auth/status")
    .then((info) => {
      state = { ...state, ...info };
      renderTips();
      if (!info.hasPassword) {
        passwordInput.disabled = true;
        submitButton.disabled = true;
      }
    })
    .catch(() => {});
}
