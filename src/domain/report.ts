import {
  CATEGORY_LABELS,
  DISCLAIMER,
  INTERVIEW_TYPE_LABELS,
} from "../data/keywords";
import { excerptText, formatDateLabel, formatDuration } from "./text";
import type {
  FocusGoal,
  InterviewType,
  PracticeSession,
  QuestionRun,
  ReportModel,
  ReportQuestion,
  SessionQuestion,
  SessionSummary,
  StarChecks,
} from "./types";

export function interviewTypeLabel(type: InterviewType): string {
  return INTERVIEW_TYPE_LABELS[type] ?? "자유 연습";
}

export const MEMO_EXCERPT_LIMIT = 120;
export const MAX_GOALS = 3;
export const MAX_GOAL_LEN = 100;

export function createEmptyRun(questionId: string): QuestionRun {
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

export function emptyStar(): StarChecks {
  return { s: false, t: false, a: false, r: false };
}

export function countStar(star: StarChecks): number {
  return [star.s, star.t, star.a, star.r].filter(Boolean).length;
}

export function totalAnswerSec(runs: Pick<QuestionRun, "answered" | "answerElapsedSec">[]): number {
  return runs.reduce((sum, r) => (r.answered ? sum + Math.max(0, r.answerElapsedSec) : sum), 0);
}

/** 다음 연습 목표 정리: 앞뒤 공백 제거, 100자 제한, 최대 3개, 빈 문장·중복 제거 */
export function normalizeGoals(
  goals: { text: string; fromAi: boolean }[],
): { text: string; fromAi: boolean }[] {
  const out: { text: string; fromAi: boolean }[] = [];
  const seen = new Set<string>();
  for (const goal of goals) {
    const text = String(goal.text ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_GOAL_LEN);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push({ text, fromAi: Boolean(goal.fromAi) });
    if (out.length >= MAX_GOALS) break;
  }
  return out;
}

/** 지난 연습에서 이어받은 목표 정리: 최대 3개, 각 100자, 자기체크 값 검증 */
export function normalizeFocusGoals(raw: unknown): FocusGoal[] {
  if (!Array.isArray(raw)) return [];
  const out: FocusGoal[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const rec = item as Record<string, unknown>;
    const text = String(rec.text ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_GOAL_LEN);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    const selfCheck = rec.selfCheck === "done" || rec.selfCheck === "more" ? rec.selfCheck : null;
    out.push({ text, fromAi: Boolean(rec.fromAi), selfCheck });
    if (out.length >= MAX_GOALS) break;
  }
  return out;
}

function normalizeSummary(raw: SessionSummary | null | undefined): SessionSummary | null {
  if (!raw || typeof raw !== "object") return null;
  if (raw.safety === "concern") return raw;
  if (raw.safety !== null) return null;
  if (typeof raw.summary !== "string" || !raw.summary.trim()) return null;
  const patterns = Array.isArray(raw.patterns) ? raw.patterns.filter((p) => typeof p === "string" && p.trim()) : [];
  const nextPlan = Array.isArray(raw.nextPlan) ? raw.nextPlan.filter((p) => typeof p === "string" && p.trim()) : [];
  if (patterns.length === 0 || nextPlan.length === 0) return null;
  return raw;
}

/** 연습 리포트 모델 만들기 (점수·등급·백분율 없음) */
export function buildReport(session: PracticeSession): ReportModel {
  const runByQuestion = new Map<string, QuestionRun>();
  for (const run of session.runs) runByQuestion.set(run.questionId, run);

  const questions: ReportQuestion[] = session.questions.map((q: SessionQuestion, idx) => {
    const run = runByQuestion.get(q.id) ?? createEmptyRun(q.id);
    const excerpt = excerptText(run.answerMemo ?? "", MEMO_EXCERPT_LIMIT);
    const ai = run.aiFeedback;
    const aiConcern = ai?.safety === "concern";
    return {
      index: idx + 1,
      questionId: q.id,
      category: q.category,
      categoryLabel: CATEGORY_LABELS[q.category],
      text: q.text,
      intent: q.intent,
      starHint: q.starHint,
      answered: run.answered,
      answerElapsedSec: run.answered ? run.answerElapsedSec : 0,
      overtimeSec: run.answered ? run.overtimeSec : 0,
      star: { ...run.star },
      starCount: countStar(run.star),
      memoFull: run.answerMemo ?? "",
      memoExcerpt: excerpt.text,
      memoTruncated: excerpt.truncated,
      selfReview: (run.selfReview ?? "").trim(),
      aiFeedback: ai && !aiConcern ? ai : null,
      aiConcern,
      source: q.source,
    };
  });

  const total = totalAnswerSec(session.runs);
  const answeredCount = questions.filter((q) => q.answered).length;
  const overtimeCount = questions.filter((q) => q.answered && q.overtimeSec > 0).length;

  return {
    id: session.id,
    createdAt: session.createdAt,
    dateLabel: formatDateLabel(session.createdAt),
    interviewTypeLabel: interviewTypeLabel(session.config.interviewType),
    jobLabel: session.config.job.trim() || "지원 분야",
    questionCount: questions.length,
    answeredCount,
    totalAnswerSec: total,
    totalAnswerLabel: formatDuration(total),
    overtimeCount,
    completed: session.completed,
    questions,
    nextGoals: normalizeGoals(session.nextGoals ?? []),
    focusGoals: normalizeFocusGoals(session.focusGoals ?? []),
    aiSummary: normalizeSummary(session.aiSummary),
    disclaimer: DISCLAIMER,
  };
}
