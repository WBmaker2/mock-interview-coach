import { checkForbiddenQuestion } from "../data/forbidden-questions";
import type { AiFeedback, QuestionCategory, SessionSummary } from "./types";

export class AiFeedbackValidationError extends Error {
  code: "json" | "invalid" | "forbidden";
  constructor(code: "json" | "invalid" | "forbidden", message: string) {
    super(message);
    this.name = "AiFeedbackValidationError";
    this.code = code;
  }
}

/** AI 응답에서 허용하지 않는 평가·예측 표현 */
export const FORBIDDEN_FEEDBACK_PATTERN = /합격|불합격|점수|등급|%/;

const STAR_LETTERS = ["S", "T", "A", "R"] as const;
type StarLetter = (typeof STAR_LETTERS)[number];

export function containsForbiddenFeedback(text: string): boolean {
  return FORBIDDEN_FEEDBACK_PATTERN.test(text);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseMaybeString(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  let text = raw.trim();
  const fence = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) text = fence[1].trim();
  try {
    return JSON.parse(text);
  } catch {
    throw new AiFeedbackValidationError("json", "AI 응답을 JSON으로 읽지 못했어요.");
  }
}

function validateStringArray(
  value: unknown,
  field: string,
  minCount: number,
  maxCount: number,
  maxLen: number,
): string[] {
  if (!Array.isArray(value)) {
    throw new AiFeedbackValidationError("invalid", `${field}가 배열이 아니에요.`);
  }
  if (value.length < minCount || value.length > maxCount) {
    throw new AiFeedbackValidationError(
      "invalid",
      `${field}는 ${minCount}~${maxCount}개여야 해요.`,
    );
  }
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") {
      throw new AiFeedbackValidationError("invalid", `${field} 항목이 문자열이 아니에요.`);
    }
    const trimmed = item.trim();
    if (trimmed.length < 1 || trimmed.length > maxLen) {
      throw new AiFeedbackValidationError(
        "invalid",
        `${field} 항목은 1~${maxLen}자여야 해요.`,
      );
    }
    out.push(trimmed);
  }
  return out;
}

/**
 * AI 응답(문자열 또는 객체)을 고정 스키마로 검증한다.
 * - 필수 필드 누락·길이 초과·허용 밖 starGaps는 거부한다.
 * - 금지 표현(합격·점수·등급·%)이 든 문장은 버리며, 남는 문장이 없으면 거부한다.
 * - safety === "concern"이면 위기 안내용 빈 피드백을 돌려준다.
 */
export function parseAiFeedback(raw: unknown, model = "unknown"): AiFeedback {
  const data = parseMaybeString(raw);
  if (!isRecord(data)) {
    throw new AiFeedbackValidationError("invalid", "AI 응답이 객체가 아니에요.");
  }
  if (!("safety" in data)) {
    throw new AiFeedbackValidationError("invalid", "safety 필드가 없어요.");
  }
  const safety = data.safety;
  if (safety !== null && safety !== "concern") {
    throw new AiFeedbackValidationError("invalid", "safety 값이 올바르지 않아요.");
  }

  if (safety === "concern") {
    return {
      strengths: [],
      improvements: [],
      starGaps: [],
      followUpQuestion: "",
      safety: "concern",
      model,
      promptVersion: 1,
      createdAt: Date.now(),
    };
  }

  const strengthsRaw = validateStringArray(data.strengths, "strengths", 1, 2, 80);
  const improvementsRaw = validateStringArray(data.improvements, "improvements", 1, 3, 100);

  if (!Array.isArray(data.starGaps)) {
    throw new AiFeedbackValidationError("invalid", "starGaps가 배열이 아니에요.");
  }
  const gapSet = new Set<StarLetter>();
  for (const gap of data.starGaps) {
    if (typeof gap !== "string" || !(STAR_LETTERS as readonly string[]).includes(gap)) {
      throw new AiFeedbackValidationError("invalid", "starGaps에 허용되지 않은 값이 있어요.");
    }
    gapSet.add(gap as StarLetter);
  }
  if (gapSet.size > 3) {
    throw new AiFeedbackValidationError("invalid", "starGaps는 최대 3개여야 해요.");
  }
  const starGaps = STAR_LETTERS.filter((letter) => gapSet.has(letter));

  if (typeof data.followUpQuestion !== "string") {
    throw new AiFeedbackValidationError("invalid", "followUpQuestion이 문자열이 아니에요.");
  }
  const followUpQuestion = data.followUpQuestion.trim();
  if (followUpQuestion.length < 1 || followUpQuestion.length > 100) {
    throw new AiFeedbackValidationError("invalid", "followUpQuestion은 1~100자여야 해요.");
  }
  if (containsForbiddenFeedback(followUpQuestion)) {
    throw new AiFeedbackValidationError("forbidden", "허용되지 않는 평가 표현이 있어요.");
  }

  const strengths = strengthsRaw.filter((s) => !containsForbiddenFeedback(s));
  const improvements = improvementsRaw.filter((s) => !containsForbiddenFeedback(s));
  if (strengths.length < 1 || improvements.length < 1) {
    throw new AiFeedbackValidationError("forbidden", "허용되지 않는 평가 표현이 있어요.");
  }

  return {
    strengths,
    improvements,
    starGaps,
    followUpQuestion,
    safety: null,
    model,
    promptVersion: 1,
    createdAt: Date.now(),
  };
}

/**
 * 세션 전체 AI 요약 응답 검증.
 * schema: { summary (≤300자), patterns (1~3개·각 ≤100자), nextPlan (1~3개·각 ≤100자), safety }
 */
