import { spawn } from "node:child_process";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { getBlogRoot, getSettings } from "../settings.js";
import { HttpError } from "./fsx.js";

const STATUS_LABELS = {
  M: "修改",
  A: "新增",
  D: "删除",
  R: "重命名",
  C: "复制",
  U: "冲突",
  "?": "未跟踪",
  "!": "已忽略",
  T: "类型变更",
};

function run(args, { cwd, timeout = 120000, input } = {}) {
  return new Promise((resolve) => {
    const child = spawn("git", args, {
      cwd: cwd || getBlogRoot(),
      env: {
        ...process.env,
        // 禁止终端交互避免卡死；不设置 GIT_ASKPASS，让 Git Credential Manager 可以正常弹窗获取凭据
        GIT_TERMINAL_PROMPT: "0",
        GCM_INTERACTIVE: "auto",
        LANG: "C",
        LC_ALL: "C",
      },
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      stderr += `\n[超时] git ${args.join(" ")} 执行超过 ${Math.round(timeout / 1000)} 秒`;
    }, timeout);
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: `${stderr}${error.message}`, command: `git ${args.join(" ")}` });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, command: `git ${args.join(" ")}` });
    });
    if (input !== undefined) {
      child.stdin.write(input);
      child.stdin.end();
    }
  });
}

/** 识别 GitHub / SSH 认证类错误并给出可操作的中文提示 */
function authHint(result) {
  const text = `${result.stdout}\n${result.stderr}`;
  if (/Permission denied \(publickey\)|Host key verification failed/i.test(text)) {
    return "SSH 公钥认证失败：请把本机 ~/.ssh 下的 .pub 公钥内容添加到 GitHub → Settings → SSH and GPG keys；还没有密钥可执行 ssh-keygen -t ed25519 -C \"你的邮箱\" 生成。";
  }
  if (
    /Password authentication is not supported|Authentication failed|Invalid username or token|Support for password authentication was removed|could not read Username|terminal prompts disabled|Repository not found|HTTP Basic: Access denied|403/i.test(
      text,
    )
  ) {
    return "GitHub 已不再支持使用账号密码通过 HTTPS 推送：请在「推送凭据」中填入 GitHub Personal Access Token 并保存到系统凭据管理器，或点击「改用 SSH」把远端切到 git@github.com 形式。本地提交不会丢失，修好后点击「仅推送」即可。";
  }
  return null;
}

function ensureOk(result, action) {
  if (result.code !== 0) {
    throw new HttpError(500, `${action}失败：${(result.stderr || result.stdout || "").trim()}`, {
      command: result.command,
    });
  }
  return result;
}

export async function isRepo() {
  const result = await run(["rev-parse", "--is-inside-work-tree"], { timeout: 15000 });
  return result.code === 0 && result.stdout.trim() === "true";
}

function parsePorcelain(output) {
  const files = [];
  for (const line of output.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const indexCode = line[0];
    const workTreeCode = line[1];
    let filePath = line.slice(3).trim();
    let oldPath = null;
    if (filePath.includes(" -> ")) {
      const [from, to] = filePath.split(" -> ");
      oldPath = from.replace(/^"|"$/g, "");
      filePath = to.replace(/^"|"$/g, "");
    }
    const code = indexCode === "?" || indexCode === "!" ? indexCode : indexCode !== " " ? indexCode : workTreeCode;
    files.push({
      path: filePath,
      oldPath,
      indexCode,
      workTreeCode,
      code,
      label: STATUS_LABELS[code] || code,
      staged: indexCode !== " " && indexCode !== "?",
      untracked: indexCode === "?",
      conflicted: code === "U",
    });
  }
  return files;
}

