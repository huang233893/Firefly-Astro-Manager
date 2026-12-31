import fsp from "node:fs/promises";
import path from "node:path";
import ts from "typescript";
import { HISTORY_DIR, blogPaths, getBlogRoot } from "../settings.js";
import { HttpError, ensureDir, exists, timestamp } from "./fsx.js";
import { t } from "./i18n.js";

const TS_EXT = /\.(ts|mts|mjs|js)$/;

/** 各配置文件所属分组（文案键 server.configs.groups.<group>，懒加载翻译） */
const FILE_META = {
  "siteConfig.ts": "core",
  "profileConfig.ts": "core",
  "navBarConfig.ts": "appearance",
  "footerConfig.ts": "appearance",
  "announcementConfig.ts": "appearance",
  "backgroundWallpaper.ts": "appearance",
  "sidebarConfig.ts": "appearance",
  "commentConfig.ts": "feature",
  "analyticsConfig.ts": "feature",
  "licenseConfig.ts": "feature",
  "coverImageConfig.ts": "feature",
  "friendsConfig.ts": "content",
  "dynamicConfig.ts": "content",
  "galleryConfig.ts": "content",
  "musicConfig.ts": "feature",
  "pioConfig.ts": "feature",
  "effectsConfig.ts": "appearance",
  "expressiveCodeConfig.ts": "appearance",
  "fontConfig.ts": "appearance",
  "displaySettingsConfig.ts": "feature",
  "sponsorConfig.ts": "feature",
  "mermaidConfig.ts": "feature",
  "plantumlConfig.ts": "feature",
  "booknavConfig.ts": "content",
  "devicesConfig.ts": "content",
};

/** 各配置文件中需要显示中文标签的字段名（文案键 server.configs.fields.<fileName>.<field>） */
const FIELD_LABELS = {
  "siteConfig.ts": [
    "title",
    "subtitle",
    "site_url",
    "description",
    "keywords",
    "themeColor",
    "pageWidth",
    "card",
    "favicon",
    "navbar",
    "siteStartDate",
    "timezone",
    "pages",
    "categoryBar",
    "categoryStyle",
    "tagStyle",
    "foldArticle",
    "postListLayout",
    "post",
    "cookieConsent",
    "bangumi",
    "vndb",
    "anime",
    "pagination",
    "imageOptimization",
    "lang",
  ],
  "profileConfig.ts": ["avatar", "name", "bio", "links"],
  "navBarConfig.ts": ["links", "NavBarSearchConfig"],
  "announcementConfig.ts": ["enable", "title", "content"],
  "footerConfig.ts": ["enable", "customHtml"],
};

function configFileBase(fileName) {
  return fileName.replace(TS_EXT, "");
}

/** 在请求上下文内懒加载文件元信息（label / desc / group） */
function fileMeta(fileName) {
  const group = FILE_META[fileName];
  if (!group) return null;
  const base = configFileBase(fileName);
  return {
    label: t(`server.configs.files.${base}.label`),
    desc: t(`server.configs.files.${base}.desc`),
    group: t(`server.configs.groups.${group}`),
  };
}

