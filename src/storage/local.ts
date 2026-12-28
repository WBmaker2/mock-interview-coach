import { DEFAULT_GEMINI_MODEL } from "../ai/prompt";
import {
  COMPETENCY_TAGS,
  INTERVIEW_TYPES,
} from "../data/keywords";
import { validateQuestionPacks } from "../domain/questions";
import { sanitizeJob } from "../domain/text";
import type {
  AnswerSec,
  CompetencyTag,
  InterviewConfig,
  InterviewType,
  PrepSec,
  QuestionCount,
  QuestionPack,
  Settings,
} from "../domain/types";

export const SETTINGS_KEY = "mock-interview-coach:v1:settings";
export const LAST_CONFIG_KEY = "mock-interview-coach:v1:lastConfig";
export const CUSTOM_PACKS_KEY = "mock-interview-coach:v1:customPacks";

export const DEFAULT_SETTINGS: Settings = {
  ttsEnabled: true,
  ttsAutoRead: false,
  chimeEnabled: true,
  fontSize: "md",
  theme: "light",
  reducedMotion: false,
  recordingEnabled: true,
  deleteRecordingOnSave: true,
  geminiModel: DEFAULT_GEMINI_MODEL,
};

const ANSWER_SECS: AnswerSec[] = [30, 45, 60, 90, 120, 180];
const PREP_SECS: PrepSec[] = [0, 15, 30];
const QUESTION_COUNTS: QuestionCount[] = [5, 8, 10];

function storageAvailable(storage: Storage | undefined): storage is Storage {
  return Boolean(storage);
}

function getLocalStorage(): Storage | undefined {
  try {
    return typeof localStorage !== "undefined" ? localStorage : undefined;
  } catch {
    return undefined;
  }
}

