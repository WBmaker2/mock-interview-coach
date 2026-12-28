import {
  COMPETENCY_TAGS,
  INTERVIEW_TYPES,
  JOB_FAMILIES,
} from "../data/keywords";
import {
  normalizeFocusGoals,
  normalizeGoals,
} from "./report";
import type {
  AiFeedback,
  AnswerSec,
  CompetencyTag,
  InterviewConfig,
  InterviewType,
  JobFamily,
  NextGoal,
  PracticeSession,
  PrepSec,
  QuestionCategory,
  QuestionCount,
  QuestionRun,
  SessionQuestion,
  SessionSummary,
  StarChecks,
} from "./types";

/**
 * 세션 정규화·마이그레이션 계층.
 * IndexedDB에서 읽은 세션과 가져온 JSON을 항상 이 함수로 통과시켜
 * 새 선택 필드(focusGoals·aiSummary·pairMode·packId 등)의 기본값을 보장하고
 * 손상된 값이 화면에 새어 나가지 않게 한다.
 */
export const SESSION_CONTENT_VERSION = 1;

const CATEGORIES: QuestionCategory[] = ["motivation", "experience", "collaboration", "growth"];
const ANSWER_SECS: AnswerSec[] = [30, 45, 60, 90, 120, 180];
const PREP_SECS: PrepSec[] = [0, 15, 30];
const QUESTION_COUNTS: QuestionCount[] = [5, 8, 10];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown, max = 1000): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}