export async function getStatus() {
  const initialized = await isRepo();
  if (!initialized) {
    return {
      initialized: false,
      branch: null,
      files: [],
      remotes: [],
      ahead: 0,
      behind: 0,
      hasUpstream: false,
      user: {},
      lastCommit: null,
    };
  }
  const statusResult = await run(["status", "--porcelain=v1", "-uall"]);
  const branchResult = await run(["rev-parse", "--abbrev-ref", "HEAD"]);
  const remoteResult = await run(["remote", "-v"]);
  const aheadResult = await run(["rev-list", "--left-right", "--count", "@{u}...HEAD"], { timeout: 20000 });
  const userResult = await run(["config", "user.name"]);
  const emailResult = await run(["config", "user.email"]);
  const lastCommitResult = await run(["log", "-1", "--pretty=format:%h|%an|%ad|%s", "--date=iso"], { timeout: 20000 });

  let ahead = 0;
  let behind = 0;
  const hasUpstream = aheadResult.code === 0 && /\d+\s+\d+/.test(aheadResult.stdout);
  if (hasUpstream) {
    const [left, right] = aheadResult.stdout.trim().split(/\s+/).map(Number);
    behind = left || 0;
    ahead = right || 0;
  }

  const remotes = remoteResult.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, url, type] = line.split(/\s+/);
      return { name, url, type };
    });

  let lastCommit = null;
  if (lastCommitResult.code === 0 && lastCommitResult.stdout.trim()) {
    const [hash, author, date, subject] = lastCommitResult.stdout.trim().split("|");
    lastCommit = { hash, author, date, subject };
  }

  // 空仓库（还没有任何提交）时 rev-parse --abbrev-ref HEAD 会失败，回退读取 symbolic-ref
  let branch = branchResult.code === 0 ? branchResult.stdout.trim() : "";
  if (!branch || branch === "HEAD") {
    const symbolic = await run(["symbolic-ref", "--short", "HEAD"], { timeout: 15000 });
    if (symbolic.code === 0 && symbolic.stdout.trim()) branch = symbolic.stdout.trim();
  }
  if (!branch) branch = getSettings().git?.branch || "main";

  return {
    initialized,
    branch: branch || null,
    files: parsePorcelain(statusResult.stdout),
    remotes,
    ahead,
    behind,
    hasUpstream,
    user: { name: userResult.stdout.trim(), email: emailResult.stdout.trim() },
    lastCommit,
  };
}

export async function getLog(limit = 20) {
  if (!(await isRepo())) return [];
  const result = await run([
    "log",
    `-n${Math.max(1, Math.min(100, Number(limit) || 20))}`,
    "--pretty=format:%h|%an|%ae|%ad|%s",
    "--date=iso",
  ]);
  if (result.code !== 0) return [];
  return result.stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [hash, author, email, date, subject] = line.split("|");
      return { hash, author, email, date, subject };
    });
}

export async function stage(paths) {
  ensureOk(await run(["add", "--", ...(paths && paths.length ? paths : ["."])]), "暂存");
  return getStatus();
}

export async function unstage(paths) {
  const targets = paths && paths.length ? ["--", ...paths] : [];
  const result = await run(["restore", "--staged", ...targets]);
  if (result.code !== 0) ensureOk(await run(["reset", "HEAD", ...targets]), "取消暂存");
  return getStatus();
}

export async function commit({ message, addAll = true, paths = [] }) {
  if (!message || !message.trim()) throw new HttpError(400, "提交信息不能为空");
  const status = await getStatus();
  if (!status.initialized) throw new HttpError(400, "当前博客目录还不是 git 仓库");
  if (status.user.name === "" || status.user.email === "") {
    throw new HttpError(
      400,
      "尚未设置 git 提交身份，请先在「Git 上传」里填写 user.name 与 user.email",
    );
  }
  if (addAll) {
    ensureOk(await run(["add", "-A"]), "暂存全部改动");
  } else if (paths.length) {
    ensureOk(await run(["add", "--", ...paths]), "暂存选中文件");
  }
  const result = await run(["commit", "-m", message]);
  if (result.code !== 0) {
    const text = `${result.stdout}${result.stderr}`;
    if (/nothing to commit|无文件要提交|nothing added to commit/i.test(text)) {
      return { committed: false, output: text.trim(), status: await getStatus() };
    }
    throw new HttpError(500, `提交失败：${text.trim()}`);
  }
  return { committed: true, output: `${result.stdout}${result.stderr}`.trim(), status: await getStatus() };
}

