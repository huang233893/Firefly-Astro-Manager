// 发布新版本到 GitHub Release（生成安装包 / 便携版 / latest.yml / 校验文件并上传）
// 用法：
//   npm run release -- patch                 # 升级补丁版本并发布
//   npm run release -- 1.2.0 --notes "更新说明"  # 指定版本号发布
//   npm run release -- 1.2.0 --notes-file CHANGELOG.md --prerelease
//   npm run release -- patch --dry-run       # 只构建并打印发布计划，不上传、不改版本号
// 环境变量：GH_TOKEN（或 GITHUB_TOKEN），需要仓库 Contents 写权限
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const pkgFile = path.join(ROOT, "package.json");
const builderFile = path.join(ROOT, "electron-builder.yml");
const releaseDir = path.join(ROOT, "release");

const args = process.argv.slice(2);
const flags = new Set(args.filter((item) => item.startsWith("--")));
const positionals = args.filter((item) => !item.startsWith("--"));
const getOption = (name, fallback = "") => {
  const index = args.indexOf(`--${name}`);
  if (index === -1 || index + 1 >= args.length) return fallback;
  return args[index + 1];
};

function bumpVersion(current, spec) {
  if (!spec) throw new Error("请提供版本号（如 1.2.0）或升级类型（patch / minor / major）");
  if (["patch", "minor", "major"].includes(spec)) {
    const parts = current.split(".").map(Number);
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
  if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(spec)) {
    throw new Error(`版本号格式不正确：${spec}（应类似 1.2.0 或 1.2.0-beta.1）`);
  }
  return spec;
}

function readPublishConfig() {
  const text = fs.readFileSync(builderFile, "utf8");
  const owner = (text.match(/^\s*owner:\s*(\S+)/m) || [])[1] || "";
  const repo = (text.match(/^\s*repo:\s*(\S+)/m) || [])[1] || "";
  if (!owner || !repo) throw new Error("electron-builder.yml 缺少 publish.owner / publish.repo 配置");
  return { owner, repo };
}

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function contentLength(file) {
  return fs.statSync(file).size;
}

function run(command, commandArgs) {
  const result = spawnSync(command, commandArgs, {
    cwd: ROOT,
    stdio: "inherit",
    shell: true,
    env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: "false" },
  });
  if (result.status !== 0) throw new Error(`命令执行失败：${command} ${commandArgs.join(" ")}`);
}