/** 在请求上下文内懒加载字段标签 */
function fieldLabels(fileName) {
  const fields = FIELD_LABELS[fileName];
  if (!fields) return null;
  const base = configFileBase(fileName);
  const labels = {};
  for (const field of fields) labels[field] = t(`server.configs.fields.${base}.${field}`);
  return labels;
}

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
    if (!found) throw new HttpError(404, t("server.configs.errors.exportNotFound", { name: exportName }));
    return found;
  }
  if (exports.length === 0) {
    throw new HttpError(422, t("server.configs.errors.noEditableExport"));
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
      if (!prop) throw new HttpError(404, t("server.configs.errors.fieldNotFound", { path: pathArr.join(".") }));
      node = unwrap(prop.initializer);
    } else if (ts.isArrayLiteralExpression(node)) {
      const index = Number(key);
      if (!Number.isInteger(index) || index < 0 || index >= node.elements.length) {
        throw new HttpError(404, t("server.configs.errors.arrayIndexOutOfRange", { index: pathArr.join(".") }));
      }
      node = unwrap(node.elements[index]);
    } else {
      throw new HttpError(400, t("server.configs.errors.pathUnresolvable", { path: pathArr.join(".") }));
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
  if (!(await exists(dir))) throw new HttpError(400, t("server.configs.errors.configDirMissing"));
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  const modules = [];
  for (const entry of entries) {
    if (!entry.isFile() || !TS_EXT.test(entry.name) || entry.name === "index.ts") continue;
    const abs = path.join(dir, entry.name);
    const text = await fsp.readFile(abs, "utf8");
    const sourceFile = createSourceFile(abs, text);
    const exports = collectExports(sourceFile);
    const meta = fileMeta(entry.name) || {
      label: entry.name.replace(TS_EXT, ""),
      desc: "",
      group: t("server.configs.groups.other"),
    };
    for (const item of exports) {
      const tree = buildTree(item.node, sourceFile, [], item.name, fieldLabels(entry.name));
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
  if (!(await exists(abs))) throw new HttpError(404, t("server.configs.errors.configFileNotFound", { file }));
  const text = await fsp.readFile(abs, "utf8");
  const sourceFile = createSourceFile(abs, text);
  const found = findExport(sourceFile, exportName);
  const exports = collectExports(sourceFile).map((item) => item.name);
  const meta = fileMeta(path.basename(file)) || { label: path.basename(file), desc: "" };
  return {
    file: path.basename(file),
    exportName: found.name,
    exports,
    label: meta.label,
    desc: meta.desc,
    tree: buildTree(found.node, sourceFile, [], found.name, fieldLabels(path.basename(file))),
    diagnostics: syntaxDiagnostics(abs, text),
    raw: text,
  };
}

export async function updateConfigValue({ file, exportName, path: fieldPath, value }) {
  if (!Array.isArray(fieldPath)) throw new HttpError(400, t("server.configs.errors.pathMustBeArray"));
  const configDir = blogPaths().config;
  const abs = path.join(configDir, path.basename(file));
  if (!(await exists(abs))) throw new HttpError(404, t("server.configs.errors.configFileNotFound", { file }));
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
    throw new HttpError(422, t("server.configs.errors.syntaxCheckFailedAfterEdit"), diagnostics);
  }
  await backupFile(abs);
  await fsp.writeFile(abs, nextText, "utf8");
  return readConfigModule(file, exportName);
}

/* ---------------- 数组元素级编辑（保留数组内注释） ---------------- */

/** 读取目标数组节点及其上下文，供 insert / remove / move 复用 */
async function openArrayTarget({ file, exportName, path: fieldPath }) {
  if (!Array.isArray(fieldPath)) throw new HttpError(400, t("server.configs.errors.pathMustBeArray"));
  const abs = path.join(blogPaths().config, path.basename(String(file || "")));
  if (!(await exists(abs))) throw new HttpError(404, t("server.configs.errors.configFileNotFound", { file }));
  const original = await fsp.readFile(abs, "utf8");
  const sourceFile = createSourceFile(abs, original);
  const found = findExport(sourceFile, exportName);
  const arrayNode = resolvePath(found.node, fieldPath);
  if (!ts.isArrayLiteralExpression(arrayNode)) {
    throw new HttpError(400, t("server.configs.errors.targetNotArrayLiteral"));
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
    throw new HttpError(422, t("server.configs.errors.syntaxCheckFailedAfterEdit"), diagnostics);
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
    throw new HttpError(400, t("server.configs.errors.arrayIndexOutOfRange", { index }));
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
    throw new HttpError(400, t("server.configs.errors.arrayIndexOnly"));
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
  if (!(await exists(target))) throw new HttpError(404, t("server.configs.errors.fileNotFound", { file }));
  const text = await fsp.readFile(target, "utf8");
  return {
    file: path.relative(getBlogRoot(), target).replace(/\\/g, "/"),
    raw: text,
    diagnostics: TS_EXT.test(target) ? syntaxDiagnostics(target, text) : [],
  };
}

export async function writeConfigRaw(file, raw) {
  const target = resolveRawFile(file);
  if (!(await exists(target))) throw new HttpError(404, t("server.configs.errors.fileNotFound", { file }));
  if (TS_EXT.test(target)) {
    const diagnostics = syntaxDiagnostics(target, raw);
    if (diagnostics.length > 0) {
      throw new HttpError(422, t("server.configs.errors.syntaxCheckFailed"), diagnostics);
    }
  } else if (target.endsWith(".json")) {
    try {
      JSON.parse(raw);
    } catch (error) {
      throw new HttpError(422, t("server.configs.errors.jsonParseFailed", { message: error.message }));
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
  if (rel.split("/").includes("..")) throw new HttpError(400, t("server.configs.errors.illegalPath"));
  const abs = path.resolve(root, rel);
  if (!abs.startsWith(path.resolve(root) + path.sep)) throw new HttpError(400, t("server.configs.errors.pathOutOfBounds"));
  return abs;
}
