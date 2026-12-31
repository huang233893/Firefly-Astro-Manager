import { api } from "./api.js";
import { el, clear, toast } from "./ui.js";
import { t } from "./i18n.js";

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
    placeholder: t("login.password"),
    autocomplete: "current-password",
  });
  const submitButton = el("button", { type: "submit", class: "btn primary login-submit" }, t("login.signIn"));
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
          errorBox.textContent = t("login.passwordRequired");
          return;
        }
        submitButton.disabled = true;
        errorBox.textContent = "";
        try {
          await api("/auth/login", { method: "POST", body: { password } });
          toast(t("login.success"), "success", 1200);
          location.reload();
        } catch (error) {
          errorBox.textContent = error.message;
          passwordInput.select();
          submitButton.disabled = false;
        }
      },
    },
    el("label", { class: "login-label" }, t("login.password")),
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
          t("login.noPasswordHint"),
        ),
      );
    } else if (state.readOnly) {
      tips.appendChild(
        el(
          "div",
          { class: "hint-box", style: { marginTop: "12px" } },
          t("login.readOnlyHint"),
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
          el("p", { class: "muted" }, t("login.subtitle")),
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
