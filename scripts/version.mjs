// 版本号统一管理：唯一来源是 package.json 的 version 字段
// 写入版本时同步更新 package-lock.json（顶层 version 与 packages[""].version）
// 其它位置全部自动读取 package.json，无需手改：
//   - Electron 主进程 app.getVersion()（关于菜单、软件更新当前版本）
//   - 网页版 GET /api/app/version
//   - 打包产物名 Firefly-Astro-Manager-<版本>-setup/portable.exe、latest.yml
//   - 发布脚本 scripts/release.mjs
//
// 用法：
//   npm run ver                 # 查看当前版本
//   npm run ver -- patch       # 1.0.0 → 1.0.1
//   npm run ver -- minor       # 1.0.0 → 1.1.0
//   npm run ver -- major       # 1.0.0 → 2.0.0
//   npm run ver -- set 1.1.0   # 指定版本号
//   npm run ver -- check       # 校验 package.json 与 package-lock.json 是否一致
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, "..");
export const PKG_FILE = path.join(ROOT, "package.json");
export const LOCK_FILE = path.join(ROOT, "package-lock.json");

const SEMVER = /^\d+\.\d+\.\d+(-[\w.]+)?$/;

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, data) {
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

/** 读取当前版本（来自 package.json） */
export function readVersion() {
  return String(readJson(PKG_FILE).version || "").trim();
}

/** 读取 package-lock.json 中记录的版本 */
export function readLockVersion() {
  if (!fs.existsSync(LOCK_FILE)) return "";
  const lock = readJson(LOCK_FILE);
  return String(lock.version || lock.packages?.[""]?.version || "").trim();
}

/** 根据升级类型（patch / minor / major）或指定版本号计算新版本 */
export function bumpVersion(current, spec) {
  if (!spec) throw new Error("请提供版本号（如 1.1.0）或升级类型（patch / minor / major）");
  if (["patch", "minor", "major"].includes(spec)) {
    const parts = String(current)
      .split(".")
      .map((item) => Number.parseInt(item, 10) || 0);
    while (parts.length < 3) parts.push(0);
    if (spec === "patch") parts[2] += 1;
    if (spec === "minor") {
      parts[1] += 1;
      parts[2] = 0;
    }
    if (spec === "major") {
      parts[0] += 1;
      parts[1] = 0;
      parts[2] = 0;
    }
    return parts.join(".");
  }
  if (!SEMVER.test(spec)) {
    throw new Error(`版本号格式不正确：${spec}（应类似 1.1.0 或 1.1.0-beta.1）`);
  }
  return spec;
}

/** 写入版本号：同步 package.json 与 package-lock.json，返回实际修改的文件列表 */
export function writeVersion(next) {
  if (!SEMVER.test(next)) throw new Error(`版本号格式不正确：${next}`);
  const updated = [];
  const pkg = readJson(PKG_FILE);
  if (pkg.version !== next) {
    pkg.version = next;
    writeJson(PKG_FILE, pkg);
    updated.push("package.json");
  }
  if (fs.existsSync(LOCK_FILE)) {
    const lock = readJson(LOCK_FILE);
    let changed = false;
    if (lock.version !== next) {
      lock.version = next;
      changed = true;
    }
    if (lock.packages && lock.packages[""] && lock.packages[""].version !== next) {
      lock.packages[""].version = next;
      changed = true;
    }
    if (changed) {
      writeJson(LOCK_FILE, lock);
      updated.push("package-lock.json");
    }
  }
  return updated;
}

function checkSync() {
  const version = readVersion();
  const lockVersion = readLockVersion();
  if (lockVersion && lockVersion !== version) {
    throw new Error(
      `版本不一致：package.json=${version}，package-lock.json=${lockVersion}（执行 npm run ver -- set ${version} 可同步）`,
    );
  }
  return { version, lockVersion };
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0] || "show";
  if (command === "show") {
    const { version, lockVersion } = checkSync();
    console.log(`当前版本：v${version}`);
    console.log(`版本来源：package.json${lockVersion ? "（package-lock.json 已同步）" : ""}`);
    return;
  }
  if (command === "check") {
    const { version } = checkSync();
    console.log(`版本一致：v${version}（package.json 与 package-lock.json）`);
    return;
  }
  if (command === "set") {
    const spec = args[1] || "";
    if (!spec) throw new Error("用法：npm run ver -- set 1.1.0");
    const current = readVersion();
    const next = bumpVersion(current, spec);
    if (next === current) {
      console.log(`版本号未变化：v${current}`);
      return;
    }
    const updated = writeVersion(next);
    console.log(`版本已更新：v${current} → v${next}（已同步：${updated.join("、") || "无变化"}）`);
    return;
  }
  if (["patch", "minor", "major"].includes(command)) {
    const current = readVersion();
    const next = bumpVersion(current, command);
    const updated = writeVersion(next);
    console.log(`版本已更新：v${current} → v${next}（已同步：${updated.join("、") || "无变化"}）`);
    return;
  }
  throw new Error(`未知命令：${command}（可用：show / patch / minor / major / set <版本> / check）`);
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((error) => {
    console.error(`\n[版本管理] ${error?.message || error}`);
    process.exit(1);
  });
}
