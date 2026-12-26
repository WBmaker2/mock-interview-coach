// public/icons/icon-192.png, icon-512.png 를 외부 도구 없이 만든다.
// (icon.svg 와 같은 디자인: 짙은 초록 바탕 + 종이색 말풍선 + 점 3개 + 금색 막대)
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "..", "public", "icons");
mkdirSync(outDir, { recursive: true });

const GREEN = [20, 92, 75];
const PAPER = [246, 243, 236];
const GOLD = [217, 138, 28];

function inRoundRect(x, y, rx0, ry0, w, h, r) {
  const x0 = rx0, y0 = ry0, x1 = rx0 + w, y1 = ry0 + h;
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  const dx = x - cx, dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

function inTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const s1 = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
  const s2 = (cx - bx) * (py - by) - (cy - by) * (px - bx);
  const s3 = (ax - cx) * (py - cy) - (ay - cy) * (px - cx);
  return (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0);
}

function sample(x, y) {
  // 512 기준 좌표로 환산
  const sx = x * 512, sy = y * 512;
  // 바깥 라운드 사각형
  const inBg = inRoundRect(sx, sy, 0, 0, 512, 512, 112);
  if (!inBg) return [0, 0, 0, 0];
  let color = GREEN;
  if (inRoundRect(sx, sy, 96, 108, 320, 228, 44)) color = PAPER;
  if (inTriangle(sx, sy, 176, 336, 144, 412, 236, 336)) color = PAPER;
  const d = (cx, cy) => (sx - cx) ** 2 + (sy - cy) ** 2 <= 24 ** 2;
  if (d(184, 222) || d(256, 222)) color = GREEN;
  if (d(328, 222)) color = GOLD;
  if (inRoundRect(sx, sy, 136, 390, 240, 34, 17)) color = GOLD;
  return [...color, 255];
}

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function makePng(size, samples = 2) {
  const W = size * samples;
  const raw = Buffer.alloc((W * 4 + 1) * W);
  for (let y = 0; y < W; y++) {
    raw[y * (W * 4 + 1)] = 0;
    for (let x = 0; x < W; x++) {
      const [r, g, b, a] = sample((x + 0.5) / W, (y + 0.5) / W);
      const o = y * (W * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
    }
  }
  if (samples === 1) {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(size, 0);
    ihdr.writeUInt32BE(size, 4);
    ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", ihdr),
      chunk("IDAT", deflateSync(raw, { level: 9 })),
      chunk("IEND", Buffer.alloc(0)),
    ]);
  }
  // 슈퍼샘플링: samples×samples 평균
  const out = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    out[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let dy = 0; dy < samples; dy++) {
        for (let dx = 0; dx < samples; dx++) {
          const px = x * samples + dx, py = y * samples + dy;
          const o = py * (W * 4 + 1) + 1 + px * 4;
          const pa = raw[o + 3] / 255;
          r += raw[o] * pa; g += raw[o + 1] * pa; b += raw[o + 2] * pa; a += pa;
        }
      }
      const o = y * (size * 4 + 1) + 1 + x * 4;
      const alpha = a / (samples * samples);
      out[o] = a ? Math.round(r / a) : 0;
      out[o + 1] = a ? Math.round(g / a) : 0;
      out[o + 2] = a ? Math.round(b / a) : 0;
      out[o + 3] = Math.round(alpha * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(out, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

writeFileSync(join(outDir, "icon-192.png"), makePng(192, 3));
writeFileSync(join(outDir, "icon-512.png"), makePng(512, 2));
console.log("icons written to", outDir);
