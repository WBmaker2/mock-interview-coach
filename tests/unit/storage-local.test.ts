import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CUSTOM_PACKS_KEY,
  DEFAULT_SETTINGS,
  LAST_CONFIG_KEY,
  SETTINGS_KEY,
  clearLocalAppData,
  clearRecoverableSettings,
  defaultConfig,
  loadCustomPacks,
  loadLastConfig,
  loadSettings,
  saveCustomPacks,
  saveLastConfig,
  saveSettings,
} from "../../src/storage/local";
import { QUESTION_PACKS } from "../../src/data/packs";
import {
  API_KEY_STORAGE_KEY,
  clearApiKey,
  loadApiKey,
  maskApiKey,
  saveApiKey,
} from "../../src/ai/api-key";
import { DEFAULT_GEMINI_MODEL } from "../../src/ai/prompt";
import type { InterviewConfig } from "../../src/domain/types";

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

let local: MemoryStorage;
let session: MemoryStorage;

beforeEach(() => {
  local = new MemoryStorage();
  session = new MemoryStorage();
  vi.stubGlobal("localStorage", local);
  vi.stubGlobal("sessionStorage", session);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("설정 저장", () => {
  it("기본값은 설계 문서와 같다", () => {
    expect(DEFAULT_SETTINGS).toEqual({
      ttsEnabled: true,
      ttsAutoRead: false,
      chimeEnabled: true,
      fontSize: "md",
      theme: "light",
      reducedMotion: false,
      recordingEnabled: true,
      deleteRecordingOnSave: true,
      geminiModel: DEFAULT_GEMINI_MODEL,
    });
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it("설정을 저장하고 다시 불러온다", () => {
    const next = {
      ...DEFAULT_SETTINGS,
      theme: "dark" as const,
      fontSize: "lg" as const,
      reducedMotion: true,
      recordingEnabled: false,
      deleteRecordingOnSave: false,
      geminiModel: "gemini-2.5-flash-lite",
    };
    saveSettings(next);
    expect(local.getItem(SETTINGS_KEY)).toBeTruthy();
    expect(loadSettings()).toEqual(next);
  });

  it("손상된 값·알 수 없는 값은 기본값으로 되돌린다", () => {
    local.setItem(SETTINGS_KEY, "{not json");
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    local.setItem(
      SETTINGS_KEY,
      JSON.stringify({ theme: "neon", fontSize: "xl", reducedMotion: "yes", geminiModel: "   " }),
    );
    const loaded = loadSettings();
    expect(loaded.theme).toBe("light");
    expect(loaded.fontSize).toBe("md");
    expect(loaded.reducedMotion).toBe(false);
    expect(loaded.geminiModel).toBe(DEFAULT_GEMINI_MODEL);
  });

  it("저장소를 쓸 수 없어도 기본값으로 동작한다", () => {
    vi.stubGlobal("localStorage", undefined);
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(() => saveSettings(DEFAULT_SETTINGS)).not.toThrow();
    expect(loadLastConfig()).toBeNull();
  });

  it("clearLocalAppData는 설정과 최근 설정만 지운다", () => {
    saveSettings(DEFAULT_SETTINGS);
    saveLastConfig(defaultConfig());
    clearLocalAppData();
    expect(local.getItem(SETTINGS_KEY)).toBeNull();
    expect(local.getItem(LAST_CONFIG_KEY)).toBeNull();
  });
});

describe("최근 설정(공고 원문 제외)", () => {
  const config: InterviewConfig = {
    ...defaultConfig(),
    interviewType: "college",
    job: "간호사<script>",
    postingText: "여기에 비공개 공고 원문이 있으면 안 됩니다",
    postingPublicConfirmed: true,
    competencies: ["배려", "전문성", "배려", "없는역량" as never],
    answerSec: 90,
    prepSec: 30,
    questionCount: 10,
    mockInterviewer: false,
    tts: false,
    chime: false,
    variant: 5,
    pairMode: true,
  };

  it("공고 원문·variant는 저장하지 않고 허용된 필드만 복원한다", () => {
    saveLastConfig(config);
    const raw = local.getItem(LAST_CONFIG_KEY)!;
    expect(raw).not.toContain("비공개 공고");
    expect(raw).not.toContain("postingText");
    expect(raw).not.toContain("variant");
    const loaded = loadLastConfig();
    expect(loaded).toEqual({
      interviewType: "college",
      job: "간호사script",
      competencies: ["배려", "전문성"],
      answerSec: 90,
      prepSec: 30,
      questionCount: 10,
      mockInterviewer: false,
      tts: false,
      chime: false,
      pairMode: true,
    });
  });

  it("이상한 값은 무시한다", () => {
    local.setItem(
      LAST_CONFIG_KEY,
      JSON.stringify({ interviewType: "weird", answerSec: 61, prepSec: 7, questionCount: 7, competencies: "x" }),
    );
    const loaded = loadLastConfig();
    expect(loaded?.interviewType).toBeUndefined();
    expect(loaded?.answerSec).toBeUndefined();
    expect(loaded?.prepSec).toBeUndefined();
    expect(loaded?.questionCount).toBeUndefined();
    expect(loaded?.competencies).toBeUndefined();
  });
});

describe("사용자 질문 팩 저장", () => {
  const pack = {
    ...QUESTION_PACKS[0],
    id: "my-pack",
    label: "내 질문 팩",
    custom: true,
    keywords: ["카페"],
    questions: QUESTION_PACKS[0].questions.map((q, i) => ({
      ...q,
      id: `my-pack-q${i + 1}`,
      template: `{직업}과 관련해 ${i + 1}번째로 준비한 경험을 말해 주세요.`,
    })),
  };

  it("저장한 사용자 질문 팩을 불러오고 custom 표시를 붙인다", () => {
    saveCustomPacks([pack]);
    expect(local.getItem(CUSTOM_PACKS_KEY)).toBeTruthy();
    const loaded = loadCustomPacks();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe("my-pack");
    expect(loaded[0].custom).toBe(true);
    expect(loaded[0].questions).toHaveLength(5);
  });

  it("손상되었거나 검증을 통과하지 못한 팩은 무시한다", () => {
    local.setItem(CUSTOM_PACKS_KEY, "{broken");
    expect(loadCustomPacks()).toEqual([]);
    local.setItem(CUSTOM_PACKS_KEY, JSON.stringify([{ ...pack, questions: [] }]));
    expect(loadCustomPacks()).toEqual([]);
    local.setItem(
      CUSTOM_PACKS_KEY,
      JSON.stringify([{ ...pack, questions: [{ ...pack.questions[0], template: "몇 살이고 결혼할 계획이 있나요?" }] }]),
    );
    expect(loadCustomPacks()).toEqual([]);
  });

  it("clearLocalAppData는 사용자 질문 팩도 지운다", () => {
    saveCustomPacks([pack]);
    clearLocalAppData();
    expect(local.getItem(CUSTOM_PACKS_KEY)).toBeNull();
    expect(loadCustomPacks()).toEqual([]);
  });

  it("clearRecoverableSettings는 화면 설정과 최근 설정만 지우고 질문 팩·API 키는 남긴다", () => {
    saveSettings(DEFAULT_SETTINGS);
    saveLastConfig(defaultConfig());
    saveCustomPacks([pack]);
    saveApiKey("AIza-recovery-key-123456", true);
    clearRecoverableSettings();
    expect(local.getItem(SETTINGS_KEY)).toBeNull();
    expect(local.getItem(LAST_CONFIG_KEY)).toBeNull();
    expect(loadCustomPacks()).toHaveLength(1);
    expect(local.getItem(API_KEY_STORAGE_KEY)).toBe("AIza-recovery-key-123456");
  });
});

describe("API 키 저장 (sessionStorage 기본, 기기 저장 선택)", () => {
  it("기본은 sessionStorage에만 저장하고 persisted=false", () => {
    saveApiKey("  AIza-session-key-123456  ", false);
    expect(session.getItem(API_KEY_STORAGE_KEY)).toBe("AIza-session-key-123456");
    expect(local.getItem(API_KEY_STORAGE_KEY)).toBeNull();
    expect(loadApiKey()).toEqual({ key: "AIza-session-key-123456", persisted: false, memoryOnly: false });
  });

  it("'이 기기에 키 저장'을 켜면 localStorage로 옮기고 sessionStorage는 비운다", () => {
    saveApiKey("AIza-key-aaaa-1111", false);
    saveApiKey("AIza-key-bbbb-2222", true);
    expect(local.getItem(API_KEY_STORAGE_KEY)).toBe("AIza-key-bbbb-2222");
    expect(session.getItem(API_KEY_STORAGE_KEY)).toBeNull();
    expect(loadApiKey()).toEqual({ key: "AIza-key-bbbb-2222", persisted: true, memoryOnly: false });

    // 기기 저장 키가 있으면 세션 저장 키보다 우선한다
    saveApiKey("AIza-key-cccc-3333", false);
    expect(loadApiKey().key).toBe("AIza-key-cccc-3333");
  });

  it("공용 PC 모드(memoryOnly)는 어떤 저장소에도 쓰지 않고 메모리에서만 사용한다", () => {
    saveApiKey("AIza-device-key-99999999", true);
    expect(local.getItem(API_KEY_STORAGE_KEY)).toBe("AIza-device-key-99999999");

    saveApiKey("AIza-shared-key-12345678", true, { memoryOnly: true });
    // 기존 기기 저장 키도 지우고, 탭 저장소에도 쓰지 않는다
    expect(local.getItem(API_KEY_STORAGE_KEY)).toBeNull();
    expect(session.getItem(API_KEY_STORAGE_KEY)).toBeNull();
    expect(loadApiKey()).toEqual({ key: "AIza-shared-key-12345678", persisted: false, memoryOnly: true });
    expect(maskApiKey(loadApiKey().key)).toBe("AIza…5678");

    // 메모리 키는 일반 저장보다 우선하고, clearApiKey로 지운다
    saveApiKey("AIza-tab-key-00000000", false);
    expect(loadApiKey()).toEqual({ key: "AIza-tab-key-00000000", persisted: false, memoryOnly: false });
    saveApiKey("AIza-shared-key-87654321", false, { memoryOnly: true });
    expect(loadApiKey().memoryOnly).toBe(true);
    clearApiKey();
    expect(loadApiKey()).toEqual({ key: "", persisted: false, memoryOnly: false });
  });

  it("키 저장을 끄면 기기 저장 키를 지우고 탭에만 저장한다", () => {
    saveApiKey("AIza-key-dddd-4444", true);
    saveApiKey("AIza-key-eeee-5555", false);
    expect(local.getItem(API_KEY_STORAGE_KEY)).toBeNull();
    expect(session.getItem(API_KEY_STORAGE_KEY)).toBe("AIza-key-eeee-5555");
    expect(loadApiKey().persisted).toBe(false);
  });

  it("빈 키 저장은 삭제와 같고 clearApiKey는 둘 다 지운다", () => {
    saveApiKey("AIza-key-ffff-6666", true);
    saveApiKey("   ", false);
    expect(loadApiKey()).toEqual({ key: "", persisted: false, memoryOnly: false });
    saveApiKey("AIza-key-gggg-7777", false);
    clearApiKey();
    expect(session.getItem(API_KEY_STORAGE_KEY)).toBeNull();
    expect(local.getItem(API_KEY_STORAGE_KEY)).toBeNull();
  });

  it("maskApiKey는 가운데를 가린다", () => {
    expect(maskApiKey("AIzaSyD-1234567890abcd")).toBe("AIza…abcd");
    expect(maskApiKey("short")).toBe("••••");
    expect(maskApiKey("")).toBe("");
    expect(maskApiKey("AIza-key-1234567890")).not.toContain("key-12345");
  });
});
