import matter from "gray-matter";

/**
 * 文章 frontmatter 字段顺序：与 Firefly 主题既有文章保持一致，
 * 未知字段会被追加到末尾，避免破坏博客里自定义的元数据。
 */
export const CORE_FIELD_ORDER = [
  "title",
  "published",
  "updated",
  "description",
  "image",
  "tags",
  "category",
  "slug",
  "draft",
  "lang",
  "pinned",
  "author",
  "sourceLink",
  "licenseName",
  "licenseUrl",
  "comment",
  "password",
  "passwordHint",
];

const ALWAYS_WRITE = ["title", "published", "description", "image", "tags", "category", "slug"];

const NUMERIC_LIKE = /^[+-]?(\d+(\.\d+)?|\.\d+)$/;
// gray-matter 内置 js-yaml 3（YAML 1.1）会把未加引号的 12:30 解析为六十进制数字 750
const SEXAGESIMAL_LIKE = /^[+-]?\d[\d_]*(?::[0-5]?\d[\d_]*)+(?:\.\d[\d_]*)?$/;

function needsQuote(value) {
  if (value === "") return true;
  if (value !== value.trim()) return true;
  if (/[\n\r\t]/.test(value)) return true;
  if (/^(true|false|null|yes|no|on|off|~)$/i.test(value)) return true;
  if (/^[-?:,[\]{}#&*!|>'"%@`]/.test(value)) return true;
  if (/: |:$| #/.test(value)) return true;
  if (NUMERIC_LIKE.test(value)) return true;
  if (SEXAGESIMAL_LIKE.test(value)) return true;
  return false;
}

export function quoteScalar(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function serializeScalar(value, timezoneOffset) {
  if (value === null || value === undefined) return "''";
  if (value instanceof Date) return formatDateTime(value, timezoneOffset);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "''";
  const str = String(value);
  if (DATE_LIKE.test(str)) return str;
  // 含换行的字符串单引号会被 YAML 折叠成空格，改用双引号 + JSON 转义
  if (/[\n\r]/.test(str)) return JSON.stringify(str);
  return needsQuote(str) ? quoteScalar(str) : str;
}

const DATE_LIKE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/;

export function serializeValue(value, timezoneOffset = "+08:00") {
  if (Array.isArray(value)) {
    return `[${value.map((item) => serializeValue(item, timezoneOffset)).join(", ")}]`;
  }
  return serializeScalar(value, timezoneOffset);
}

const pad = (n, len = 2) => String(n).padStart(len, "0");

/** 按指定时区偏移格式化日期，输出 2024-10-17T15:01:46+08:00 这种 Firefly 惯例格式 */
export function formatDateTime(date, offset = "+08:00") {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return "";
  const sign = offset.trim().startsWith("-") ? -1 : 1;
  const [oh, om] = offset.replace(/^[+-]/, "").split(":").map(Number);
  const shifted = new Date(d.getTime() + sign * (oh * 60 + om) * 60000);
  return (
    `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}` +
    `T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}${offset}`
  );
}

/** 把 datetime-local 输入（2026-12-30T10:20）转成带时区的 ISO 字符串 */
export function fromDateTimeInput(input, offset = "+08:00") {
  if (!input) return "";
  if (input instanceof Date) return formatDateTime(input, offset);
  const value = String(input).trim();
  if (DATE_LIKE.test(value) && /(Z|[+-]\d{2}:?\d{2})$/.test(value)) return value;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value}T00:00:00${offset}`;
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}$/.test(value)) {
    return `${value.replace(" ", "T")}:00${offset}`;
  }
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/.test(value)) {
    return `${value.replace(" ", "T").slice(0, 19)}${offset}`;
  }
  return value;
}

/** 把日期输入转成不带时区的本地时间 `YYYY-MM-DD HH:mm:ss`（dynamic 的 published 使用该写法） */
export function toPlainDateTime(input, offset = "+08:00") {
  if (!input) return "";
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return "";
    return formatDateTime(input, offset).slice(0, 19).replace("T", " ");
  }
  const value = String(input).trim();
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value} 00:00:00`;
  const naive = value.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/);
  if (naive) {
    const [, day, hh, mm, ss] = naive;
    return `${day} ${hh}:${mm}:${ss ?? "00"}`;
  }
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/.test(value)) {
    const date = new Date(value.replace(" ", "T"));
    if (!Number.isNaN(date.getTime())) return formatDateTime(date, offset).slice(0, 19).replace("T", " ");
  }
  return value;
}

/** 把任意日期值转成 <input type="datetime-local"> 可用的值 */
export function toDateTimeInput(value) {
  if (!value) return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  );
}

export function parsePostText(raw) {
  const parsed = matter(raw);
  return { data: parsed.data || {}, content: parsed.content.replace(/^\n+/, "") };
}

/**
 * 生成符合本博客格式的 Markdown 文件内容。
 * @param {Record<string, any>} data frontmatter 数据
 * @param {string} content 正文
 * @param {object} options { timezoneOffset, existingKeys }
 */
export function stringifyPost(data, content, options = {}) {
  const { timezoneOffset = "+08:00", existingKeys = [] } = options;
  const present = new Set(Object.keys(data));
  const ordered = [];
  const seen = new Set();

  for (const key of CORE_FIELD_ORDER) {
    if (present.has(key) || ALWAYS_WRITE.includes(key)) {
      if (data[key] !== undefined) ordered.push(key);
      seen.add(key);
    }
  }
  for (const key of existingKeys) {
    if (!seen.has(key) && data[key] !== undefined) {
      ordered.push(key);
      seen.add(key);
    }
  }
  for (const key of present) {
    if (!seen.has(key) && data[key] !== undefined) ordered.push(key);
  }

  const lines = ordered.map(
    (key) => `${key}: ${serializeValue(data[key], timezoneOffset)}`,
  );
  const body = String(content ?? "").replace(/^\n+/, "").replace(/\s+$/, "");
  return `---\n${lines.join("\n")}\n---\n\n${body}\n`;
}
