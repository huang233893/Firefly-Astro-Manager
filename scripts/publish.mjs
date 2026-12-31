// 上传助手：把 Firefly Astro Manager 软件源码上传到 GitHub 仓库，并发布 Release
//
// 安全约束（防止误上传）：
//   1. 只操作软件自身仓库 huang233893/Firefly-Astro-Manager，绝不操作任何 Astro 博客项目仓库
//   2. 校验当前目录确实是软件项目（package.json name / 关键文件），且不是博客项目目录
//   3. 校验 git origin 远端必须等于软件仓库地址
//   4. 提交前检查暂存文件，出现 node_modules/、release/、data/、.trae/、日志等直接取消并终止
//   5. Token 只在当前进程内存中使用，不写入任何文件、不打印
//
// 用法：
//   node scripts/publish.mjs                       # 交互式菜单
//   node scripts/publish.mjs repo                  # 只上传源码仓库（git 提交 + 推送 main）
//   node scripts/publish.mjs release patch         # 只发布 Release（构建 + 上传）
//   node scripts/publish.mjs all patch --notes "…" # 先上传仓库，再发布 Release
// 通用参数：--yes（跳过确认）、--dry-run（只预览不提交/不上传）、--message "…"（提交说明）
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { readVersion } from "./version.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const EXPECTED_OWNER = "huang233893";
const EXPECTED_REPO = "Firefly-Astro-Manager";
const EXPECTED_FULL = `${EXPECTED_OWNER}/${EXPECTED_REPO}`;
const EXPECTED_REMOTE = `https://github.com/${EXPECTED_FULL}.git`;
const TOKEN_FILE = path.join(ROOT, ".trae", "gh-token.txt");

// 这些路径永远不应该进入软件仓库
const FORBIDDEN_STAGED = [
  { re: /^node_modules\//, label: "依赖目录 node_modules/" },
  { re: /^release\//, label: "打包产物 release/" },
  { re: /^data\//, label: "本地数据 data/" },
  { re: /^\.trae\//, label: "工具目录 .trae/" },
  { re: /(^|\/)dev-app-update\.yml$/, label: "更新测试配置 dev-app-update.yml" },
  { re: /\.log$/i, label: "日志文件 *.log" },
];

function fail(message) {
  console.error(`\n[已终止] ${message}`);
  process.exit(1);
}

function printBanner() {
  console.log("");
  console.log("==================================================================");
  console.log("  Firefly Astro Manager · 上传助手");
  console.log(`  上传目标：GitHub 软件仓库 ${EXPECTED_FULL}`);
  console.log("  仓库说明：这是【软件本身】的源码仓库，不是 Astro 博客内容仓库");
  console.log("  保护规则：只操作软件仓库，不会上传到任何博客项目仓库");
  console.log("==================================================================");
  console.log("");
}

/* ---------------- 安全校验 ---------------- */

function assertSoftwareRepo() {
  const pkgFile = path.join(ROOT, "package.json");
  if (!fs.existsSync(pkgFile)) fail("找不到 package.json，脚本不在软件项目目录中");
  let pkg = null;
  try {
    pkg = JSON.parse(fs.readFileSync(pkgFile, "utf8"));
  } catch {
    fail("package.json 无法解析，已终止");
  }
  if (pkg.name !== "firefly-astro-manager") {
    fail(`package.json 的 name=${pkg.name || "(空)"}，不是 firefly-astro-manager，已终止（防止误上传到其他项目）`);
  }
  const mustHave = ["electron-builder.yml", path.join("electron", "updater.cjs"), path.join("scripts", "release.mjs")];
  for (const rel of mustHave) {
    if (!fs.existsSync(path.join(ROOT, rel))) {
      fail(`缺少软件项目关键文件 ${rel}，已终止（防止在错误目录执行）`);
    }
  }
  // 软件仓库根目录不应该同时是 Astro 博客项目目录
  if (fs.existsSync(path.join(ROOT, "astro.config.mjs")) && fs.existsSync(path.join(ROOT, "src", "content"))) {
    fail("当前目录同时包含 astro.config.mjs 与 src/content，疑似 Astro 博客项目目录，已终止（防止误上传到博客项目仓库）");
  }
  const inside = git(["rev-parse", "--is-inside-work-tree"], { allowFail: true });
  if (inside.status !== 0 || inside.stdout.trim() !== "true") {
    fail("当前目录不是 git 仓库，请先执行 git init -b main");
  }
  return pkg;
}

function normalizeRemote(url) {
  return String(url || "")
    .trim()
    .replace(/^git@github\.com:/i, "https://github.com/")
    .replace(/^ssh:\/\/git@github\.com\//i, "https://github.com/")
    .replace(/\.git$/i, "")
    .toLowerCase();
}

function assertRemote() {
  const res = git(["remote", "get-url", "origin"], { allowFail: true });
  let url = res.status === 0 ? res.stdout.trim() : "";
  if (!url) {
    console.log(`未找到 origin 远端，自动添加为 ${EXPECTED_REMOTE}`);
    const added = git(["remote", "add", "origin", EXPECTED_REMOTE], { allowFail: true });
    if (added.status !== 0) fail(`添加 origin 失败：${(added.stderr || added.stdout).trim()}`);
    url = EXPECTED_REMOTE;
  }
  if (normalizeRemote(url) !== normalizeRemote(EXPECTED_REMOTE)) {
    fail(
      `当前 origin 远端为 ${url}，与软件仓库 ${EXPECTED_FULL} 不一致，已终止（防止上传到博客项目仓库或其他仓库）。\n` +
        `如确实需要上传到软件仓库，请先执行：git -C "${ROOT}" remote set-url origin ${EXPECTED_REMOTE}`,
    );
  }
  console.log(`已确认上传目标：${EXPECTED_FULL}（origin = ${url}）`);
}

/* ---------------- git 与交互工具 ---------------- */

function git(args, { allowFail = false, env = {} } = {}) {
  const res = spawnSync("git", ["-C", ROOT, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...env },
    windowsHide: true,
  });
  const stdout = res.stdout || "";
  const stderr = res.stderr || "";
  if (res.status !== 0 && !allowFail) {
    throw new Error(`git ${args.join(" ")} 失败：${(stderr || stdout).trim()}`);
  }
  return { status: res.status, stdout, stderr };
}

function isInteractive() {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

function ask(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (answer) => {
      rl.close();
      resolve(String(answer || "").trim());
    });
  });
}

/** 隐藏输入（用于 Token，输入时不回显、不保存） */
function askSecret(question) {
  if (!process.stdin.isTTY) return Promise.resolve("");
  process.stdout.write(question);
  return new Promise((resolve) => {
    const stdin = process.stdin;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let value = "";
    const finish = (result) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener("data", onData);
      process.stdout.write("\n");
      resolve(result);
    };
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\u0003") {
          process.stdout.write("\n");
          process.exit(130);
        }
        if (ch === "\r" || ch === "\n") {
          finish(value.trim());
          return;
        }
        if (ch === "\u007f" || ch === "\b") {
          if (value.length) {
            value = value.slice(0, -1);
            process.stdout.write("\b \b");
          }
          continue;
        }
        if (ch >= " ") {
          value += ch;
          process.stdout.write("*");
        }
      }
    };
    stdin.on("data", onData);
  });
}

