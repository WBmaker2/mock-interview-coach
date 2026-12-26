import type {
  InterviewConfig,
  NextGoal,
  PracticeSession,
  SessionQuestion,
  Settings,
} from "../domain/types";
import { saveDraft } from "../storage/idb";
import {
  DEFAULT_SETTINGS,
  defaultConfig,
  loadLastConfig,
  loadSettings,
  saveSettings,
} from "../storage/local";

export type AppState = {
  settings: Settings;
  /** 설정 폼·최근 설정 값 (공고 원문은 저장하지 않음) */
  config: InterviewConfig;
  /** 미리보기 중인 질문 세트 (메모리 전용) */
  questionSet: SessionQuestion[] | null;
  /** 질문 세트를 만든 설정 (교체 후보 계산용, 공고 원문 포함 가능 — 메모리 전용) */
  questionSetConfig: InterviewConfig | null;
  /** 진행 중이거나 방금 끝난 연습 세션 */
  activeSession: PracticeSession | null;
  /** 질문 은행에서 카드 인쇄로 넘길 때 미리 선택할 질문 ID (1회용) */
  cardsInitialIds: string[] | null;
  /** 질문 세트 미리보기에서 카드 인쇄로 넘어갈 때 현재 세트를 자동으로 불러오기 (1회용) */
  cardsAutoLoadSet: boolean;
  /** 설정 화면에서 고른, 이번 연습에서 확인할 지난 목표 (미리보기 → 세션 생성으로 전달) */
  pendingFocusGoals: NextGoal[];
  /** 설정 화면에서 학생이 확인·편집해 세트에 더하기로 한 AI 맞춤 질문 (1회용) */
  pendingAiQuestions: SessionQuestion[] | null;
};

let state: AppState = {
  settings: { ...DEFAULT_SETTINGS },
  config: defaultConfig(),
  questionSet: null,
  questionSetConfig: null,
  activeSession: null,
  cardsInitialIds: null,
  cardsAutoLoadSet: false,
  pendingFocusGoals: [],
  pendingAiQuestions: null,
};

const listeners = new Set<(s: AppState) => void>();

export function getState(): AppState {
  return state;
}

export function setState(patch: Partial<AppState>): void {
  state = { ...state, ...patch };
  for (const fn of listeners) fn(state);
}

export function subscribe(fn: (s: AppState) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** 설정을 <html> 데이터 속성에 반영 (테마·글자 크기·모션 줄이기) */
export function applySettingsToDocument(settings: Settings): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = settings.theme;
  root.dataset.fontSize = settings.fontSize;
  let prefersReduced = false;
  try {
    prefersReduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    prefersReduced = false;
  }
  root.dataset.reducedMotion = settings.reducedMotion || prefersReduced ? "true" : "false";
}

let motionQueryBound = false;

export function initStore(): void {
  const settings = loadSettings();
  const last = loadLastConfig();
  state = {
    ...state,
    settings,
    config: { ...defaultConfig(), ...(last ?? {}) },
  };
  applySettingsToDocument(settings);
  if (!motionQueryBound && typeof window !== "undefined" && typeof window.matchMedia === "function") {
    motionQueryBound = true;
    try {
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      mq.addEventListener?.("change", () => applySettingsToDocument(getState().settings));
    } catch {
      // 무시
    }
  }
}

export function updateSettings(patch: Partial<Settings>): Settings {
  const next: Settings = { ...getState().settings, ...patch };
  saveSettings(next);
  setState({ settings: next });
  applySettingsToDocument(next);
  return next;
}

/* ---------- 연습 초안 자동 저장 (IndexedDB, 디바운스) ---------- */

let draftTimer: ReturnType<typeof setTimeout> | null = null;
let pendingDraft: PracticeSession | null = null;

export function persistDraft(session: PracticeSession, immediate = false): void {
  if (session.completed) return;
  pendingDraft = session;
  if (draftTimer) {
    clearTimeout(draftTimer);
    draftTimer = null;
  }
  const write = () => {
    const target = pendingDraft;
    pendingDraft = null;
    draftTimer = null;
    if (!target || target.completed) return;
    saveDraft(target).catch(() => {
      // 저장소를 쓸 수 없어도 연습은 계속 진행한다.
    });
  };
  if (immediate) {
    write();
  } else {
    draftTimer = setTimeout(write, 250);
  }
}

export function flushDraft(): void {
  if (draftTimer) {
    clearTimeout(draftTimer);
    draftTimer = null;
  }
  if (pendingDraft) {
    const target = pendingDraft;
    pendingDraft = null;
    if (!target.completed) saveDraft(target).catch(() => {});
  }
}
