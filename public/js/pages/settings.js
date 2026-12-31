import { api } from "../api.js";
import { el, clear, toast, field, loadingState, modal, copyText, badge } from "../ui.js";
import { updateCard, webUpdateCard } from "../update-ui.js";

export async function mount(view, ctx) {
  const body = el("div", {}, loadingState("读取设置…"));
  view.appendChild(body);
  const settings = await api("/settings");
  clear(body);

  const web = settings.web || {};

  const blogRootInput = el("input", { type: "text", value: settings.blogRoot });
  const portInput = el("input", { type: "number", value: settings.previewPort });
  const tzInput = el("input", { type: "text", value: settings.timezoneOffset });
  const fontSizeInput = el("input", { type: "number", value: settings.editorFontSize, min: "12", max: "20" });
  const historyInput = el("input", { type: "number", value: settings.historyLimit, min: "5", max: "200" });
  const autoBackupInput = el("input", { type: "checkbox", checked: settings.autoBackupOnEdit });
  const remoteInput = el("input", { type: "text", value: settings.git?.remote || "origin" });
  const branchInput = el("input", { type: "text", value: settings.git?.branch || "main" });
  const templateInput = el("input", { type: "text", value: settings.git?.commitTemplate || "content: {summary}" });

  /* ---------- Web 远程访问控件 ---------- */
  const webEnabledInput = el("input", { type: "checkbox", checked: Boolean(web.enabled) });
  const webPortInput = el("input", { type: "number", value: web.port || 4322, min: "1024", max: "65535" });
  const webReadOnlyInput = el("input", { type: "checkbox", checked: Boolean(web.readOnly) });
  const webAuthLocalInput = el("input", { type: "checkbox", checked: Boolean(web.requireAuthLocal) });
  const idleOptions = [0, 15, 30, 60, 120, 240];
  const idleCurrent = Number(web.idleMinutes) || 0;
  const webIdleInput = el(
    "select",
    {},
    ...idleOptions.map((value) =>
      el(
        "option",
        { value: String(value), selected: value === idleCurrent },
        value === 0 ? "关闭（不限制）" : value < 60 ? `${value} 分钟` : `${value / 60} 小时`,
      ),
    ),
    el("option", { value: "custom", selected: idleCurrent > 0 && !idleOptions.includes(idleCurrent) }, "自定义…"),
  );
  const webIdleCustomInput = el("input", {
    type: "number",
    min: "1",
    max: "1440",
    value: idleCurrent > 0 && !idleOptions.includes(idleCurrent) ? idleCurrent : "",
    placeholder: "自定义分钟数",
  });
  const idleCustomField = field("自定义分钟数", webIdleCustomInput, {
    hint: "1–1440 分钟，留空按 30 分钟保存",
  });
  idleCustomField.style.display =
    idleCurrent > 0 && !idleOptions.includes(idleCurrent) ? "" : "none";
  webIdleInput.addEventListener("change", () => {
    idleCustomField.style.display = webIdleInput.value === "custom" ? "" : "none";
  });
  const currentPasswordInput = el("input", { type: "password", placeholder: web.hasPassword ? "当前密码" : "尚未设置" });
  const newPasswordInput = el("input", { type: "password", placeholder: "至少 8 位" });
  const confirmPasswordInput = el("input", { type: "password", placeholder: "再次输入新密码" });
  const netBox = el("div", { class: "col", style: { gap: "10px" } }, loadingState("读取网络地址…"));

  const collectWeb = () => ({
    enabled: webEnabledInput.checked,
    port: Number(webPortInput.value) || 4322,
    readOnly: webReadOnlyInput.checked,
    requireAuthLocal: webAuthLocalInput.checked,
    idleMinutes:
      webIdleInput.value === "custom"
        ? Math.max(1, Math.min(1440, Number(webIdleCustomInput.value) || 30))
        : Number(webIdleInput.value) || 0,
  });

  const save = async (button, { restart = false } = {}) => {
    button.disabled = true;
    try {
      await api("/settings", {
        method: "PUT",
        body: {
          blogRoot: blogRootInput.value.trim(),
          previewPort: Number(portInput.value) || 4321,
          timezoneOffset: tzInput.value.trim() || "+08:00",
          editorFontSize: Number(fontSizeInput.value) || 14,
          historyLimit: Number(historyInput.value) || 30,
          autoBackupOnEdit: autoBackupInput.checked,
          git: {
            remote: remoteInput.value.trim() || "origin",
            branch: branchInput.value.trim() || "main",
            commitTemplate: templateInput.value.trim(),
          },
          web: collectWeb(),
        },
      });
      toast("设置已保存", "success");
      if (restart && window.desktop?.restart) {
        await window.desktop.restart();
        return;
      }
      await ctx.refreshShell();
      if (location.hash.includes("/settings")) location.reload();
    } catch (error) {
      toast(error.message, "error", 6000);
    } finally {
      button.disabled = false;
    }
  };

  const savePassword = async (button) => {
    const next = newPasswordInput.value;
    if (next.length < 8) {
      toast("新密码至少 8 位", "error");
      return;
    }
    if (next !== confirmPasswordInput.value) {
      toast("两次输入的新密码不一致", "error");
      return;
    }
    button.disabled = true;
    try {
      await api("/auth/password", {
        method: "POST",
        body: { currentPassword: currentPasswordInput.value, newPassword: next },
      });
      toast("访问密码已更新", "success");
      newPasswordInput.value = "";
      confirmPasswordInput.value = "";
      currentPasswordInput.value = "";
      if (location.hash.includes("/settings")) location.reload();
    } catch (error) {
      toast(error.message, "error", 6000);
    } finally {
      button.disabled = false;
    }
  };

  const logoutAll = async (button) => {
    button.disabled = true;
    try {
      await api("/auth/logout-all", { method: "POST", body: {} });
      toast("已退出所有设备", "success");
      location.reload();
    } catch (error) {
      toast(error.message, "error", 6000);
      button.disabled = false;
    }
  };

  const logoutSelf = async () => {
    try {
      await api("/auth/logout", { method: "POST", body: {} });
      location.reload();
    } catch (error) {
      toast(error.message, "error");
    }
  };

  const loadNetwork = async () => {
    clear(netBox);
    netBox.appendChild(loadingState("读取网络地址…"));
    try {
      const net = await api("/network");
      clear(netBox);
      if (!net.urls.length) {
        netBox.appendChild(el("div", { class: "tiny faint" }, "未检测到局域网网卡地址"));
        return;
      }
      const primary = net.urls[0];
      const qrBox = el("div", { class: "qr-box" });
      api("/qrcode", { method: "POST", body: { text: primary } })
        .then((result) => {
          clear(qrBox);
          qrBox.innerHTML = result.svg;
        })
        .catch(() => {
          clear(qrBox);
          qrBox.appendChild(el("div", { class: "tiny faint" }, "二维码生成失败"));
        });
      netBox.appendChild(
        el(
          "div",
          { class: "web-access" },
          el(
            "div",
            { class: "web-access-info" },
            el(
              "div",
              { class: "tiny faint" },
              net.enabled
                ? "手机与电脑连接同一 Wi-Fi / 局域网后，打开以下地址并输入访问密码："
                : "远程访问尚未开启：保存并重启后，以下地址才可访问：",
            ),
            net.urls.map((url, index) =>
              el(
                "div",
                { class: "web-url-row" },
                index === 0 ? badge("主地址", "green") : badge("备用", "gray"),
                el("span", { class: "mono tiny", style: { wordBreak: "break-all" } }, url),
                el("button", { class: "btn xs ghost", onclick: () => copyText(url) }, "复制"),
              ),
            ),
            el(
              "div",
              { class: "hint-box tiny", style: { marginTop: "8px" } },
              `Windows 防火墙若拦截访问，可在管理员终端执行：netsh advfirewall firewall add rule name="Firefly Astro Manager Web" dir=in action=allow protocol=TCP localport=${net.port}`,
            ),
            el(
              "div",
              { class: "tiny faint", style: { marginTop: "6px", lineHeight: "1.8" } },
              "局域网内使用 HTTP + 访问密码即可；如需公网访问，建议通过 Tailscale、Cloudflare Tunnel 或反向代理（自带 HTTPS）转发到本端口，不要直接把端口映射到公网。",
            ),
          ),
          el(
            "div",
            { class: "qr-wrap" },
            qrBox,
            el("div", { class: "tiny faint", style: { textAlign: "center", marginTop: "6px" } }, "手机扫码打开主地址"),
          ),
        ),
      );
    } catch (error) {
      clear(netBox);
      netBox.appendChild(el("div", { class: "err-box" }, error.message));
    }
  };

  const browse = async () => {
    if (!window.desktop?.pickFolder) {
      toast("浏览器模式下请直接粘贴路径", "info");
      return;
    }
    const dir = await window.desktop.pickFolder({
      title: "选择 Astro 博客根目录",
      defaultPath: blogRootInput.value.trim() || undefined,
    });
    if (dir) blogRootInput.value = dir;
  };

  const rescan = async (button) => {
    button.disabled = true;
    const box = el("div", { class: "col", style: { gap: "8px", minWidth: "min(520px, 80vw)" } }, loadingState("正在扫描本机磁盘…"));
    const dialog = modal({ title: "重新扫描本机博客", content: box, wide: true });
    try {
      const result = await api("/discover");
      clear(box);
      const items = result.items || [];
      if (!items.length) {
        box.appendChild(el("div", { class: "empty" }, "没有扫描到其他 Astro 博客"));
        return;
      }
      for (const item of items) {
        box.appendChild(
          el(
            "div",
            { class: "ob-item" },
            el(
              "div",
              { class: "ob-item-main" },
              el(
                "div",
                { class: "row" },
                el("b", {}, item.name),
                item.features?.includes("Firefly") ? el("span", { class: "badge green" }, "Firefly") : null,
                item.path === settings.blogRoot ? el("span", { class: "badge blue" }, "当前") : null,
              ),
              el("div", { class: "tiny faint mono" }, item.path),
              el("div", { class: "tiny faint" }, (item.features || []).join(" · ") || "Astro 博客"),
            ),
            el(
              "button",
              {
                class: "btn sm primary",
                onclick: async (event) => {
                  const btn = event.currentTarget;
                  btn.disabled = true;
                  try {
                    await api("/settings", { method: "PUT", body: { blogRoot: item.path } });
                    toast("已切换博客", "success", 1200);
                    dialog.close();
                    location.reload();
                  } catch (error) {
                    toast(error.message, "error", 5000);
                    btn.disabled = false;
                  }
                },
              },
              item.path === settings.blogRoot ? "重新载入" : "切换",
            ),
          ),
        );
      }
    } catch (error) {
      clear(box);
      box.appendChild(el("div", { class: "err-box" }, error.message));
    } finally {
      button.disabled = false;
    }
  };

  const isDesktop = Boolean(window.desktop?.isDesktop);
  const restartButton = isDesktop
    ? el(
        "button",
        {
          class: "btn",
          onclick: (event) => save(event.currentTarget, { restart: true }),
          title: "保存设置并重启桌面应用",
        },
        "保存并重启应用",
      )
    : null;

  /* ---------- 桌面与托盘（仅桌面版） ---------- */
  const desktopCard = isDesktop
    ? (() => {
        const closeSelect = el(
          "select",
          {},
          el("option", { value: "ask" }, "每次关闭时询问"),
          el("option", { value: "tray" }, "隐藏到系统托盘常驻"),
          el("option", { value: "quit" }, "直接退出应用"),
        );
        const autoLaunchInput = el("input", { type: "checkbox" });
        const trayStatus = el("div", { class: "tiny faint", style: { lineHeight: "1.7" } }, "读取桌面设置…");
        const renderConfig = (cfg) => {
          closeSelect.value = cfg.closeAction || "ask";
          autoLaunchInput.checked = Boolean(cfg.autoLaunch);
          autoLaunchInput.disabled = !cfg.autoLaunchSupported;
          trayStatus.textContent = cfg.trayAvailable
            ? "关闭窗口时可选择隐藏到系统托盘常驻（内嵌服务与远程访问继续运行）或直接退出；关闭询问框里勾选「记住我的选择」后不再询问，可随时在这里修改。"
            : "当前环境未创建托盘图标，关闭窗口将直接退出。";
        };
        const applyConfig = async (patch) => {
          try {
            const cfg = await window.desktop.setConfig(patch);
            renderConfig(cfg);
            toast("桌面设置已保存", "success", 1500);
          } catch (error) {
            toast(error.message, "error");
          }
        };
        closeSelect.addEventListener("change", () => applyConfig({ closeAction: closeSelect.value }));
        autoLaunchInput.addEventListener("change", () => applyConfig({ autoLaunch: autoLaunchInput.checked }));
        window.desktop
          .getConfig()
          .then(renderConfig)
          .catch(() =>
            renderConfig({
              closeAction: "ask",
              autoLaunch: false,
              trayAvailable: false,
              autoLaunchSupported: false,
            }),
          );
        return el(
          "div",
          { class: "card" },
          el("div", { class: "card-title" }, el("h2", {}, "桌面与托盘")),
          el(
            "div",
            { class: "form-grid" },
            field("关闭窗口时", closeSelect, { hint: "修改后立即生效，无需重启" }),
            el("label", { class: "chk-row" }, autoLaunchInput, "开机自动启动（默认关闭；开机后直接常驻托盘）"),
            trayStatus,
          ),
        );
      })()
    : null;

  const webCard = el(
    "div",
    { class: "card" },
    el(
      "div",
      { class: "card-title" },
      el("h2", {}, "Web 远程访问"),
      el("span", { class: "tiny faint" }, "默认关闭；开启后可用手机/其他电脑浏览器访问"),
    ),
    el(
      "div",
      { class: "web-grid" },
      el(
        "div",
        { class: "form-grid" },
        el(
          "div",
          { class: "card-title", style: { marginBottom: "0" } },
          el("h2", {}, "访问设置"),
          el("span", { class: "tiny faint" }, web.enabled ? "已开启远程访问" : "未开启（仅本机访问）"),
        ),
        el("label", { class: "chk-row" }, webEnabledInput, "启用远程访问（监听 0.0.0.0）"),
        el(
          "div",
          { class: "form-row" },
          field("访问端口", webPortInput, { hint: "默认 4322，修改后需重启生效" }),
          field("无操作自动退出", webIdleInput, {
            hint: "离开网页超过该时长后需要重新输入密码；仅对需要登录的访问生效",
          }),
        ),
        idleCustomField,
        el(
          "div",
          { class: "chk-stack" },
          el("label", { class: "chk-row" }, webReadOnlyInput, "只读模式（远程只能查看，不能修改/推送）"),
          el("label", { class: "chk-row" }, webAuthLocalInput, "本机访问也需要登录"),
        ),
        el(
          "div",
          { class: "row wrap" },
          el("button", { class: "btn primary", onclick: (event) => save(event.currentTarget) }, "保存远程访问设置"),
          restartButton,
          el("button", { class: "btn ghost", onclick: () => loadNetwork() }, "刷新地址"),
        ),
        el(
          "div",
          { class: "tiny faint" },
          isDesktop
            ? "提示：修改端口或开关后需要重启应用生效，可点击「保存并重启应用」。"
            : "提示：修改端口或开关后需要重启服务（Ctrl+C 后重新 npm start）生效。",
        ),
      ),
      el(
        "div",
        { class: "form-grid web-col-pass" },
        el(
          "div",
          { class: "card-title", style: { marginBottom: "0" } },
          el("h2", {}, "访问密码"),
          el(
            "span",
            { class: "tiny faint" },
            web.hasPassword ? "已设置访问密码" : "尚未设置（开启远程访问前必须设置）",
          ),
        ),
        el(
          "div",
          { class: "form-row" },
          field("当前密码", currentPasswordInput),
          field("新密码", newPasswordInput, { hint: "至少 8 位" }),
        ),
        field("确认新密码", confirmPasswordInput),
        el(
          "div",
          { class: "row wrap" },
          el("button", { class: "btn", onclick: (event) => savePassword(event.currentTarget) }, "保存密码"),
          web.hasPassword
            ? el("button", { class: "btn ghost danger", onclick: (event) => logoutAll(event.currentTarget) }, "退出所有设备")
            : null,
          !window.desktop?.isDesktop
            ? el("button", { class: "btn ghost", onclick: logoutSelf }, "退出登录")
            : null,
        ),
      ),
    ),
    el("div", { class: "divider" }),
    el(
      "div",
      { class: "card-title", style: { marginBottom: "8px" } },
      el("h2", {}, "访问地址与二维码"),
    ),
    netBox,
  );

  const blogCard = el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, "博客与运行")),
    el(
      "div",
      { class: "form-grid" },
      field(
        "博客根目录",
        el("div", { class: "row" }, blogRootInput, el("button", { class: "btn ghost", onclick: browse }, "浏览…")),
        { hint: "包含 astro.config.mjs 与 src/content 的目录，例如 D:\\Astroblogtest" },
      ),
      el(
        "div",
        { class: "form-row" },
        field("预览端口", portInput, { hint: "astro dev 使用的端口，下次启动本地运行时生效" }),
        field("时区偏移", tzInput, { hint: "写入 frontmatter 的时间时使用" }),
      ),
      el(
        "div",
        { class: "form-row" },
        field("编辑器字号", fontSizeInput),
        field("历史版本上限", historyInput, { hint: "每篇文章保留的自动备份份数" }),
      ),
      el("label", { class: "chk-row" }, autoBackupInput, "保存文章前自动生成历史版本"),
      el(
        "div",
        { class: "row wrap" },
        el("button", { class: "btn primary", onclick: (event) => save(event.currentTarget) }, "保存设置"),
        el("button", { class: "btn", onclick: (event) => rescan(event.currentTarget) }, "重新扫描博客"),
        el(
          "button",
          {
            class: "btn ghost",
            onclick: async () => {
              await api("/open-folder", { method: "POST", body: {} });
            },
          },
          "打开博客目录",
        ),
      ),
      el(
        "div",
        { class: "tiny faint" },
        "提示：修改预览端口后，下次点击「启动」时会使用新端口；面板自身端口由桌面应用自动分配。",
      ),
    ),
  );

  const gitCard = el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, "Git 默认值")),
    el(
      "div",
      { class: "form-grid" },
      el(
        "div",
        { class: "form-row" },
        field("远端名称", remoteInput),
        field("默认分支", branchInput),
      ),
      field("提交信息模板", templateInput, { hint: "占位符 {summary} 会替换为改动摘要" }),
      el(
        "div",
        { class: "row wrap" },
        el("button", { class: "btn", onclick: (event) => save(event.currentTarget) }, "保存 Git 设置"),
      ),
    ),
  );

  const recentCard = el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, "最近使用的博客")),
    settings.recentBlogs?.length
      ? el(
          "div",
          { class: "col", style: { gap: "6px" } },
          settings.recentBlogs.map((dir) =>
            el(
              "div",
              { class: "row" },
              el("span", { class: "mono tiny", style: { flex: "1", wordBreak: "break-all" } }, dir),
              dir === settings.blogRoot ? el("span", { class: "badge blue" }, "当前") : null,
            ),
          ),
        )
      : el("div", { class: "tiny faint" }, "暂无历史记录"),
  );

  const aboutCard = el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, "关于")),
    el(
      "div",
      { class: "small muted", style: { lineHeight: "1.8" } },
      isDesktop
        ? `Firefly Astro Manager （作者：Supermini233） 一款便捷的运维工具，帮助你管理 Firefly 主题 Astro 博客。`
        : "Firefly Astro Manager （作者：Supermini233） 一款便捷的运维工具，帮助你管理 Firefly 主题 Astro 博客。",
    ),
  );

  const pathEntries = Object.entries(settings.blogPaths || {});
  const pathMid = Math.ceil(pathEntries.length / 2);
  const renderPathList = (entries) =>
    el(
      "dl",
      { class: "kv" },
      entries.map(([key, value]) => [
        el("dt", {}, key),
        el("dd", { class: "mono tiny" }, value),
      ]),
    );
  const pathsCard = el(
    "div",
    { class: "card" },
    el("div", { class: "card-title" }, el("h2", {}, "识别到的路径")),
    el(
      "div",
      { class: "kv-columns" },
      renderPathList(pathEntries.slice(0, pathMid)),
      renderPathList(pathEntries.slice(pathMid)),
    ),
  );

  body.appendChild(
    el(
      "div",
      { class: "settings-page" },
      el(
        "div",
        { class: "grid cols-2 settings-grid" },
        blogCard,
        el("div", { class: "col settings-col" }, gitCard, recentCard),
      ),
      el(
        "div",
        { class: "grid cols-2 settings-grid" },
        el("div", { class: "col settings-col" }, desktopCard, aboutCard),
        el("div", { class: "col settings-col" }, isDesktop ? updateCard(ctx) : webUpdateCard()),
      ),
      webCard,
      pathsCard,
    ),
  );
  loadNetwork();
}