export function parseSessionSummary(raw: unknown, model = "unknown"): SessionSummary {
  const data = parseMaybeString(raw);
  if (!isRecord(data)) {
    throw new AiFeedbackValidationError("invalid", "AI 요약 응답이 객체가 아니에요.");
  }
  if (!("safety" in data)) {
    throw new AiFeedbackValidationError("invalid", "safety 필드가 없어요.");
  }
  const safety = data.safety;
  if (safety !== null && safety !== "concern") {
    throw new AiFeedbackValidationError("invalid", "safety 값이 올바르지 않아요.");
  }
  if (safety === "concern") {
    return {
      summary: "",
      patterns: [],
      nextPlan: [],
      safety: "concern",
      model,
      promptVersion: 1,
      createdAt: Date.now(),
    };
  }
  if (typeof data.summary !== "string") {
    throw new AiFeedbackValidationError("invalid", "summary가 문자열이 아니에요.");
  }
  const summary = data.summary.trim();
  if (summary.length < 1 || summary.length > 300) {
    throw new AiFeedbackValidationError("invalid", "summary는 1~300자여야 해요.");
  }
  if (containsForbiddenFeedback(summary)) {
    throw new AiFeedbackValidationError("forbidden", "허용되지 않는 평가 표현이 있어요.");
  }
  const patternsRaw = validateStringArray(data.patterns, "patterns", 1, 3, 100);
  const nextPlanRaw = validateStringArray(data.nextPlan, "nextPlan", 1, 3, 100);
  const patterns = patternsRaw.filter((s) => !containsForbiddenFeedback(s));
  const nextPlan = nextPlanRaw.filter((s) => !containsForbiddenFeedback(s));
  if (patterns.length < 1 || nextPlan.length < 1) {
    throw new AiFeedbackValidationError("forbidden", "허용되지 않는 평가 표현이 있어요.");
  }
  return {
    summary,
    patterns,
    nextPlan,
    safety: null,
    model,
    promptVersion: 1,
    createdAt: Date.now(),
  };
}

export type AiQuestionSuggestion = {
  text: string;
  intent: string;
  starHint: string;
  category: QuestionCategory;
};

export type AiQuestionSuggestionsResult = {
  questions: AiQuestionSuggestion[];
  safety: null | "concern";
  /** 금지 패턴 등으로 제외된 후보 수 */
  dropped: number;
  model: string;
  promptVersion: 1;
  createdAt: number;
};

const QUESTION_CATEGORIES: QuestionCategory[] = ["motivation", "experience", "collaboration", "growth"];

/**
 * AI 맞춤 질문 제안 응답 검증.
 * 길이·분류 스키마를 먼저 검사하고, 금지 질문 패턴(나이·결혼·종교·가족 등)이나
 * 평가 표현이 든 후보는 세트에 넣지 않고 버린다. (학생 확인·편집 후에만 반영)
 */
export function parseAiQuestionSuggestions(raw: unknown, model = "unknown"): AiQuestionSuggestionsResult {
  const data = parseMaybeString(raw);
  if (!isRecord(data)) {
    throw new AiFeedbackValidationError("invalid", "AI 질문 제안 응답이 객체가 아니에요.");
  }
  if (!("safety" in data)) {
    throw new AiFeedbackValidationError("invalid", "safety 필드가 없어요.");
  }
  const safety = data.safety;
  if (safety !== null && safety !== "concern") {
    throw new AiFeedbackValidationError("invalid", "safety 값이 올바르지 않아요.");
  }
  const base = { model, promptVersion: 1 as const, createdAt: Date.now() };
  if (safety === "concern") {
    return { questions: [], safety: "concern", dropped: 0, ...base };
  }
  if (!Array.isArray(data.questions) || data.questions.length < 1 || data.questions.length > 2) {
    throw new AiFeedbackValidationError("invalid", "questions는 1~2개여야 해요.");
  }
  const parsed: AiQuestionSuggestion[] = [];
  for (const item of data.questions) {
    if (!isRecord(item)) {
      throw new AiFeedbackValidationError("invalid", "질문 후보 형식이 올바르지 않아요.");
    }
    const text = typeof item.text === "string" ? item.text.trim() : "";
    const intent = typeof item.intent === "string" ? item.intent.trim() : "";
    const starHint = typeof item.starHint === "string" ? item.starHint.trim() : "";
    const category = item.category as QuestionCategory;
    if (text.length < 12 || text.length > 120) {
      throw new AiFeedbackValidationError("invalid", "질문 후보는 12~120자여야 해요.");
    }
    if (intent.length < 5 || intent.length > 60) {
      throw new AiFeedbackValidationError("invalid", "질문 의도는 5~60자여야 해요.");
    }
    if (starHint.length < 5 || starHint.length > 60) {
      throw new AiFeedbackValidationError("invalid", "STAR 힌트는 5~60자여야 해요.");
    }
    if (!QUESTION_CATEGORIES.includes(category)) {
      throw new AiFeedbackValidationError("invalid", "질문 분류가 올바르지 않아요.");
    }
    parsed.push({ text, intent, starHint, category });
  }
  const seen = new Set<string>();
  const kept: AiQuestionSuggestion[] = [];
  let dropped = 0;
  for (const q of parsed) {
    const forbidden =
      !checkForbiddenQuestion(q.text).ok ||
      /[{}]/.test(q.text) ||
      containsForbiddenFeedback(q.text) ||
      seen.has(q.text.replace(/\s+/g, ""));
    if (forbidden) {
      dropped += 1;
      continue;
    }
    seen.add(q.text.replace(/\s+/g, ""));
    kept.push(q);
  }
  return { questions: kept, safety: null, dropped, ...base };
}