export async function push({ remote, branch } = {}) {
  if (!(await isRepo())) throw new HttpError(400, "当前博客目录还不是 git 仓库");
  const settings = getSettings();
  const branchName = branch || (await getStatus()).branch || settings.git.branch;
  const remoteName = remote || settings.git.remote;
  const status = await getStatus();
  const hasUpstream = status.hasUpstream;
  const args = hasUpstream ? ["push", remoteName, branchName] : ["push", "-u", remoteName, branchName];
  const result = await run(args, { timeout: 300000 });
  if (result.code !== 0) {
    const hint =
      authHint(result) ||
      "常见原因：远端地址错误、网络不通、远端有新提交需要先拉取，或凭据失效。可在「推送凭据」中更新 GitHub Token / 改用 SSH 后重试。";
    throw new HttpError(500, `推送失败：${(result.stderr || result.stdout).trim()}`, {
      command: result.command,
      authRequired: Boolean(authHint(result)),
      hint,
    });
  }
  return { output: `${result.stdout}${result.stderr}`.trim(), status: await getStatus() };
}

export async function pull({ remote, branch } = {}) {
  if (!(await isRepo())) throw new HttpError(400, "当前博客目录还不是 git 仓库");
  const settings = getSettings();
  const status = await getStatus();
  const branchName = branch || status.branch || settings.git.branch;
  const remoteName = remote || settings.git.remote;
  const result = await run(["pull", "--no-rebase", remoteName, branchName], { timeout: 300000 });
  if (result.code !== 0) {
    throw new HttpError(500, `拉取失败：${(result.stderr || result.stdout).trim()}`, {
      command: result.command,
      hint: authHint(result) || null,
    });
  }
  return { output: `${result.stdout}${result.stderr}`.trim(), status: await getStatus() };
}

export async function init({ remoteUrl, branch, userName, userEmail } = {}) {
  if (await isRepo()) throw new HttpError(400, "当前目录已经是 git 仓库");
  ensureOk(await run(["init", "-b", branch || getSettings().git.branch || "main"]), "初始化仓库");
  if (userName) ensureOk(await run(["config", "user.name", userName]), "设置用户名");
  if (userEmail) ensureOk(await run(["config", "user.email", userEmail]), "设置邮箱");
  if (remoteUrl) {
    ensureOk(await run(["remote", "add", getSettings().git.remote, remoteUrl]), "添加远端");
  }
  return getStatus();
}

export async function setRemote({ name = "origin", url }) {
  if (!(await isRepo())) throw new HttpError(400, "当前博客目录还不是 git 仓库");
  if (!url) throw new HttpError(400, "请填写远端地址");
  const existing = await run(["remote"]);
  const names = existing.stdout.split(/\r?\n/).map((line) => line.trim());
  if (names.includes(name)) {
    ensureOk(await run(["remote", "set-url", name, url]), "修改远端");
  } else {
    ensureOk(await run(["remote", "add", name, url]), "添加远端");
  }
  return getStatus();
}

export async function setIdentity({ userName, userEmail }) {
  if (userName) ensureOk(await run(["config", "user.name", userName]), "设置用户名");
  if (userEmail) ensureOk(await run(["config", "user.email", userEmail]), "设置邮箱");
  return getStatus();
}

export async function diff({ file, staged = false }) {
  if (!(await isRepo())) throw new HttpError(400, "当前博客目录还不是 git 仓库");
  const args = ["diff", "--no-color"];
  if (staged) args.push("--cached");
  if (file) args.push("--", file);
  const result = await run(args);
  if (result.code !== 0) throw new HttpError(500, `获取差异失败：${result.stderr.trim()}`);
  if (!result.stdout.trim() && file) {
    const tracked = await run(["ls-files", "--error-unmatch", file]);
    if (tracked.code !== 0) {
      const { readFile } = await import("node:fs/promises");
      const path = await import("node:path");
      const abs = path.resolve(getBlogRoot(), file);
      const content = await readFile(abs, "utf8");
      return content
        .split(/\r?\n/)
        .slice(0, 400)
        .map((line) => `+${line}`)
        .join("\n");
    }
  }
  return result.stdout;
}

