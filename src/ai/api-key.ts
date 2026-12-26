/** Gemini API 키 저장 — 기본 sessionStorage, "이 기기에 키 저장" 체크 시에만 localStorage */
export const API_KEY_STORAGE_KEY = "mock-interview-coach:v1:apiKey";

export type ApiKeyState = { key: string; persisted: boolean };

function safeGet(storage: Storage | undefined): string {
  try {
    return storage?.getItem(API_KEY_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function safeSet(storage: Storage | undefined, value: string | null): void {
  try {
    if (value === null) storage?.removeItem(API_KEY_STORAGE_KEY);
    else storage?.setItem(API_KEY_STORAGE_KEY, value);
  } catch {
    // 저장소를 쓸 수 없으면(사생활 보호 모드 등) 조용히 무시한다.
  }
}

function sessionStore(): Storage | undefined {
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage : undefined;
  } catch {
    return undefined;
  }
}

function localStore(): Storage | undefined {
  try {
    return typeof localStorage !== "undefined" ? localStorage : undefined;
  } catch {
    return undefined;
  }
}

export function loadApiKey(): ApiKeyState {
  const local = safeGet(localStore());
  if (local) return { key: local, persisted: true };
  const session = safeGet(sessionStore());
  return { key: session, persisted: false };
}

export function saveApiKey(key: string, remember: boolean): void {
  const clean = key.trim();
  if (!clean) {
    clearApiKey();
    return;
  }
  if (remember) {
    safeSet(localStore(), clean);
    safeSet(sessionStore(), null);
  } else {
    safeSet(sessionStore(), clean);
    safeSet(localStore(), null);
  }
}

export function clearApiKey(): void {
  safeSet(sessionStore(), null);
  safeSet(localStore(), null);
}

/** 화면·로그에 키 전체를 노출하지 않기 위한 마스킹 */
export function maskApiKey(key: string): string {
  const clean = key.trim();
  if (!clean) return "";
  if (clean.length <= 10) return "••••";
  return `${clean.slice(0, 4)}…${clean.slice(-4)}`;
}
