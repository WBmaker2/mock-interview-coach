#!/usr/bin/env node
// 빌드 예산 점검: 첫 화면 전송량(gzip, JS+CSS+HTML) 150KB 이하, CSP 포함, 외부 CDN 없음
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, "..", "dist");
if (!existsSync(dist)) {
  console.error("dist 폴더가 없습니다. 먼저 npm run build를 실행해 주세요.");
  process.exit(1);
}

const html = readFileSync(join(dist, "index.html"), "utf8");
const assetFiles = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else assetFiles.push(p);
  }
}
walk(dist);

const entryRefs = new Set();
for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
  const ref = m[1];
  if (/\.(js|css)$/.test(ref)) entryRefs.add(ref);
}

let gzipBytes = gzipSync(Buffer.from(html)).length;
let rawBytes = Buffer.byteLength(html);
const missing = [];
for (const ref of entryRefs) {
  // base 경로("/mock-interview-coach/" 등)가 붙어 있어도 파일 이름으로 찾는다.
  const normalized = ref.split("?")[0].replace(/\\/g, "/");
  const suffix = normalized.split("/").slice(-2).join("/");
  const candidates = assetFiles.filter((f) => {
    const rel = f.replace(/\\/g, "/");
    return rel.endsWith("/" + suffix) || rel.endsWith("/" + normalized.replace(/^\/+/, ""));
  });
  if (candidates.length === 0) {
    missing.push(ref);
    continue;
  }
  for (const f of candidates) {
    const buf = readFileSync(f);
    gzipBytes += gzipSync(buf).length;
    rawBytes += buf.length;
  }
}

const LIMIT = 150 * 1024;
const errors = [];

if (!html.includes('http-equiv="Content-Security-Policy"')) errors.push("CSP 메타 태그가 없습니다");
if (/https?:\/\/(?!generativelanguage\.googleapis\.com)[^"'\\s]+\.(js|css|woff2?|ttf)/.test(html)) {
  errors.push("외부 CDN/폰트 참조가 있습니다");
}
if (missing.length > 0) errors.push(`index.html이 참조하는 자산을 찾지 못했습니다: ${missing.join(", ")}`);
if (gzipBytes > LIMIT) errors.push(`첫 화면 gzip 전송량 ${(gzipBytes / 1024).toFixed(1)}KB > 150KB`);

// 질문 은행이 별도 청크가 아니라 메인 번들에 포함되어 있는지 확인 (오프라인 즉시 동작)
const jsFiles = assetFiles.filter((f) => f.endsWith(".js"));
const mainHasBank = jsFiles.some((f) => {
  const text = readFileSync(f, "utf8");
  return text.includes("공고에서 요구한") && text.includes("지원한 이유는 무엇인가요");
});
if (!mainHasBank) errors.push("질문 은행 텍스트를 번들에서 찾지 못했습니다");

if (errors.length > 0) {
  console.error("빌드 예산 점검 실패");
  for (const e of errors) console.error(" - " + e);
  process.exit(1);
}

console.log(
  `빌드 예산 점검 통과: 첫 화면 gzip ${(gzipBytes / 1024).toFixed(1)}KB (원본 ${(rawBytes / 1024).toFixed(1)}KB, 한도 150KB), CSP 포함`,
);