function num(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function bool(v: unknown, fallback = false): boolean {
  return typeof v === "boolean" ? v : fallback;
}

function normalizeStar(v: unknown): StarChecks {
  const s = isRecord(v) ? v : {};
  return { s: bool(s.s), t: bool(s.t), a: bool(s.a), r: bool(s.r) };
}

function normalizeAiFeedback(v: unknown): AiFeedback | null {
  if (!isRecord(v)) return null;
  const safety = v.safety === "concern" ? "concern" : v.safety === null ? null : undefined;
  if (safety === undefined) return null;
  const starGaps = Array.isArray(v.starGaps)
    ? [...new Set(v.starGaps.filter((g): g is "S" | "T" | "A" | "R" => g === "S" || g === "T" || g === "A" || g === "R"))].slice(0, 3)
    : [];
  const strengths = Array.isArray(v.strengths) ? v.strengths.filter((x): x is string => typeof x === "string").slice(0, 2) : [];
  const improvements = Array.isArray(v.improvements) ? v.improvements.filter((x): x is string => typeof x === "string").slice(0, 3) : [];
  return {
    strengths: safety === "concern" ? [] : strengths,
    improvements: safety === "concern" ? [] : improvements,
    starGaps: safety === "concern" ? [] : starGaps,
    followUpQuestion: safety === "concern" ? "" : str(v.followUpQuestion, 100),
    safety,
    model: str(v.model, 80) || "unknown",
    promptVersion: 1,
    createdAt: num(v.createdAt, 0),
  };
}

function normalizeAiSummary(v: unknown): SessionSummary | null {
  if (!isRecord(v)) return null;
  const safety = v.safety === "concern" ? "concern" : v.safety === null ? null : undefined;
  if (safety === undefined) return null;
  const arr = (x: unknown, maxCount: number, maxLen: number): string[] =>
    Array.isArray(x) ? x.filter((i): i is string => typeof i === "string" && i.trim().length > 0).map((i) => i.slice(0, maxLen)).slice(0, maxCount) : [];
  const patterns = arr(v.patterns, 3, 100);
  const nextPlan = arr(v.nextPlan, 3, 100);
  if (safety === "concern") {
    return { summary: "", patterns: [], nextPlan: [], safety: "concern", model: str(v.model, 80) || "unknown", promptVersion: 1, createdAt: num(v.createdAt, 0) };
  }
  const summary = str(v.summary, 300);
  if (!summary || patterns.length === 0 || nextPlan.length === 0) return null;
  return { summary, patterns, nextPlan, safety: null, model: str(v.model, 80) || "unknown", promptVersion: 1, createdAt: num(v.createdAt, 0) };
}

export function normalizeGoalsSafe(v: unknown): NextGoal[] {
  if (!Array.isArray(v)) return [];
  const items = v
    .filter(isRecord)
    .map((g) => ({ text: typeof g.text === "string" ? g.text : "", fromAi: bool(g.fromAi) }));
  return normalizeGoals(items);
}

export function normalizeInterviewConfig(v: unknown): InterviewConfig {
  const c = isRecord(v) ? v : {};
  const type = (INTERVIEW_TYPES as string[]).includes(String(c.interviewType))
    ? (c.interviewType as InterviewType)
    : "career";
  const competencies = Array.isArray(c.competencies)
    ? [...new Set(c.competencies.filter((x): x is CompetencyTag => (COMPETENCY_TAGS as string[]).includes(String(x))))].slice(0, 3)
    : [];
  const answerSec = (ANSWER_SECS as number[]).includes(num(c.answerSec, -1)) ? (c.answerSec as AnswerSec) : 60;
  const prepSec = (PREP_SECS as number[]).includes(num(c.prepSec, -1)) ? (c.prepSec as PrepSec) : 15;
  const questionCount = (QUESTION_COUNTS as number[]).includes(num(c.questionCount, -1)) ? (c.questionCount as QuestionCount) : 8;
  return {
    interviewType: type,
    job: str(c.job, 30),
    postingText: "",
    postingPublicConfirmed: false,
    competencies,
    answerSec,
    prepSec,
    questionCount,
    mockInterviewer: bool(c.mockInterviewer, true),
    tts: bool(c.tts, true),
    chime: bool(c.chime, true),
    variant: Math.max(0, Math.trunc(num(c.variant, 0))),
    pairMode: bool(c.pairMode, false),
  };
}

function normalizeQuestion(v: unknown, index: number): SessionQuestion | null {
  if (!isRecord(v)) return null;
  if (!CATEGORIES.includes(v.category as QuestionCategory)) return null;
  const text = str(v.text, 400).trim().slice(0, 120);
  if (!text) return null;
  const tags = Array.isArray(v.tags)
    ? v.tags.filter((x): x is CompetencyTag => (COMPETENCY_TAGS as string[]).includes(String(x))).slice(0, 3)
    : [];
  const family = (JOB_FAMILIES as string[]).includes(String(v.jobFamily)) ? (v.jobFamily as JobFamily) : "other";
  const source = v.source === "posting" || v.source === "custom" || v.source === "bank" ? v.source : "bank";
  const out: SessionQuestion = {
    id: typeof v.id === "string" && v.id ? v.id.slice(0, 120) : `q-${index + 1}`,
    source,
    bankQuestionId: typeof v.bankQuestionId === "string" ? v.bankQuestionId : null,
    category: v.category as QuestionCategory,
    text,
    intent: str(v.intent, 60),
    starHint: str(v.starHint, 60),
    tags,
    jobFamily: family,
  };
  if (typeof v.packId === "string" && v.packId) out.packId = v.packId.slice(0, 60);
  if (typeof v.packLabel === "string" && v.packLabel) out.packLabel = v.packLabel.slice(0, 40);
  if (v.aiSuggested === true) out.aiSuggested = true;
  return out;
}

function emptyRun(questionId: string): QuestionRun {
  return {
    questionId,
    prepUsedSec: 0,
    answerElapsedSec: 0,
    overtimeSec: 0,
    answerMemo: "",
    star: { s: false, t: false, a: false, r: false },
    selfReview: "",
    aiFeedback: null,
    answered: false,
  };
}

function normalizeRun(v: unknown, questionId: string): QuestionRun {
  const r = isRecord(v) ? v : {};
  return {
    questionId,
    prepUsedSec: Math.max(0, num(r.prepUsedSec, 0)),
    answerElapsedSec: Math.max(0, num(r.answerElapsedSec, 0)),
    overtimeSec: Math.max(0, num(r.overtimeSec, 0)),
    answerMemo: str(r.answerMemo, 1000),
    star: normalizeStar(r.star),
    selfReview: str(r.selfReview, 80),
    aiFeedback: normalizeAiFeedback(r.aiFeedback),
    answered: bool(r.answered),
  };
}

/**
 * 어떤 버전의 세션 객체든 현재(contentVersion 1) 형태로 정규화한다.
 * 최소 조건(id·createdAt·questions)을 만족하지 못하면 null을 돌려준다.
 */
export function migrateSession(raw: unknown): PracticeSession | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== "string" || !raw.id.trim()) return null;
  if (typeof raw.createdAt !== "number" || !Number.isFinite(raw.createdAt)) return null;
  if (!Array.isArray(raw.questions) || raw.questions.length === 0) return null;

  const questions: SessionQuestion[] = [];
  const usedIds = new Set<string>();
  raw.questions.forEach((item, idx) => {
    const q = normalizeQuestion(item, idx);
    if (!q) return;
    let id = q.id;
    let n = 1;
    while (usedIds.has(id)) {
      id = `${q.id}-${n++}`;
    }
    usedIds.add(id);
    questions.push({ ...q, id });
  });
  if (questions.length === 0) return null;

  const rawRuns = Array.isArray(raw.runs) ? raw.runs : [];
  const runByQuestion = new Map<string, Record<string, unknown>>();
  for (const run of rawRuns) {
    if (isRecord(run) && typeof run.questionId === "string") runByQuestion.set(run.questionId, run);
  }
  const runs = questions.map((q, idx) => {
    const found = runByQuestion.get(q.id) ?? (isRecord(rawRuns[idx]) ? (rawRuns[idx] as Record<string, unknown>) : undefined);
    return found ? normalizeRun(found, q.id) : emptyRun(q.id);
  });

  const session: PracticeSession = {
    id: raw.id.trim().slice(0, 120),
    createdAt: raw.createdAt,
    updatedAt: num(raw.updatedAt, raw.createdAt),
    config: normalizeInterviewConfig(raw.config),
    questions,
    runs,
    nextGoals: normalizeGoalsSafe(raw.nextGoals),
    completed: bool(raw.completed),
    contentVersion: 1,
  };
  if (typeof raw.currentIndex === "number" && raw.currentIndex >= 0) {
    session.currentIndex = Math.min(Math.trunc(raw.currentIndex), questions.length - 1);
  }
  const focusGoals = normalizeFocusGoals(raw.focusGoals);
  if (focusGoals.length > 0) session.focusGoals = focusGoals;
  const aiSummary = normalizeAiSummary(raw.aiSummary);
  if (aiSummary) session.aiSummary = aiSummary;
  return session;
}
