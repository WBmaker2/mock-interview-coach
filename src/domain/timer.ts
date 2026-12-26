import type { AnswerTimer } from "./types";

/** 타이머 시작: prepSec > 0이면 준비 단계, 0이면 곧바로 답변 시작 */
export function startAnswerTimer(sec: number, now: number, prepSec = 0): AnswerTimer {
  const limitSec = Math.max(0, Math.round(sec));
  if (prepSec > 0) {
    return {
      phase: "prep",
      prepEndsAt: now + prepSec * 1000,
      answerStartedAt: null,
      answerEndsAt: null,
      finishedAt: null,
      limitSec,
    };
  }
  return {
    phase: "answering",
    prepEndsAt: null,
    answerStartedAt: now,
    answerEndsAt: now + limitSec * 1000,
    finishedAt: null,
    limitSec,
  };
}

/**
 * 준비 시간이 끝났으면 답변 단계로 한 번만 전환한다.
 * 답변 시작 시각은 실제 틱 시각이 아니라 prepEndsAt(준비 종료 예정 시각)으로 두어
 * 백그라운드에 있다가 돌아와도 답변 종료 시각이 밀리지 않게 한다.
 */
export function advanceTimer(
  t: AnswerTimer,
  now: number,
): { timer: AnswerTimer; transitioned: boolean } {
  if (t.phase === "prep" && t.prepEndsAt != null && now >= t.prepEndsAt) {
    const startedAt = t.prepEndsAt;
    return {
      transitioned: true,
      timer: {
        ...t,
        phase: "answering",
        answerStartedAt: startedAt,
        answerEndsAt: startedAt + t.limitSec * 1000,
      },
    };
  }
  return { timer: t, transitioned: false };
}

/** 준비 시간 건너뛰기: 지금부터 답변 시작 */
export function skipPrep(t: AnswerTimer, now: number): AnswerTimer {
  if (t.phase !== "prep") return t;
  return {
    ...t,
    phase: "answering",
    prepEndsAt: null,
    answerStartedAt: now,
    answerEndsAt: now + t.limitSec * 1000,
  };
}

/** 현재 시각 기준 남은 시간·종료 여부·초과 시간(순수 함수) */
export function tickTimer(
  t: AnswerTimer,
  now: number,
): { remainingMs: number; expired: boolean; overtimeMs: number; phase: AnswerTimer["phase"] } {
  if (t.phase === "prep") {
    const rem = t.prepEndsAt == null ? 0 : Math.max(0, t.prepEndsAt - now);
    return { remainingMs: rem, expired: false, overtimeMs: 0, phase: "prep" };
  }
  if (t.phase === "answering") {
    const end = t.answerEndsAt;
    const rem = end == null ? 0 : Math.max(0, end - now);
    const overtimeMs = end == null ? 0 : Math.max(0, now - end);
    return { remainingMs: rem, expired: rem === 0, overtimeMs, phase: "answering" };
  }
  return { remainingMs: 0, expired: false, overtimeMs: 0, phase: "done" };
}

/**
 * 답변 종료. 여러 번 불러도 같은 결과를 돌려준다(중복 종료 처리).
 * 지연 종료(백그라운드 복귀 등)도 now 기준으로 초과 시간을 계산한다.
 */
export function finishAnswer(
  t: AnswerTimer,
  now: number,
): { elapsedSec: number; overtimeSec: number; timer: AnswerTimer } {
  const finishedAt = t.phase === "done" ? (t.finishedAt ?? now) : now;
  const elapsedSec =
    t.answerStartedAt == null
      ? 0
      : Math.max(0, Math.round((finishedAt - t.answerStartedAt) / 1000));
  const overtimeSec = Math.max(0, elapsedSec - t.limitSec);
  const timer: AnswerTimer =
    t.phase === "done" ? t : { ...t, phase: "done", finishedAt };
  return { elapsedSec, overtimeSec, timer };
}

/** 준비 시간을 얼마나 썼는지 (자동 전환은 prepEndsAt, 건너뛰기는 누른 시각을 endedAt으로 전달) */
export function prepUsedSec(prepSec: number, startedAt: number, endedAt: number): number {
  if (prepSec <= 0) return 0;
  return Math.min(prepSec, Math.max(0, Math.round((endedAt - startedAt) / 1000)));
}
