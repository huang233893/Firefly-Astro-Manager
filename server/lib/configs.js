import fsp from "node:fs/promises";
import path from "node:path";
import ts from "typescript";
import { HISTORY_DIR, blogPaths, getBlogRoot } from "../settings.js";
import { HttpError, ensureDir, exists, timestamp } from "./fsx.js";

const TS_EXT = /\.(ts|mts|mjs|js)$/;

const FILE_META = {
  "siteConfig.ts": {
    label: "站点基础",
    desc: "站点标题、副标题、URL、主题色、页面开关、文章列表与分页等",
    group: "核心",
  },
  "profileConfig.ts": { label: "个人资料", desc: "头像、昵称、签名与社交链接", group: "核心" },
  "navBarConfig.ts": { label: "导航栏", desc: "顶部菜单项与搜索配置", group: "外观" },
  "footerConfig.ts": { label: "页脚", desc: "页脚版权、备案与自定义 HTML", group: "外观" },
  "announcementConfig.ts": { label: "公告栏", desc: "首页公告卡片内容与开关", group: "外观" },
  "backgroundWallpaper.ts": { label: "背景壁纸", desc: "桌面/移动端壁纸与横幅", group: "外观" },
  "sidebarConfig.ts": { label: "侧边栏", desc: "侧边栏布局与组件开关", group: "外观" },
  "commentConfig.ts": { label: "评论系统", desc: "Twikoo / Waline / Giscus 等评论配置", group: "功能" },
  "analyticsConfig.ts": { label: "访问统计", desc: "Google Analytics、Umami、51la 等", group: "功能" },
  "licenseConfig.ts": { label: "版权许可", desc: "文章底部版权协议", group: "功能" },
  "coverImageConfig.ts": { label: "封面图", desc: "随机图 API 与封面展示策略", group: "功能" },
  "friendsConfig.ts": { label: "友链", desc: "友情链接列表", group: "内容" },
  "dynamicConfig.ts": { label: "说说页面", desc: "动态页面的行为与展示", group: "内容" },
  "galleryConfig.ts": { label: "相册", desc: "相册分组与图片列表", group: "内容" },
  "musicConfig.ts": { label: "音乐播放器", desc: "播放器外观与歌单", group: "功能" },
  "pioConfig.ts": { label: "看板娘", desc: "Live2D / Spine 模型配置", group: "功能" },
  "effectsConfig.ts": { label: "动画特效", desc: "樱花飘落等页面特效", group: "外观" },
  "expressiveCodeConfig.ts": { label: "代码高亮", desc: "代码块主题与插件", group: "外观" },
  "fontConfig.ts": { label: "字体", desc: "正文字体与字体来源", group: "外观" },
  "displaySettingsConfig.ts": { label: "显示设置面板", desc: "访客可调节的显示选项", group: "功能" },
  "sponsorConfig.ts": { label: "打赏", desc: "打赏方式与金额", group: "功能" },
  "mermaidConfig.ts": { label: "Mermaid 图表", desc: "流程图渲染主题", group: "功能" },
  "plantumlConfig.ts": { label: "PlantUML 图表", desc: "UML 图表渲染服务", group: "功能" },
  "booknavConfig.ts": { label: "书签导航", desc: "导航站分组与条目", group: "内容" },
  "devicesConfig.ts": { label: "设备页", desc: "我的设备列表", group: "内容" },
};

const FIELD_LABELS = {
  "siteConfig.ts": {
    title: "站点标题",
    subtitle: "站点副标题",
    site_url: "站点 URL",
    description: "站点描述",
    keywords: "站点关键词",
    themeColor: "主题色",
    pageWidth: "页面宽度",
    card: "卡片样式",
    favicon: "站点图标",
    navbar: "导航栏",
    siteStartDate: "建站日期",
    timezone: "站点时区",
    pages: "页面开关",
    categoryBar: "分类导航条",
    categoryStyle: "分类样式",
    tagStyle: "标签样式",
    foldArticle: "归档折叠",
    postListLayout: "文章列表布局",
    post: "文章页设置",
    cookieConsent: "Cookie 提示",
    bangumi: "番剧数据",
    vndb: "VNDB 数据",
    anime: "追番数据",
    pagination: "分页",
    imageOptimization: "图片优化",
    lang: "站点语言",
  },
  "profileConfig.ts": {
    avatar: "头像",
    name: "昵称",
    bio: "个性签名",
    links: "社交链接",
  },
  "navBarConfig.ts": {
    links: "导航菜单",
    NavBarSearchConfig: "搜索配置",
  },
  "announcementConfig.ts": {
    enable: "启用公告",
    title: "公告标题",
    content: "公告内容",
  },
  "footerConfig.ts": {
    enable: "启用页脚",
    customHtml: "自定义 HTML",
  },
};

