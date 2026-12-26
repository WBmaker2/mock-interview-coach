/**
 * Gemini API 키 저장.
 * - 기본: sessionStorage(이 탭에서만, 탭을 닫으면 삭제)
 * - "이 기기에 키 저장" 체크: localStorage
 * - "공용 PC — 키를 저장하지 않음" 체크(memoryOnly): 저장소에 아무것도 쓰지 않고 메모리에서만 사용
 */
export const API_KEY_STORAGE_KEY = "mock-interview-coach:v1:apiKey";

export type ApiKeyState = { key: string; persisted: boolean; memoryOnly: boolean };

let memoryKey = "";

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
  if (memoryKey) return { key: memoryKey, persisted: false, memoryOnly: true };
  const local = safeGet(localStore());
  if (local) return { key: local, persisted: true, memoryOnly: false };
  const session = safeGet(sessionStore());
  return { key: session, persisted: false, memoryOnly: false };
}

export function saveApiKey(
  key: string,
  remember: boolean,
  options: { memoryOnly?: boolean } = {},
): void {
  const clean = key.trim();
  if (!clean) {
    clearApiKey();
    return;
  }
  if (options.memoryOnly) {
    // 공용 PC 모드: 기기·탭 저장소에 쓰지 않고 메모리에만 둔다.
    memoryKey = clean;
    safeSet(localStore(), null);
    safeSet(sessionStore(), null);
    return;
  }
  memoryKey = "";
  if (remember) {
    safeSet(localStore(), clean);
    safeSet(sessionStore(), null);
  } else {
    safeSet(sessionStore(), clean);
    safeSet(localStore(), null);
  }
}

export function clearApiKey(): void {
  memoryKey = "";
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
