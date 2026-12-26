/** 텍스트 정리·개인정보 감지 공통 유틸 */

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
export const PHONE_PATTERN =
  /(?:\+?82[-\s.]?)?(?:0[1-9]\d{0,2})[-\s.]?\d{3,4}[-\s.]?\d{4}/;

export function stripControl(text: string): string {
  return text.replace(CONTROL_CHARS, "");
}

/** 직업 입력 정리: 제어문자·꺾쇠 제거, 공백 정리, 30자 제한 */
export function sanitizeJob(job: string): string {
  return stripControl(String(job ?? ""))
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 30);
}

export function collapseSpaces(text: string): string {
  return stripControl(String(text ?? ""))
    .replace(/\s+/g, " ")
    .trim();
}

/** 이메일·전화번호 형태가 들어 있는지 검사 (공고 붙여넣기 개인정보 경고용) */
export function hasContactInfo(text: string): boolean {
  if (!text) return false;
  return EMAIL_PATTERN.test(text) || PHONE_PATTERN.test(text);
}

/** 이메일·전화번호 패턴을 공백으로 마스킹 */
export function maskContactInfo(text: string): string {
  return text
    .replace(new RegExp(EMAIL_PATTERN.source, "g"), " ")
    .replace(new RegExp(PHONE_PATTERN.source, "g"), " ");
}

/** 중복 문장 비교용 정규화: 소문자, 공백·문장부호 제거 */
export function normalizeForDedupe(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s.,!?~·'"“”‘’()\[\]{}<>《》\-_:;\/\\]/g, "");
}

/** 최대 길이로 자르기(초과 시 말줄임표 포함) */
export function truncateText(text: string, max: number): string {
  if (text.length <= max) return text;
  if (max <= 1) return text.slice(0, max);
  return text.slice(0, max - 1).trimEnd() + "…";
}

/** 발췌: max 길이를 넘으면 자르고 잘렸는지 표시 */
export function excerptText(text: string, max: number): { text: string; truncated: boolean } {
  const clean = text.trim();
  if (clean.length <= max) return { text: clean, truncated: false };
  if (max <= 1) return { text: "…".slice(0, max), truncated: true };
  return { text: clean.slice(0, max - 1).trimEnd() + "…", truncated: true };
}

/** 43 → "43초", 65 → "1분 5초" */
export function formatDuration(totalSec: number): string {
  const sec = Math.max(0, Math.round(totalSec));
  if (sec < 60) return `${sec}초`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s === 0 ? `${m}분` : `${m}분 ${s}초`;
}

/** 43 → "00:43" */
export function formatClock(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** 로컬 날짜 YYYY-MM-DD */
export function formatDateLabel(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** 세션·인스턴스 ID용 UUID (crypto.randomUUID 미지원 환경 대비) */
export function randomId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // fallthrough
  }
  const rand = () => Math.random().toString(36).slice(2, 10);
  return `${Date.now().toString(36)}-${rand()}-${rand()}`;
}

/** 홈 목록용 MM/DD */
export function formatShortDate(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
}
