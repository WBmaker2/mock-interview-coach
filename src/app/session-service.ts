import {
  MAX_GOALS,
  MAX_GOAL_LEN,
  createEmptyRun,
  normalizeGoals,
} from "../domain/report";
import { randomId, sanitizeJob } from "../domain/text";
import type {
  FocusGoal,
  InterviewConfig,
  NextGoal,
  PracticeSession,
  SessionQuestion,
} from "../domain/types";
import {
  MAX_COMPLETED_SESSIONS,
  deleteSession,
  listCompletedSessions,
  putSession,
} from "../storage/idb";
import { openConfirm } from "../ui/modal";

/** 질문 세트로 새 연습 세션(초안)을 만든다. 공고 원문은 세션에 저장하지 않는다. */
export function createSession(
  config: InterviewConfig,
  questions: SessionQuestion[],
  focusGoals: NextGoal[] = [],
): PracticeSession {
  const now = Date.now();
  const carried: FocusGoal[] = normalizeGoals(focusGoals).map((g) => ({
    text: g.text,
    fromAi: g.fromAi,
    selfCheck: null,
  }));
  const session: PracticeSession = {
    id: randomId(),
    createdAt: now,
    updatedAt: now,
    config: {
      ...config,
      job: sanitizeJob(config.job),
      postingText: "",
      postingPublicConfirmed: false,
      variant: 0,
      pairMode: config.pairMode === true,
      competencies: config.competencies.slice(0, 3),
    },
    questions: questions.map((q) => ({ ...q, tags: [...q.tags] })),
    runs: questions.map((q) => createEmptyRun(q.id)),
    nextGoals: [],
    completed: false,
    contentVersion: 1,
    currentIndex: 0,
  };
  if (carried.length > 0) session.focusGoals = carried;
  return session;
}

export type SaveCompletedResult =
  | { saved: false }
  | { saved: true; session: PracticeSession; trimmedCount: number };

/**
 * 완료한 연습을 저장한다.
 * 이미 20개가 있으면 가장 오래된 기록을 지울지 확인한 뒤 저장한다(취소하면 저장하지 않음).
 */
export async function saveCompletedSession(session: PracticeSession): Promise<SaveCompletedResult> {
  let existing: PracticeSession[] = [];
  try {
    existing = (await listCompletedSessions()).filter((s) => s.id !== session.id);
  } catch {
    existing = [];
  }

  let trimmedCount = 0;
  if (existing.length >= MAX_COMPLETED_SESSIONS) {
    const ok = await openConfirm({
      title: "연습 기록이 가득 찼어요",
      message: `연습 기록이 이미 ${existing.length}개예요. 가장 오래된 기록을 지우고 이번 연습을 저장할까요? 지운 기록과 연결된 녹음은 되돌릴 수 없어요.`,
      confirmLabel: "가장 오래된 기록 지우고 저장",
      cancelLabel: "취소",
      danger: true,
    });
    if (!ok) return { saved: false };
    const overflow = existing.length - (MAX_COMPLETED_SESSIONS - 1);
    const oldest = existing.slice(existing.length - overflow);
    for (const old of oldest) {
      try {
        await deleteSession(old.id);
        trimmedCount += 1;
      } catch {
        // 오래된 기록을 못 지워도 저장은 시도한다.
      }
    }
  }

  const completed: PracticeSession = {
    ...session,
    completed: true,
    updatedAt: Date.now(),
  };
  delete completed.currentIndex;
  await putSession(completed);
  return { saved: true, session: completed, trimmedCount };
}

/** AI 개선점을 다음 연습 목표로 담는다 (최대 3개, 학생이 버튼을 눌렀을 때만 호출) */
export function addAiGoals(
  goals: NextGoal[],
  improvements: string[],
): { goals: NextGoal[]; added: number; full: boolean } {
  const current = normalizeGoals(goals);
  const seen = new Set(current.map((g) => g.text));
  const next = [...current];
  for (const improvement of improvements) {
    if (next.length >= MAX_GOALS) break;
    const text = String(improvement).replace(/\s+/g, " ").trim().slice(0, MAX_GOAL_LEN);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    next.push({ text, fromAi: true });
  }
  return {
    goals: normalizeGoals(next),
    added: next.length - current.length,
    full: next.length >= MAX_GOALS,
  };
}

export function addManualGoal(
  goals: NextGoal[],
  text: string,
): { goals: NextGoal[]; added: boolean; full: boolean } {
  const current = normalizeGoals(goals);
  const clean = text.replace(/\s+/g, " ").trim().slice(0, MAX_GOAL_LEN);
  if (!clean || current.length >= MAX_GOALS || current.some((g) => g.text === clean)) {
    return { goals: current, added: false, full: current.length >= MAX_GOALS };
  }
  const next = normalizeGoals([...current, { text: clean, fromAi: false }]);
  return { goals: next, added: next.length > current.length, full: next.length >= MAX_GOALS };
}