function parseArgs(list) {
  const flags = new Set();
  const options = {};
  const positionals = [];
  const valueFlags = new Set(["--message", "--notes", "--notes-file", "--version"]);
  for (let i = 0; i < list.length; i += 1) {
    const arg = list[i];
    if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      if (eq !== -1) {
        const key = arg.slice(0, eq);
        flags.add(key);
        options[key] = arg.slice(eq + 1);
      } else if (valueFlags.has(arg)) {
        flags.add(arg);
        options[arg] = list[i + 1] ?? "";
        i += 1;
      } else {
        flags.add(arg);
      }
    } else {
      positionals.push(arg);
    }
  }
  return { flags, options, positionals };
}

/** 提取传给 release.mjs 的参数（去掉上传助手自己的 --yes / --message） */
function extractReleaseArgs(raw, commandIndex) {
  const out = [];
  for (let i = commandIndex + 1; i < raw.length; i += 1) {
    const arg = raw[i];
    if (arg === "--yes") continue;
    if (arg === "--message") {
      i += 1;
      continue;
    }
    if (arg.startsWith("--message=")) continue;
    out.push(arg);
  }
  return out;
}

function checkStagedFiles() {
  const out = git(["diff", "--cached", "--name-only"]).stdout;
  const files = out.split(/\r?\n/).filter(Boolean);
  const bad = files.filter((file) => FORBIDDEN_STAGED.some((rule) => rule.re.test(file)));
  if (bad.length) {
    git(["reset", "-q"], { allowFail: true });
    const reasons = bad
      .slice(0, 10)
      .map((file) => {
        const rule = FORBIDDEN_STAGED.find((item) => item.re.test(file));
        return `  - ${file}（${rule?.label || "不应上传"}）`;
      })
      .join("\n");
    fail(`检测到不应上传到软件仓库的文件，已取消暂存并终止：\n${reasons}\n请检查 .gitignore 后再试。`);
  }
  return files;
}

/* ---------------- 上传源码仓库 ---------------- */

