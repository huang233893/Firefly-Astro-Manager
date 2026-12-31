// 生成应用图标：build/icon.ico（多尺寸）、build/icon.png 与 public/icon.png（256x256）
// 设计：Firefly Astro Manager —— 深蓝夜空 + 字母 F + 萤火虫光点与飞行光迹 + 星星 + 右下角像素字 233（作者 Supermini233）
// 纯 Node 实现，不依赖任何图形库
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

/* ---------------- 几何与绘制 ---------------- */

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.min(1, Math.max(0, v));

const inRoundRect = (x, y, r) => {
  if (x < 0 || y < 0 || x > 1 || y > 1) return false;
  const cx = x < r ? r : x > 1 - r ? 1 - r : x;
  const cy = y < r ? r : y > 1 - r ? 1 - r : y;
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};

/** 圆角矩形（用于字母笔画） */
function inRoundBox(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

/** 四角星（Astro 星空） */
function starAlpha(x, y, cx, cy, s) {
  const d = Math.abs(x - cx) + Math.abs(y - cy);
  if (d > s) return 0;
  return clamp01(((s - d) / s) * 1.8);
}

// 5x7 像素数字，用于右下角 "233"（作者 Supermini233 的标识）
const DIGITS = {
  2: ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
  3: ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
};

function inPixelText233(x, y) {
  const size = 0.015;
  const gap = 0.01;
  const x0 = 0.675;
  const y0 = 0.8;
  const chars = ["2", "3", "3"];
  for (let i = 0; i < chars.length; i += 1) {
    const gx = x0 + i * (5 * size + gap);
    if (x < gx || x > gx + 5 * size || y < y0 || y > y0 + 7 * size) continue;
    const col = Math.floor((x - gx) / size);
    const row = Math.floor((y - y0) / size);
    if (DIGITS[chars[i]][row]?.[col] === "1") return true;
  }
  return false;
}

/** 计算某点在 0..1 归一化坐标下的 RGBA（0..255） */
function shade(x, y) {
  if (!inRoundRect(x, y, 0.21)) return [0, 0, 0, 0];

  // 背景：深夜蓝 → 靛紫渐变
  let r = lerp(26, 9, y);
  let g = lerp(36, 13, y);
  let b = lerp(88, 42, y);

  // 左上柔光
  const glowTL = Math.max(0, 1 - Math.hypot(x - 0.24, y - 0.14) * 1.8);
  r += glowTL * 24;
  g += glowTL * 18;
  b += glowTL * 46;

  // 右下紫调
  const glowBR = Math.max(0, 1 - Math.hypot(x - 0.88, y - 0.92) * 2.0);
  r += glowBR * 34;
  g += glowBR * 8;
  b += glowBR * 44;

  // 细描边
  const border = !inRoundRect((x - 0.5) / 0.985 + 0.5, (y - 0.5) / 0.985 + 0.5, 0.21);
  if (border) {
    r = lerp(r, 104, 0.5);
    g = lerp(g, 138, 0.5);
    b = lerp(b, 222, 0.5);
  }

  // 星星（Astro）
  for (const [cx, cy, s] of [
    [0.18, 0.155, 0.038],
    [0.86, 0.16, 0.028],
    [0.5, 0.125, 0.02],
  ]) {
    const a = starAlpha(x, y, cx, cy, s);
    if (a > 0) {
      r = lerp(r, 214, a);
      g = lerp(g, 232, a);
      b = lerp(b, 255, a);
    }
  }

  // 字母 F（Firefly）
  const inF =
    inRoundBox(x, y, 0.262, 0.2, 0.385, 0.83, 0.045) ||
    inRoundBox(x, y, 0.262, 0.2, 0.66, 0.31, 0.045) ||
    inRoundBox(x, y, 0.262, 0.435, 0.578, 0.545, 0.045);
  if (inF) {
    const t = clamp01((y - 0.2) / 0.63);
    r = lerp(236, 118, t);
    g = lerp(248, 178, t);
    b = 255;
  }

  // 萤火虫光点（落在 F 顶横杠右端）
  const fx = 0.715;
  const fy = 0.255;
  const d = Math.hypot(x - fx, y - fy);
  if (d < 0.34) {
    const halo = Math.pow(1 - d / 0.34, 2.4) * 0.9;
    r = lerp(r, 255, halo * 0.55);
    g = lerp(g, 208, halo * 0.75);
    b = lerp(b, 92, halo * 0.55);
  }
  if (d < 0.095) {
    const core = d < 0.062 ? 1 : clamp01(1 - (d - 0.062) / 0.033);
    r = lerp(r, 255, core);
    g = lerp(g, 250, core);
    b = lerp(b, 210, core);
  }

  // 飞行光迹（三点渐小，呼应 233）
  for (const [cx, cy, rad] of [
    [0.8, 0.44, 0.022],
    [0.868, 0.545, 0.015],
    [0.815, 0.645, 0.01],
  ]) {
    const dd = Math.hypot(x - cx, y - cy);
    if (dd < rad * 2.6) {
      const a = Math.pow(1 - dd / (rad * 2.6), 2) * 0.75;
      r = lerp(r, 255, a * 0.6);
      g = lerp(g, 224, a * 0.8);
      b = lerp(b, 130, a * 0.6);
    }
    if (dd < rad) {
      r = 255;
      g = 238;
      b = 168;
    }
  }

  // 右下角像素字 "233"
  if (inPixelText233(x, y)) {
    r = lerp(r, 168, 0.9);
    g = lerp(g, 186, 0.9);
    b = lerp(b, 232, 0.9);
  }

  return [r, g, b, 255];
}

function render(size) {
  const SS = 4; // 4x 超采样抗锯齿
  const big = size * SS;
  const buf = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy += 1) {
        for (let sx = 0; sx < SS; sx += 1) {
          const x = (px * SS + sx + 0.5) / big;
          const y = (py * SS + sy + 0.5) / big;
          const [cr, cg, cb, ca] = shade(x, y);
          r += cr * (ca / 255);
          g += cg * (ca / 255);
          b += cb * (ca / 255);
          a += ca;
        }
      }
      const n = SS * SS;
      const alpha = a / n;
      const scale = alpha > 0 ? 255 / alpha / n : 0;
      const idx = (py * size + px) * 4;
      buf[idx] = Math.round(r * scale);
      buf[idx + 1] = Math.round(g * scale);
      buf[idx + 2] = Math.round(b * scale);
      buf[idx + 3] = Math.round(alpha);
    }
  }
  return buf;
}

