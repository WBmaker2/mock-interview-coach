import { describe, expect, it } from "vitest";
import {
  MEMO_EXCERPT_LIMIT,
  buildReport,
  createEmptyRun,
  normalizeGoals,
  totalAnswerSec,
} from "../../src/domain/report";
import { DISCLAIMER } from "../../src/data/keywords";
import { addAiGoals, addManualGoal, createSession } from "../../src/app/session-service";
import type {
  AiFeedback,
  InterviewConfig,
  PracticeSession,
  SessionQuestion,
} from "../../src/domain/types";

const CONFIG: InterviewConfig = {
  interviewType: "career",
  job: "간호사",
  postingText: "공개 공고 원문 — 리포트에 나오면 안 됨",
  postingPublicConfirmed: true,
  competencies: ["배려", "전문성"],
  answerSec: 60,
  prepSec: 15,
  questionCount: 5,
  mockInterviewer: true,
  tts: true,
  chime: true,
  variant: 0,
};

const QUESTIONS: SessionQuestion[] = [
  {
    id: "q1",
    source: "bank",
    bankQuestionId: "common-mot-01",
    category: "motivation",
    text: "간호사에 지원한 이유는 무엇인가요?",
    intent: "지원 동기와 직무 이해",
    starHint: "지원 계기와 나의 경험을 연결해 보세요",
    tags: ["전문성", "성실성"],
    jobFamily: "healthcare",
  },
  {
    id: "q2",
    source: "posting",
    bankQuestionId: "common-exp-16",
    category: "experience",
    text: "공고에서 요구한 '협업' 항목을 잘 해낸 경험을 말해 주세요.",
    intent: "공고 요구 역량의 실제 경험",
    starHint: "요구 역량과 내 경험을 직결해 말해 보세요",
    tags: ["전문성", "성실성"],
    jobFamily: "healthcare",
  },
  {
    id: "q3",
    source: "bank",
    bankQuestionId: "common-gro-05",
    category: "growth",
    text: "마지막으로 하고 싶은 말이 있나요?",
    intent: "의지와 진심",
    starHint: "핵심 메시지 한 가지를 분명하게 말해 보세요",
    tags: ["성실성", "책임감"],
    jobFamily: "healthcare",
  },
];

const FEEDBACK: AiFeedback = {
  strengths: ["상황과 행동을 구체적으로 썼어요."],
  improvements: ["결과를 한 문장 더 적어 보세요."],
  starGaps: ["R"],
  followUpQuestion: "그 경험에서 배운 점을 간호에 어떻게 적용할 수 있나요?",
  safety: null,
  model: "gemini-2.5-flash",
  promptVersion: 1,
  createdAt: 1_700_000_000_000,
};

function makeSession(): PracticeSession {
  const createdAt = new Date(2026, 11, 26, 9, 30).getTime();
  const runs = QUESTIONS.map((q) => createEmptyRun(q.id));
  runs[0] = {
    ...runs[0],
    prepUsedSec: 15,
    answerElapsedSec: 68,
    overtimeSec: 8,
    answerMemo: "가".repeat(150),
    star: { s: true, t: true, a: true, r: false },
    selfReview: "결과를 숫자로 말해 보자.",
    aiFeedback: FEEDBACK,
    answered: true,
  };
  // runs[1]은 미답변 그대로
  runs[2] = {
    ...runs[2],
    prepUsedSec: 0,
    answerElapsedSec: 43,
    overtimeSec: 0,
    answerMemo: "짧은 메모",
    star: { s: true, t: false, a: false, r: false },
    selfReview: "",
    aiFeedback: {
      strengths: [],
      improvements: [],
      starGaps: [],
      followUpQuestion: "",
      safety: "concern",
      model: "gemini-2.5-flash",
      promptVersion: 1,
      createdAt: 1_700_000_000_100,
    },
    answered: true,
  };
  return {
    id: "session-1",
    createdAt,
    updatedAt: createdAt,
    config: CONFIG,
    questions: QUESTIONS,
    runs,
    nextGoals: [
      { text: "결과를 숫자로 말하기", fromAi: true },
      { text: "첫 문장에 핵심 결론 말하기", fromAi: false },
      { text: "질문을 끝까지 듣고 답하기", fromAi: false },
      { text: "네 번째 목표는 잘려야 함", fromAi: false },
    ],
    completed: true,
    contentVersion: 1,
  };
}