async function api(url, { method = "GET", body, headers = {}, raw = false } = {}) {
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  const response = await fetch(url, {
    method,
    headers: {
      "User-Agent": "Firefly-Astro-Manager-Release",
      Accept: "application/vnd.github+json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(raw ? {} : body ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: raw ? body : body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { ok: response.ok, status: response.status, data };
}

async function uploadAsset(uploadUrl, filePath, name) {
  const url = `${uploadUrl.replace("{?name,label}", "")}?name=${encodeURIComponent(name)}`;
  const ext = path.extname(name).toLowerCase();
  const contentType =
    ext === ".yml" || ext === ".txt" ? "text/plain; charset=utf-8" : "application/octet-stream";
  const result = await api(url, {
    method: "POST",
    body: fs.readFileSync(filePath),
    raw: true,
    headers: { "Content-Type": contentType, "Content-Length": String(contentLength(filePath)) },
  });
  if (!result.ok) {
    throw new Error(`上传 ${name} 失败（HTTP ${result.status}）：${JSON.stringify(result.data)}`);
  }
  console.log(`  ↑ 已上传 ${name}（${(contentLength(filePath) / 1024 / 1024).toFixed(1)} MB）`);
  return result.data;
}

async function main() {
  const { owner, repo } = readPublishConfig();
  const pkg = JSON.parse(fs.readFileSync(pkgFile, "utf8"));
  const originalVersion = pkg.version;
  const spec = positionals[0] || getOption("version", "");
  const version = bumpVersion(originalVersion, spec);
  const tag = `v${version}`;
  const dryRun = flags.has("--dry-run");
  const skipBuild = flags.has("--skip-build");
  const prerelease = flags.has("--prerelease");
  const notesFile = getOption("notes-file", "");
  const notes =
    (notesFile ? fs.readFileSync(path.resolve(ROOT, notesFile), "utf8").trim() : "") ||
    getOption("notes", "") ||
    `Firefly Astro Manager ${tag}`;
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;

  console.log(`发布目标：${owner}/${repo}  版本：${originalVersion} → ${version}${prerelease ? "（预发布）" : ""}`);

  if (!dryRun && !token) {
    throw new Error("缺少 GH_TOKEN / GITHUB_TOKEN 环境变量，无法上传到 GitHub Release（可先加 --dry-run 只构建）");
  }

  // 1) 写入新版本号（electron-builder 从 package.json 读取版本）
  pkg.version = version;
  fs.writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");

  try {
    // 2) 构建
    if (!skipBuild) {
      console.log("\n== 开始构建（npm run dist）==");
      run("npm", ["run", "dist"]);
    } else {
      console.log("\n== 跳过构建（--skip-build）==");
    }

    // 3) 校验产物并生成 SHA256SUMS.txt
    const expected = [
      `Firefly-Astro-Manager-${version}-setup.exe`,
      `Firefly-Astro-Manager-${version}-portable.exe`,
      "latest.yml",
    ];
    for (const name of expected) {
      if (!fs.existsSync(path.join(releaseDir, name))) {
        throw new Error(`缺少构建产物：release/${name}`);
      }
    }
    const assetFiles = fs
      .readdirSync(releaseDir)
      .filter((name) => {
        if (name.endsWith(".blockmap")) return name.startsWith(`Firefly-Astro-Manager-${version}-`);
        if (name === "SHA256SUMS.txt") return false;
        return expected.includes(name);
      })
      .map((name) => path.join(releaseDir, name));
    const checksumLines = assetFiles
      .filter((file) => /\.(exe|yml)$/i.test(file))
      .map((file) => `${sha256(file)}  ${path.basename(file)}`);
    const sumsFile = path.join(releaseDir, "SHA256SUMS.txt");
    fs.writeFileSync(sumsFile, `${checksumLines.join("\n")}\n`, "utf8");
    assetFiles.push(sumsFile);

    console.log("\n== 发布产物 ==");
    for (const file of assetFiles) {
      console.log(`  - ${path.basename(file)}  (${(contentLength(file) / 1024 / 1024).toFixed(2)} MB)`);
    }
    console.log(`\n更新说明：\n${notes}\n`);

    if (dryRun) {
      console.log("== --dry-run：不上传，恢复 package.json 版本号 ==");
      pkg.version = originalVersion;
      fs.writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");
      return;
    }

    // 4) 创建或复用 Release
    const apiBase = `https://api.github.com/repos/${owner}/${repo}`;
    let release = null;
    const created = await api(`${apiBase}/releases`, {
      method: "POST",
      body: {
        tag_name: tag,
        name: tag,
        body: notes,
        draft: false,
        prerelease,
      },
    });
    if (created.ok) {
      release = created.data;
    } else if (created.status === 422) {
      const existing = await api(`${apiBase}/releases/tags/${encodeURIComponent(tag)}`);
      if (!existing.ok) {
        throw new Error(`创建 Release 失败：${JSON.stringify(created.data)}`);
      }
      release = existing.data;
      console.log(`Release ${tag} 已存在，改为覆盖上传资源`);
      const updated = await api(`${apiBase}/releases/${release.id}`, {
        method: "PATCH",
        body: { name: tag, body: notes, prerelease },
      });
      if (updated.ok) release = updated.data;
    } else {
      throw new Error(`创建 Release 失败（HTTP ${created.status}）：${JSON.stringify(created.data)}`);
    }

    // 5) 覆盖同名资源并上传
    const existingAssets = release.assets || [];
    for (const file of assetFiles) {
      const name = path.basename(file);
      const old = existingAssets.find((item) => item.name === name);
      if (old) {
        await api(`${apiBase}/releases/assets/${old.id}`, { method: "DELETE" });
      }
      await uploadAsset(release.upload_url, file, name);
    }

    console.log(`\n发布完成：${release.html_url}`);
    console.log(`更新源：${owner}/${repo}，标签 ${tag}`);
  } catch (error) {
    // 构建/上传失败时恢复 package.json 版本号，避免版本号与产物不一致
    pkg.version = originalVersion;
    fs.writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");
    throw error;
  }
}

main().catch((error) => {
  console.error(`\n发布失败：${error.message || error}`);
  process.exit(1);
});