const SENSITIVE_KEYS = /(token|secret|password|apikey|api_key|key)$/i;

function unwrap(node) {
  let current = node;
  while (
    current &&
    (ts.isAsExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isParenthesizedExpression(current) ||
      ts.isTypeAssertionExpression(current) ||
      ts.isNonNullExpression(current))
  ) {
    current = current.expression;
  }
  return current;
}

function propName(nameNode) {
  if (!nameNode) return null;
  if (ts.isIdentifier(nameNode) || ts.isStringLiteral(nameNode) || ts.isNumericLiteral(nameNode)) {
    return nameNode.text;
  }
  return null;
}

function isSerializable(node) {
  const target = unwrap(node);
  if (!target) return false;
  if (ts.isStringLiteral(target) || ts.isNoSubstitutionTemplateLiteral(target)) return true;
  if (ts.isNumericLiteral(target)) return true;
  if (target.kind === ts.SyntaxKind.TrueKeyword || target.kind === ts.SyntaxKind.FalseKeyword) return true;
  if (target.kind === ts.SyntaxKind.NullKeyword) return true;
  if (ts.isPrefixUnaryExpression(target)) return ts.isNumericLiteral(unwrap(target.operand));
  if (ts.isArrayLiteralExpression(target)) return target.elements.every((el) => isSerializable(el));
  if (ts.isObjectLiteralExpression(target)) {
    return target.properties.every((prop) => {
      if (ts.isPropertyAssignment(prop)) return isSerializable(prop.initializer);
      if (ts.isShorthandPropertyAssignment(prop)) return false;
      return false;
    });
  }
  return false;
}