describe("buildReport", () => {
  it("날짜·유형·직업·문항 수·총 답변 시간(답한 문항만 합산)을 계산한다", () => {
    const r = buildReport(makeSession());
    expect(r.dateLabel).toBe("2026-12-26");
    expect(r.interviewTypeLabel).toBe("진로·직업 면접");
    expect(r.jobLabel).toBe("간호사");
    expect(r.questionCount).toBe(3);
    expect(r.answeredCount).toBe(2);
    expect(r.totalAnswerSec).toBe(111);
    expect(r.totalAnswerLabel).toBe("1분 51초");
    expect(r.overtimeCount).toBe(1);
    expect(r.completed).toBe(true);
  });

  it("문항별 답변 시간·STAR·메모 발췌·자기 리뷰·AI 상태를 정리한다", () => {
    const r = buildReport(makeSession());
    const [answered, unanswered, concern] = r.questions;

    expect(answered.index).toBe(1);
    expect(answered.categoryLabel).toBe("지원 동기·직무");
    expect(answered.answered).toBe(true);
    expect(answered.answerElapsedSec).toBe(68);
    expect(answered.overtimeSec).toBe(8);
    expect(answered.starCount).toBe(3);
    expect(answered.star).toEqual({ s: true, t: true, a: true, r: false });
    expect(answered.memoTruncated).toBe(true);
    expect(answered.memoExcerpt.length).toBeLessThanOrEqual(MEMO_EXCERPT_LIMIT);
    expect(answered.memoExcerpt.endsWith("…")).toBe(true);
    expect(answered.memoFull).toHaveLength(150);
    expect(answered.selfReview).toBe("결과를 숫자로 말해 보자.");
    expect(answered.aiFeedback).toEqual(FEEDBACK);
    expect(answered.aiConcern).toBe(false);

    expect(unanswered.answered).toBe(false);
    expect(unanswered.answerElapsedSec).toBe(0);
    expect(unanswered.overtimeSec).toBe(0);
    expect(unanswered.memoFull).toBe("");
    expect(unanswered.memoExcerpt).toBe("");
    expect(unanswered.aiFeedback).toBeNull();
    expect(unanswered.aiConcern).toBe(false);
    expect(unanswered.starCount).toBe(0);

    // safety: concern은 피드백 내용을 싣지 않고 위기 안내 플래그만 남긴다
    expect(concern.aiFeedback).toBeNull();
    expect(concern.aiConcern).toBe(true);
  });

  it("AI를 쓰지 않은 문항은 aiFeedback null, aiConcern false", () => {
    const session = makeSession();
    const r = buildReport(session);
    expect(r.questions[1].aiFeedback).toBeNull();
    expect(r.questions[1].aiConcern).toBe(false);
  });

  it("다음 연습 목표는 최대 3개로 정리한다", () => {
    const r = buildReport(makeSession());
    expect(r.nextGoals).toHaveLength(3);
    expect(r.nextGoals[0]).toEqual({ text: "결과를 숫자로 말하기", fromAi: true });
    expect(r.nextGoals[2].fromAi).toBe(false);
  });

  it("면책 문구를 포함한다", () => {
    const r = buildReport(makeSession());
    expect(r.disclaimer).toBe(DISCLAIMER);
    expect(r.disclaimer).toContain("평가·합격 예측이 아닙니다");
  });

  it("직업이 비어 있으면 '지원 분야'로 표시한다", () => {
    const session = makeSession();
    session.config = { ...session.config, job: "   " };
    expect(buildReport(session).jobLabel).toBe("지원 분야");
  });

  it("run이 없는 문항은 미답변으로 안전하게 처리한다", () => {
    const session = makeSession();
    session.runs = session.runs.slice(0, 1);
    const r = buildReport(session);
    expect(r.questions[1].answered).toBe(false);
    expect(r.questions[2].answered).toBe(false);
    expect(r.totalAnswerSec).toBe(68);
  });

  it("총 답변 시간 합은 답한 문항만 더한다", () => {
    const runs = [
      { ...createEmptyRun("a"), answered: true, answerElapsedSec: 30 },
      { ...createEmptyRun("b"), answered: false, answerElapsedSec: 99 },
      { ...createEmptyRun("c"), answered: true, answerElapsedSec: 45 },
    ];
    expect(totalAnswerSec(runs)).toBe(75);
    expect(buildReport(makeSession()).questions.map((q) => q.answered)).toEqual([true, false, true]);
  });
});