function pushBranch(branch) {
  let res = git(["push", "-u", "origin", branch], { allowFail: true });
  if (res.status !== 0 && /Connection was reset|unable to access|Failed to connect|timed out|Recv failure/i.test(res.stderr + res.stdout)) {
    console.log("首次推送网络异常，改用 HTTP/1.1 重试…");
    res = git(["-c", "http.version=HTTP/1.1", "push", "-u", "origin", branch], { allowFail: true });
  }
  if (res.status !== 0) fail(`推送失败：${(res.stderr || res.stdout).trim()}`);
  const output = (res.stderr || res.stdout).trim();
  if (output) console.log(output);
}

async function uploadRepo({ message = "", yes = false, dryRun = false } = {}) {
  assertSoftwareRepo();
  assertRemote();

  const branchRes = git(["rev-parse", "--abbrev-ref", "HEAD"], { allowFail: true });
  const branch = branchRes.status === 0 && branchRes.stdout.trim() ? branchRes.stdout.trim() : "main";
  if (branch !== "main") console.log(`提示：当前分支为 ${branch}（默认主分支为 main，仍会推送到 origin/${branch}）`);

  const status = git(["status", "--porcelain"]).stdout.split(/\r?\n/).filter(Boolean);
  if (!status.length) {
    console.log("工作区没有需要提交的改动。");
  } else {
    console.log(`检测到 ${status.length} 个改动文件（已按 .gitignore 过滤）：`);
    for (const line of status.slice(0, 20)) console.log(`  ${line}`);
    if (status.length > 20) console.log(`  ... 共 ${status.length} 个`);
  }

  if (dryRun) {
    console.log("\n[dry-run] 仅预览：不会执行 git add / commit / push。");
    return;
  }

  git(["add", "-A"]);
  const staged = checkStagedFiles();
  if (staged.length) {
    const commitMessage = message || "chore: 更新 Firefly Astro Manager 源码";
    console.log(`\n将提交 ${staged.length} 个文件，提交说明：${commitMessage}`);
  } else {
    console.log("\n没有需要提交的改动，将直接推送已有提交。");
  }

  if (!yes) {
    if (!isInteractive()) fail("非交互环境请添加 --yes 参数确认上传");
    const answer = await ask(`\n确认上传源码到 ${EXPECTED_FULL}（不是博客项目仓库）？输入 YES 继续：`);
    if (answer.toUpperCase() !== "YES") {
      if (staged.length) git(["reset", "-q"], { allowFail: true });
      console.log("已取消，未提交也未推送。");
      return;
    }
  }

  if (staged.length) {
    const commitMessage = message || "chore: 更新 Firefly Astro Manager 源码";
    const committed = git(["commit", "-m", commitMessage], { allowFail: true });
    if (committed.status !== 0) fail(`提交失败：${(committed.stderr || committed.stdout).trim()}`);
    console.log((committed.stdout || "").split(/\r?\n/)[0] || "提交完成");
  }

  pushBranch(branch);
  console.log(`\n源码上传完成：https://github.com/${EXPECTED_FULL}（分支 ${branch}）`);
}

/* ---------------- 发布 Release ---------------- */

async function resolveToken() {
  let token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "";
  if (!token && fs.existsSync(TOKEN_FILE)) {
    token = fs.readFileSync(TOKEN_FILE, "utf8").trim();
    if (token) console.log(`已从 ${TOKEN_FILE} 读取 GitHub Token（不会打印、不会上传）`);
  }
  if (!token && isInteractive()) {
    token = await askSecret("请输入 GitHub Token（需要 Contents 写权限，输入时不显示）：");
  }
  return token;
}

async function uploadRelease({ releaseArgs = [], yes = false, dryRun = false } = {}) {
  assertSoftwareRepo();
  assertRemote();

  const args = [...releaseArgs];
  if (dryRun && !args.includes("--dry-run")) args.push("--dry-run");
  const willUpload = !args.includes("--dry-run");

  let token = "";
  if (willUpload) {
    token = await resolveToken();
    if (!token) {
      fail(
        "缺少 GitHub Token，无法上传 Release。\n" +
          "  方式一：设置环境变量 $env:GH_TOKEN=\"…\"\n" +
          `  方式二：把 Token 写入被忽略的文件 ${TOKEN_FILE}\n` +
          "  方式三：在交互式终端里运行，按提示输入（不显示、不保存）",
      );
    }
  }

  if (willUpload && !yes) {
    if (!isInteractive()) fail("非交互环境请添加 --yes 参数确认发布 Release");
    const answer = await ask(`\n确认发布 Release 到 ${EXPECTED_FULL}（不是博客项目仓库）？输入 YES 继续：`);
    if (answer.toUpperCase() !== "YES") {
      console.log("已取消，未执行发布。");
      return;
    }
  }

  console.log(`\n开始执行 Release 脚本（目标仓库 ${EXPECTED_FULL}）：\n`);
  const env = { ...process.env };
  if (token) env.GH_TOKEN = token;
  const res = spawnSync(process.execPath, [path.join(ROOT, "scripts", "release.mjs"), ...args], {
    cwd: ROOT,
    stdio: "inherit",
    env,
  });
  if (res.status !== 0) fail(`Release 发布失败（退出码 ${res.status}）`);
}