/* ---------------- PNG 编码 ---------------- */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(size, rgba) {
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    signature,
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/* ---------------- ICO 编码（内嵌 PNG） ---------------- */

function encodeIco(images) {
  const count = images.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);
  const entries = [];
  let offset = 6 + count * 16;
  for (const { size, png } of images) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += png.length;
  }
  return Buffer.concat([header, ...entries, ...images.map((item) => item.png)]);
}

/* ---------------- 输出 ---------------- */

const buildDir = path.join(ROOT, "build");
const publicDir = path.join(ROOT, "public");
fs.mkdirSync(buildDir, { recursive: true });
fs.mkdirSync(publicDir, { recursive: true });

const sizes = [16, 24, 32, 48, 64, 128, 256];
const pngs = new Map();
for (const size of sizes) {
  pngs.set(size, encodePng(size, render(size)));
  console.log(`  rendered ${size}x${size}`);
}

fs.writeFileSync(path.join(buildDir, "icon.ico"), encodeIco(sizes.map((size) => ({ size, png: pngs.get(size) }))));
fs.writeFileSync(path.join(buildDir, "icon.png"), pngs.get(256));
fs.writeFileSync(path.join(publicDir, "icon.png"), pngs.get(256));

// PWA / iOS 主屏幕图标
for (const size of [180, 192, 512]) {
  fs.writeFileSync(path.join(publicDir, `icon-${size}.png`), encodePng(size, render(size)));
  console.log(`  rendered public/icon-${size}.png`);
}
// 系统托盘图标（32x32）
fs.writeFileSync(path.join(publicDir, "tray.png"), encodePng(32, render(32)));
console.log("  rendered public/tray.png");
console.log("图标已生成：build/icon.ico, build/icon.png, public/icon.png, public/icon-180/192/512.png, public/tray.png");