export function loadSettings(): Settings {
  const store = getLocalStorage();
  if (!storageAvailable(store)) return { ...DEFAULT_SETTINGS };
  try {
    const raw = store.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      ttsEnabled: typeof parsed.ttsEnabled === "boolean" ? parsed.ttsEnabled : DEFAULT_SETTINGS.ttsEnabled,
      ttsAutoRead: typeof parsed.ttsAutoRead === "boolean" ? parsed.ttsAutoRead : DEFAULT_SETTINGS.ttsAutoRead,
      chimeEnabled: typeof parsed.chimeEnabled === "boolean" ? parsed.chimeEnabled : DEFAULT_SETTINGS.chimeEnabled,
      fontSize: parsed.fontSize === "lg" ? "lg" : "md",
      theme: parsed.theme === "dark" ? "dark" : "light",
      reducedMotion: parsed.reducedMotion === true,
      recordingEnabled:
        typeof parsed.recordingEnabled === "boolean"
          ? parsed.recordingEnabled
          : DEFAULT_SETTINGS.recordingEnabled,
      deleteRecordingOnSave:
        typeof parsed.deleteRecordingOnSave === "boolean"
          ? parsed.deleteRecordingOnSave
          : DEFAULT_SETTINGS.deleteRecordingOnSave,
      geminiModel:
        typeof parsed.geminiModel === "string" && parsed.geminiModel.trim()
          ? parsed.geminiModel.trim().slice(0, 80)
          : DEFAULT_GEMINI_MODEL,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: Settings): void {
  const store = getLocalStorage();
  if (!storageAvailable(store)) return;
  try {
    store.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // 저장 실패(용량·사생활 보호 모드)는 조용히 무시
  }
}

export function defaultConfig(): InterviewConfig {
  return {
    interviewType: "career",
    job: "",
    postingText: "",
    postingPublicConfirmed: false,
    competencies: [],
    answerSec: 60,
    prepSec: 15,
    questionCount: 8,
    mockInterviewer: true,
    tts: true,
    chime: true,
    variant: 0,
    pairMode: false,
  };
}

export type LastConfig = Omit<
  InterviewConfig,
  "postingText" | "postingPublicConfirmed" | "variant"
>;

/** 최근 설정 복원 (공고 원문은 저장·복원하지 않는다) */
export function loadLastConfig(): Partial<LastConfig> | null {
  const store = getLocalStorage();
  if (!storageAvailable(store)) return null;
  try {
    const raw = store.getItem(LAST_CONFIG_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<LastConfig>;
    const out: Partial<LastConfig> = {};
    if (typeof p.interviewType === "string" && (INTERVIEW_TYPES as string[]).includes(p.interviewType)) {
      out.interviewType = p.interviewType as InterviewType;
    }
    if (typeof p.job === "string") out.job = sanitizeJob(p.job);
    if (Array.isArray(p.competencies)) {
      out.competencies = [...new Set(p.competencies.filter((c): c is CompetencyTag => (COMPETENCY_TAGS as string[]).includes(c)))].slice(0, 3);
    }
    if (typeof p.answerSec === "number" && (ANSWER_SECS as number[]).includes(p.answerSec)) {
      out.answerSec = p.answerSec as AnswerSec;
    }
    if (typeof p.prepSec === "number" && (PREP_SECS as number[]).includes(p.prepSec)) {
      out.prepSec = p.prepSec as PrepSec;
    }
    if (typeof p.questionCount === "number" && (QUESTION_COUNTS as number[]).includes(p.questionCount)) {
      out.questionCount = p.questionCount as QuestionCount;
    }
    if (typeof p.mockInterviewer === "boolean") out.mockInterviewer = p.mockInterviewer;
    if (typeof p.tts === "boolean") out.tts = p.tts;
    if (typeof p.chime === "boolean") out.chime = p.chime;
    if (typeof p.pairMode === "boolean") out.pairMode = p.pairMode;
    return out;
  } catch {
    return null;
  }
}

export function saveLastConfig(config: InterviewConfig): void {
  const store = getLocalStorage();
  if (!storageAvailable(store)) return;
  const data: LastConfig = {
    interviewType: config.interviewType,
    job: sanitizeJob(config.job),
    competencies: config.competencies.slice(0, 3),
    answerSec: config.answerSec,
    prepSec: config.prepSec,
    questionCount: config.questionCount,
    mockInterviewer: config.mockInterviewer,
    tts: config.tts,
    chime: config.chime,
    pairMode: config.pairMode === true,
  };
  try {
    store.setItem(LAST_CONFIG_KEY, JSON.stringify(data));
  } catch {
    // 무시
  }
}

/** 교사가 가져온 사용자 질문 팩 불러오기 (검증을 통과한 팩만) */
export function loadCustomPacks(): QuestionPack[] {
  const store = getLocalStorage();
  if (!storageAvailable(store)) return [];
  try {
    const raw = store.getItem(CUSTOM_PACKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((p) => ({ ...(p as QuestionPack), custom: true }))
      .filter((p) => validateQuestionPacks([p], { custom: true }).length === 0);
  } catch {
    return [];
  }
}

export function saveCustomPacks(packs: QuestionPack[]): void {
  const store = getLocalStorage();
  if (!storageAvailable(store)) return;
  try {
    store.setItem(CUSTOM_PACKS_KEY, JSON.stringify(packs.map((p) => ({ ...p, custom: true }))));
  } catch {
    // 무시
  }
}

export function clearLocalAppData(): void {
  const store = getLocalStorage();
  if (!storageAvailable(store)) return;
  try {
    store.removeItem(SETTINGS_KEY);
    store.removeItem(LAST_CONFIG_KEY);
    store.removeItem(CUSTOM_PACKS_KEY);
  } catch {
    // 무시
  }
}

/**
 * 화면 오류 복구용: 화면 설정과 최근 입력값만 지운다.
 * 연습 기록(IndexedDB)·녹음·API 키·가져온 질문 팩은 그대로 둔다.
 */
export function clearRecoverableSettings(): void {
  const store = getLocalStorage();
  if (!storageAvailable(store)) return;
  try {
    store.removeItem(SETTINGS_KEY);
    store.removeItem(LAST_CONFIG_KEY);
  } catch {
    // 무시
  }
}