function valueOf(node) {
  const target = unwrap(node);
  if (!target) return null;
  if (ts.isStringLiteral(target) || ts.isNoSubstitutionTemplateLiteral(target)) return target.text;
  if (ts.isNumericLiteral(target)) return Number(target.text);
  if (target.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (target.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (target.kind === ts.SyntaxKind.NullKeyword) return null;
  if (ts.isPrefixUnaryExpression(target)) {
    const num = Number(unwrap(target.operand).text);
    return target.operator === ts.SyntaxKind.MinusToken ? -num : num;
  }
  if (ts.isArrayLiteralExpression(target)) {
    return target.elements.map((el) => valueOf(el));
  }
  if (ts.isObjectLiteralExpression(target)) {
    const out = {};
    for (const prop of target.properties) {
      if (ts.isPropertyAssignment(prop)) {
        const name = propName(prop.name);
        if (name !== null) out[name] = valueOf(prop.initializer);
      }
    }
    return out;
  }
  return undefined;
}

function typeOf(node) {
  const target = unwrap(node);
  if (!target) return "unknown";
  if (ts.isStringLiteral(target) || ts.isNoSubstitutionTemplateLiteral(target)) return "string";
  if (ts.isNumericLiteral(target) || ts.isPrefixUnaryExpression(target)) return "number";
  if (target.kind === ts.SyntaxKind.TrueKeyword || target.kind === ts.SyntaxKind.FalseKeyword) return "boolean";
  if (target.kind === ts.SyntaxKind.NullKeyword) return "null";
  if (ts.isArrayLiteralExpression(target)) return "array";
  if (ts.isObjectLiteralExpression(target)) return "object";
  return "expression";
}

function buildTree(node, sourceFile, fieldPath, key, labels) {
  const target = unwrap(node);
  const type = typeOf(target);
  const serializable = isSerializable(target);
  const start = target ? target.getStart(sourceFile) : 0;
  const { line } = sourceFile.getLineAndCharacterOfPosition(start);
  const code = target ? target.getText(sourceFile) : "";
  const nodeInfo = {
    key,
    label: (labels && key && labels[key]) || key,
    path: fieldPath,
    type,
    editable: serializable && type !== "expression",
    line: line + 1,
    sensitive: Boolean(key && SENSITIVE_KEYS.test(key)),
  };

  if (type === "object") {
    nodeInfo.children = target.properties
      .filter((prop) => ts.isPropertyAssignment(prop))
      .map((prop) => {
        const name = propName(prop.name);
        return buildTree(prop.initializer, sourceFile, [...fieldPath, name], name, labels);
      });
    nodeInfo.value = serializable ? valueOf(target) : undefined;
    nodeInfo.code = code.length > 400 ? `${code.slice(0, 400)}…` : code;
    return nodeInfo;
  }

  if (type === "array") {
    nodeInfo.items = target.elements.map((el, index) =>
      buildTree(el, sourceFile, [...fieldPath, index], `[${index}]`, labels),
    );
    nodeInfo.value = serializable ? valueOf(target) : undefined;
    nodeInfo.code = code.length > 400 ? `${code.slice(0, 400)}…` : code;
    return nodeInfo;
  }

  nodeInfo.value = type === "expression" ? undefined : valueOf(target);
  nodeInfo.code = code.length > 200 ? `${code.slice(0, 200)}…` : code;
  return nodeInfo;
}

function createSourceFile(fileName, text) {
  return ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function collectExports(sourceFile) {
  const exports = [];
  for (const statement of sourceFile.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    const isExported = statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (!isExported) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue;
      const init = unwrap(declaration.initializer);
      // 支持顶层对象字面量与顶层数组字面量导出（如 friendsConfig / devicesConfig / booknavConfig / fontsList）
      if (!ts.isObjectLiteralExpression(init) && !ts.isArrayLiteralExpression(init)) continue;
      exports.push({ name: declaration.name.text, node: init });
    }
  }
  return exports;
}

function findExport(sourceFile, exportName) {
  const exports = collectExports(sourceFile);
  if (exportName) {
    const found = exports.find((item) => item.name === exportName);
    if (!found) throw new HttpError(404, `配置文件中没有导出对象：${exportName}`);
    return found;
  }
  if (exports.length === 0) {
    throw new HttpError(422, "该文件没有可编辑的导出（只支持顶层对象字面量或数组字面量）");
  }
  return exports[0];
}

function resolvePath(rootNode, pathArr) {
  let node = unwrap(rootNode);
  for (const key of pathArr) {
    if (ts.isObjectLiteralExpression(node)) {
      const prop = node.properties.find(
        (item) => ts.isPropertyAssignment(item) && propName(item.name) === String(key),
      );
      if (!prop) throw new HttpError(404, `配置项不存在：${pathArr.join(".")}`);
      node = unwrap(prop.initializer);
    } else if (ts.isArrayLiteralExpression(node)) {
      const index = Number(key);
      if (!Number.isInteger(index) || index < 0 || index >= node.elements.length) {
        throw new HttpError(404, `数组下标越界：${pathArr.join(".")}`);
      }
      node = unwrap(node.elements[index]);
    } else {
      throw new HttpError(400, `路径无法继续解析：${pathArr.join(".")}`);
    }
  }
  return node;
}

function literalToCode(value, baseIndent = "") {
  if (value === undefined) return "undefined";
  const json = JSON.stringify(value, null, "\t");
  if (json === undefined) return "undefined";
  // 合法标识符键名去掉 JSON 的引号，贴合博客里手写的 TS 风格
  const unquoted = json.replace(/^([\t ]*)"([A-Za-z_$][\w$]*)":(?=\s|$)/gm, "$1$2:");
  if (!unquoted.includes("\n")) return unquoted;
  return unquoted
    .split("\n")
    .map((line, index) => (index === 0 ? line : baseIndent + line))
    .join("\n");
}

function syntaxDiagnostics(fileName, text) {
  const result = ts.transpileModule(text, {
    fileName,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
    },
  });
  return (result.diagnostics || []).map((diag) => {
    const message = ts.flattenDiagnosticMessageText(diag.messageText, " ");
    let line = null;
    if (diag.file && diag.start !== undefined) {
      line = diag.file.getLineAndCharacterOfPosition(diag.start).line + 1;
    }
    return { message, line, code: diag.code };
  });
}

async function backupFile(abs, category = "config") {
  const dir = path.join(HISTORY_DIR, category);
  await ensureDir(dir);
  const name = `${path.basename(abs).replace(/[^\w.-]/g, "_")}.${timestamp()}.bak`;
  await fsp.writeFile(path.join(dir, name), await fsp.readFile(abs, "utf8"), "utf8");
  const files = (await fsp.readdir(dir)).sort();
  const prefix = path.basename(abs).replace(/[^\w.-]/g, "_");
  const same = files.filter((item) => item.startsWith(prefix));
  for (const stale of same.slice(0, Math.max(0, same.length - 20))) {
    await fsp.rm(path.join(dir, stale), { force: true });
  }
}

export async function listConfigModules() {
  const dir = blogPaths().config;
  if (!(await exists(dir))) throw new HttpError(400, "博客目录中找不到 src/config");
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  const modules = [];
  for (const entry of entries) {
    if (!entry.isFile() || !TS_EXT.test(entry.name) || entry.name === "index.ts") continue;
    const abs = path.join(dir, entry.name);
    const text = await fsp.readFile(abs, "utf8");
    const sourceFile = createSourceFile(abs, text);
    const exports = collectExports(sourceFile);
    const meta = FILE_META[entry.name] || { label: entry.name.replace(TS_EXT, ""), desc: "", group: "其他" };
    for (const item of exports) {
      const tree = buildTree(item.node, sourceFile, [], item.name, FIELD_LABELS[entry.name]);
      modules.push({
        file: entry.name,
        exportName: item.name,
        label: meta.label,
        desc: meta.desc,
        group: meta.group,
        fieldCount: tree.children ? tree.children.length : tree.items ? tree.items.length : 0,
        diagnostics: syntaxDiagnostics(abs, text).length,
      });
    }
  }
  modules.sort((a, b) => `${a.group}${a.label}`.localeCompare(`${b.group}${b.label}`, "zh-CN"));
  return modules;
}

export async function readConfigModule(file, exportName) {
  const configDir = blogPaths().config;
  const abs = path.join(configDir, path.basename(file));
  if (!(await exists(abs))) throw new HttpError(404, `配置文件不存在：${file}`);
  const text = await fsp.readFile(abs, "utf8");
  const sourceFile = createSourceFile(abs, text);
  const found = findExport(sourceFile, exportName);
  const exports = collectExports(sourceFile).map((item) => item.name);
  const meta = FILE_META[path.basename(file)] || { label: path.basename(file), desc: "" };
  return {
    file: path.basename(file),
    exportName: found.name,
    exports,
    label: meta.label,
    desc: meta.desc,
    tree: buildTree(found.node, sourceFile, [], found.name, FIELD_LABELS[path.basename(file)]),
    diagnostics: syntaxDiagnostics(abs, text),
    raw: text,
  };
}

export async function updateConfigValue({ file, exportName, path: fieldPath, value }) {
  if (!Array.isArray(fieldPath)) throw new HttpError(400, "path 必须是数组");
  const configDir = blogPaths().config;
  const abs = path.join(configDir, path.basename(file));
  if (!(await exists(abs))) throw new HttpError(404, `配置文件不存在：${file}`);
  const original = await fsp.readFile(abs, "utf8");
  const sourceFile = createSourceFile(abs, original);
  const found = findExport(sourceFile, exportName);
  const targetNode = resolvePath(found.node, fieldPath);
  const start = targetNode.getStart(sourceFile);
  const end = targetNode.getEnd();
  const lineStart = original.lastIndexOf("\n", start) + 1;
  const baseIndent = (original.slice(lineStart, start).match(/^[\t ]*/) || [""])[0];
  const literal = literalToCode(value, baseIndent);
  const nextText = original.slice(0, start) + literal + original.slice(end);
  const diagnostics = syntaxDiagnostics(abs, nextText);
  if (diagnostics.length > 0) {
    throw new HttpError(422, "修改后语法校验失败，已放弃写入", diagnostics);
  }
  await backupFile(abs);
  await fsp.writeFile(abs, nextText, "utf8");
  return readConfigModule(file, exportName);
}

/* ---------------- 数组元素级编辑（保留数组内注释） ---------------- */

/** 读取目标数组节点及其上下文，供 insert / remove / move 复用 */
async function openArrayTarget({ file, exportName, path: fieldPath }) {
  if (!Array.isArray(fieldPath)) throw new HttpError(400, "path 必须是数组");
  const abs = path.join(blogPaths().config, path.basename(String(file || "")));
  if (!(await exists(abs))) throw new HttpError(404, `配置文件不存在：${file}`);
  const original = await fsp.readFile(abs, "utf8");
  const sourceFile = createSourceFile(abs, original);
  const found = findExport(sourceFile, exportName);
  const arrayNode = resolvePath(found.node, fieldPath);
  if (!ts.isArrayLiteralExpression(arrayNode)) {
    throw new HttpError(400, "目标不是数组字面量，无法进行元素级编辑");
  }
  return { abs, original, sourceFile, arrayNode, file: path.basename(String(file)), exportName: found.name };
}

/** 数组元素所在行的缩进（子元素缩进） */
function childIndentOf(original, sourceFile, arrayNode) {
  const first = arrayNode.elements[0];
  if (first) {
    const start = first.getStart(sourceFile);
    const lineStart = original.lastIndexOf("\n", start) + 1;
    const indent = (original.slice(lineStart, start).match(/^[\t ]*/) || [""])[0];
    if (indent) return indent;
  }
  const arrStart = arrayNode.getStart(sourceFile);
  const lineStart = original.lastIndexOf("\n", arrStart) + 1;
  const ownIndent = (original.slice(lineStart, arrStart).match(/^[\t ]*/) || [""])[0];
  return `${ownIndent}\t`;
}

async function commitArrayText({ abs, original, nextText, file, exportName }) {
  const diagnostics = syntaxDiagnostics(abs, nextText);
  if (diagnostics.length > 0) {
    throw new HttpError(422, "修改后语法校验失败，已放弃写入", diagnostics);
  }
  await backupFile(abs);
  await fsp.writeFile(abs, nextText, "utf8");
  return readConfigModule(file, exportName);
}

export async function insertConfigArrayItem({ file, exportName, path: fieldPath, index, value }) {
  const { abs, original, sourceFile, arrayNode, exportName: name } = await openArrayTarget({
    file,
    exportName,
    path: fieldPath,
  });
  const elements = arrayNode.elements;
  const childIndent = childIndentOf(original, sourceFile, arrayNode);
  const literal = literalToCode(value, childIndent);
  const at = Number(index);
  const insertIndex = Number.isInteger(at) && at >= 0 && at < elements.length ? at : elements.length;
  let nextText;
  if (!elements.length) {
    const arrStart = arrayNode.getStart(sourceFile);
    const lineStart = original.lastIndexOf("\n", arrStart) + 1;
    const ownIndent = (original.slice(lineStart, arrStart).match(/^[\t ]*/) || [""])[0];
    const block = `\n${childIndent}${literal}\n${ownIndent}`;
    nextText = original.slice(0, arrStart + 1) + block + original.slice(arrayNode.getEnd() - 1);
  } else if (insertIndex < elements.length) {
    const pos = elements[insertIndex].getStart(sourceFile);
    nextText = `${original.slice(0, pos)}${literal},\n${childIndent}${original.slice(pos)}`;
  } else {
    const pos = elements[elements.length - 1].getEnd();
    nextText = `${original.slice(0, pos)},\n${childIndent}${literal}${original.slice(pos)}`;
  }
  return commitArrayText({ abs, original, nextText, file, exportName: name });
}

export async function removeConfigArrayItem({ file, exportName, path: fieldPath, index }) {
  const { abs, original, sourceFile, arrayNode, exportName: name } = await openArrayTarget({
    file,
    exportName,
    path: fieldPath,
  });
  const elements = arrayNode.elements;
  const at = Number(index);
  if (!Number.isInteger(at) || at < 0 || at >= elements.length) {
    throw new HttpError(400, `数组下标越界：${index}`);
  }
  let nextText;
  if (elements.length === 1) {
    const arrStart = arrayNode.getStart(sourceFile);
    nextText = `${original.slice(0, arrStart + 1)}${original.slice(arrayNode.getEnd() - 1)}`;
  } else if (at === elements.length - 1) {
    const prevEnd = elements[at - 1].getEnd();
    const end = elements[at].getEnd();
    nextText = original.slice(0, prevEnd) + original.slice(end);
  } else {
    const start = elements[at].getStart(sourceFile);
    const nextStart = elements[at + 1].getStart(sourceFile);
    nextText = original.slice(0, start) + original.slice(nextStart);
  }
  return commitArrayText({ abs, original, nextText, file, exportName: name });
}

export async function moveConfigArrayItem({ file, exportName, path: fieldPath, from, to }) {
  const { abs, original, sourceFile, arrayNode, exportName: name } = await openArrayTarget({
    file,
    exportName,
    path: fieldPath,
  });
  const elements = arrayNode.elements;
  const a = Number(from);
  const b = Number(to);
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= elements.length || b >= elements.length) {
    throw new HttpError(400, "数组下标越界");
  }
  if (a === b) return readConfigModule(file, name);
  const textA = elements[a].getText(sourceFile);
  const textB = elements[b].getText(sourceFile);
  const startA = elements[a].getStart(sourceFile);
  const endA = elements[a].getEnd();
  const startB = elements[b].getStart(sourceFile);
  const endB = elements[b].getEnd();
  const [first, second] =
    startA < startB
      ? [
          { start: startA, end: endA, text: textB },
          { start: startB, end: endB, text: textA },
        ]
      : [
          { start: startB, end: endB, text: textA },
          { start: startA, end: endA, text: textB },
        ];
  const nextText =
    original.slice(0, first.start) +
    first.text +
    original.slice(first.end, second.start) +
    second.text +
    original.slice(second.end);
  return commitArrayText({ abs, original, nextText, file, exportName: name });
}