/* ---------------- 交互式菜单 ---------------- */

async function interactiveMenu() {
  printBanner();
  console.log(`当前版本：v${readVersion()}（可用 npm run ver 查看/修改）`);
  console.log("");
  console.log("请选择要执行的操作：");
  console.log("  1. 上传源码仓库（git 提交并推送到 GitHub 软件仓库）");
  console.log("  2. 发布 Release（打包并上传安装包到 GitHub Release）");
  console.log("  3. 先上传源码仓库，再发布 Release");
  console.log("  0. 退出");
  const choice = (await ask("请输入序号 [1/2/3/0]：")) || "0";
  if (choice === "0") {
    console.log("已退出。");
    return;
  }
  if (!["1", "2", "3"].includes(choice)) fail("无效的选项");

  let message = "";
  if (choice === "1" || choice === "3") {
    message = await ask("提交说明（留空使用默认「chore: 更新 Firefly Astro Manager 源码」）：");
  }
  if (choice === "1") {
    await uploadRepo({ message });
    return;
  }

  const versionSpec = (await ask("版本号或升级类型（patch / minor / major / 1.2.0，留空为 patch）：")) || "patch";
  const notes = await ask("更新说明（留空使用默认说明）：");
  const skipBuild = (await ask("是否跳过构建、直接使用 release/ 中已有产物？输入 y 跳过：")).toLowerCase() === "y";
  const releaseArgs = [versionSpec];
  if (notes) releaseArgs.push("--notes", notes);
  if (skipBuild) releaseArgs.push("--skip-build");

  if (choice === "3") {
    await uploadRepo({ message });
    console.log("");
  }
  await uploadRelease({ releaseArgs });
}

function printHelp() {
  printBanner();
  console.log("用法：");
  console.log("  npm run upload                              # 交互式菜单");
  console.log("  npm run upload -- repo [--message \"提交说明\"] [--yes] [--dry-run]");
  console.log("  npm run upload -- release [patch|minor|major|1.2.0] [--notes \"更新说明\"] [--notes-file 文件] [--prerelease] [--skip-build] [--dry-run] [--yes]");
  console.log("  npm run upload -- all [patch|minor|major|1.2.0] [--message \"提交说明\"] [--notes \"更新说明\"] [--yes]");
  console.log("");
  console.log("说明：");
  console.log(`  - 上传目标固定为软件仓库 ${EXPECTED_FULL}，不会操作任何博客项目仓库`);
  console.log("  - Release 的 GitHub Token 可用环境变量 GH_TOKEN / GITHUB_TOKEN、.trae/gh-token.txt 或交互输入提供");
  console.log("  - 上传前会校验 package.json、origin 远端与暂存文件，发现异常立即终止");
  console.log("  - 版本号统一用 npm run ver 管理（唯一来源 package.json，自动同步 package-lock.json）");
}

async function main() {
  const raw = process.argv.slice(2);
  const { flags, options, positionals } = parseArgs(raw);
  const command = positionals[0] || "";

  if (flags.has("--help") || flags.has("-h") || command === "help") {
    printHelp();
    return;
  }
  if (!command) {
    if (!isInteractive()) {
      printHelp();
      return;
    }
    await interactiveMenu();
    return;
  }

  const yes = flags.has("--yes");
  const dryRun = flags.has("--dry-run");
  const message = options["--message"] || "";

  if (command === "repo") {
    printBanner();
    await uploadRepo({ message, yes, dryRun });
    return;
  }
  if (command === "release") {
    printBanner();
    const index = raw.indexOf("release");
    await uploadRelease({ releaseArgs: extractReleaseArgs(raw, index), yes, dryRun });
    return;
  }
  if (command === "all") {
    printBanner();
    const index = raw.indexOf("all");
    await uploadRepo({ message, yes, dryRun });
    console.log("");
    await uploadRelease({ releaseArgs: extractReleaseArgs(raw, index), yes, dryRun });
    return;
  }
  fail(`未知命令：${command}（可用命令：repo / release / all / help）`);
}

main().catch((error) => {
  console.error(`\n[失败] ${error?.message || error}`);
  process.exit(1);
});