describe("normalizeGoals·목표 담기", () => {
  it("공백 정리·100자 제한·중복 제거·최대 3개", () => {
    const goals = normalizeGoals([
      { text: "  결과를   숫자로 말하기 ", fromAi: true },
      { text: "결과를 숫자로 말하기", fromAi: false },
      { text: "가".repeat(150), fromAi: false },
      { text: "", fromAi: false },
      { text: "목표 셋", fromAi: false },
      { text: "목표 넷", fromAi: false },
    ]);
    expect(goals).toHaveLength(3);
    expect(goals[0]).toEqual({ text: "결과를 숫자로 말하기", fromAi: true });
    expect(goals[1].text).toHaveLength(100);
    expect(goals[2].text).toBe("목표 셋");
  });

  it("AI 개선점 담기는 버튼을 누른 항목만 fromAi=true로 최대 3개까지 담는다", () => {
    const first = addAiGoals([], ["결과를 한 문장 더 적어 보세요.", "배운 점을 덧붙여 보세요."]);
    expect(first.goals).toEqual([
      { text: "결과를 한 문장 더 적어 보세요.", fromAi: true },
      { text: "배운 점을 덧붙여 보세요.", fromAi: true },
    ]);
    expect(first.added).toBe(2);
    expect(first.full).toBe(false);

    const second = addAiGoals(first.goals, ["결과를 한 문장 더 적어 보세요.", "질문에 맞춰 답했는지 확인해 보세요.", "네 번째 제안"]);
    expect(second.goals).toHaveLength(3);
    expect(second.added).toBe(1);
    expect(second.full).toBe(true);

    const third = addAiGoals(second.goals, ["네 번째 제안"]);
    expect(third.added).toBe(0);
    expect(third.full).toBe(true);
  });

  it("직접 입력 목표는 fromAi=false, 중복·초과는 담지 않는다", () => {
    expect(addManualGoal([], "첫 문장에 핵심 말하기")).toMatchObject({ added: true, full: false });
    expect(addManualGoal([], "   ")).toMatchObject({ added: false });
    const existing = addManualGoal([], "첫 문장에 핵심 말하기").goals;
    expect(addManualGoal(existing, "첫 문장에 핵심 말하기").added).toBe(false);
    const full = [
      { text: "하나", fromAi: false },
      { text: "둘", fromAi: true },
      { text: "셋", fromAi: false },
    ];
    expect(addManualGoal(full, "넷").added).toBe(false);
    expect(addManualGoal(full, "넷").full).toBe(true);
  });
});

describe("createSession", () => {
  it("초안 세션을 만들고 공고 원문을 세션에 저장하지 않는다", () => {
    const session = createSession(CONFIG, QUESTIONS);
    expect(session.completed).toBe(false);
    expect(session.contentVersion).toBe(1);
    expect(session.runs).toHaveLength(3);
    expect(session.runs.every((r) => !r.answered && r.answerElapsedSec === 0)).toBe(true);
    expect(session.config.postingText).toBe("");
    expect(session.config.postingPublicConfirmed).toBe(false);
    expect(session.config.variant).toBe(0);
    expect(session.nextGoals).toEqual([]);
    expect(session.currentIndex).toBe(0);
    expect(JSON.stringify(session)).not.toContain("공개 공고 원문");
    expect(session.id).not.toBe(createSession(CONFIG, QUESTIONS).id);
  });
});