/* ---------------- GitHub 凭据与 SSH ---------------- */

/** 查看本机 SSH 公钥情况 */
export async function sshKeyInfo() {
  const dir = path.join(os.homedir(), ".ssh");
  let keys = [];
  try {
    const entries = await fsp.readdir(dir);
    keys = entries
      .filter((name) => /\.pub$/i.test(name))
      .map((name) => ({ name, path: path.join(dir, name) }));
  } catch {
    keys = [];
  }
  return {
    dir,
    keys,
    hasKey: keys.length > 0,
    suggestedCommand: 'ssh-keygen -t ed25519 -C "your_email@example.com"',
  };
}

/**
 * 把 GitHub 用户名 + Personal Access Token 保存到系统凭据管理器（Git Credential Manager）。
 * 先清除该 host 下可能残留的旧密码凭据，再写入新凭据；Token 不会写入本软件的任何配置文件。
 */
export async function saveCredential({ username, token, host = "github.com", protocol = "https" } = {}) {
  const user = String(username || "").trim();
  const secret = String(token || "").trim();
  if (!user) throw new HttpError(400, "请填写 GitHub 用户名");
  if (!secret) throw new HttpError(400, "请填写 Personal Access Token");

  const helperResult = await run(["config", "--get-all", "credential.helper"], { timeout: 15000 });
  let helpers = helperResult.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!helpers.length) {
    // 没有配置凭据助手时 approve 不会持久化，自动补上 Git 自带的 manager
    ensureOk(await run(["config", "--global", "credential.helper", "manager"], { timeout: 15000 }), "配置凭据管理器");
    helpers = ["manager"];
  }

  // 先清掉旧凭据（例如过期的密码），避免继续使用
  await run(["credential", "reject"], {
    input: `protocol=${protocol}\nhost=${host}\n\n`,
    timeout: 20000,
  });
  await run(["credential", "reject"], {
    input: `protocol=${protocol}\nhost=${host}\nusername=${user}\n\n`,
    timeout: 20000,
  });

  const approved = await run(["credential", "approve"], {
    input: `protocol=${protocol}\nhost=${host}\nusername=${user}\npassword=${secret}\n\n`,
    timeout: 20000,
  });
  if (approved.code !== 0) {
    throw new HttpError(500, `保存凭据失败：${(approved.stderr || approved.stdout).trim()}`, {
      command: approved.command,
    });
  }
  return { saved: true, host, protocol, username: user, helpers };
}

function toSshUrl(url) {
  const match = /^https?:\/\/(?:[^@/]+@)?github\.com\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/i.exec(String(url || "").trim());
  if (!match) return null;
  return `git@github.com:${match[1]}/${match[2]}.git`;
}

/** 把 GitHub HTTPS 远端切换为 SSH 地址 */
export async function switchRemoteToSsh({ remote = "origin" } = {}) {
  if (!(await isRepo())) throw new HttpError(400, "当前博客目录还不是 git 仓库");
  const current = await run(["remote", "get-url", remote], { timeout: 15000 });
  if (current.code !== 0) {
    throw new HttpError(400, `找不到远端 ${remote}，请先在「远端与提交身份」中填写远端地址`);
  }
  const url = current.stdout.trim();
  const ssh = await sshKeyInfo();
  if (/^git@/i.test(url) || /^ssh:\/\//i.test(url)) {
    return { changed: false, url, ssh };
  }
  const next = toSshUrl(url);
  if (!next) {
    throw new HttpError(400, `无法自动转换该远端地址：${url}（仅支持 github.com 的 HTTPS 地址）`);
  }
  ensureOk(await run(["remote", "set-url", remote, next], { timeout: 15000 }), "切换 SSH 远端");
  return { changed: true, url: next, ssh };
}