export async function readConfigRaw(file) {
  const target = resolveRawFile(file);
  if (!(await exists(target))) throw new HttpError(404, `文件不存在：${file}`);
  const text = await fsp.readFile(target, "utf8");
  return {
    file: path.relative(getBlogRoot(), target).replace(/\\/g, "/"),
    raw: text,
    diagnostics: TS_EXT.test(target) ? syntaxDiagnostics(target, text) : [],
  };
}

export async function writeConfigRaw(file, raw) {
  const target = resolveRawFile(file);
  if (!(await exists(target))) throw new HttpError(404, `文件不存在：${file}`);
  if (TS_EXT.test(target)) {
    const diagnostics = syntaxDiagnostics(target, raw);
    if (diagnostics.length > 0) {
      throw new HttpError(422, "语法校验失败，已放弃写入", diagnostics);
    }
  } else if (target.endsWith(".json")) {
    try {
      JSON.parse(raw);
    } catch (error) {
      throw new HttpError(422, `JSON 解析失败：${error.message}`);
    }
  }
  await backupFile(target);
  await fsp.writeFile(target, raw, "utf8");
  return { file, bytes: Buffer.byteLength(raw, "utf8") };
}

export async function listEditableFiles() {
  const root = getBlogRoot();
  const configDir = path.join(root, "src", "config");
  const files = [];
  for (const entry of await fsp.readdir(configDir, { withFileTypes: true })) {
    if (entry.isFile() && TS_EXT.test(entry.name)) {
      files.push(`src/config/${entry.name}`);
    }
  }
  for (const name of ["astro.config.mjs", "package.json", "vercel.json", "wrangler.jsonc", "_frontmatter.json", "pagefind.yml"]) {
    if (await exists(path.join(root, name))) files.push(name);
  }
  return files;
}

function resolveRawFile(file) {
  const root = getBlogRoot();
  const rel = String(file || "").replace(/\\/g, "/").replace(/^\/+/, "");
  if (rel.split("/").includes("..")) throw new HttpError(400, "非法路径");
  const abs = path.resolve(root, rel);
  if (!abs.startsWith(path.resolve(root) + path.sep)) throw new HttpError(400, "路径越界");
  return abs;
}
