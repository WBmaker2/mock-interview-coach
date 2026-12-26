import { describe, expect, it } from "vitest";
import { QUESTION_PACKS, matchVocationalPacks, packQuestionsAsBank } from "../../src/data/packs";
import {
  buildPool,
  generateQuestionSet,
  getReplacementCandidates,
  matchJobFamily,
} from "../../src/domain/generator";
import { QUESTION_BANK, validateQuestionPacks } from "../../src/domain/questions";
import type { InterviewConfig, QuestionPack } from "../../src/domain/types";

function cfg(overrides: Partial<InterviewConfig> = {}): InterviewConfig {
  return {
    interviewType: "career",
    job: "용접 기술자",
    postingText: "",
    postingPublicConfirmed: false,
    competencies: [],
    answerSec: 60,
    prepSec: 15,
    questionCount: 10,
    mockInterviewer: true,
    tts: true,
    chime: true,
    variant: 0,
    ...overrides,
  };
}

const customPack: QuestionPack = {
  id: "custom-cafe",
  kind: "vocational",
  label: "카페 서비스",
  description: "사용자 질문 팩",
  keywords: ["바리스타", "카페"],
  custom: true,
  questions: [
    {
      id: "custom-cafe-q1",
      category: "experience",
      template: "{직업}으로 일하며 손님의 요청을 해결한 경험을 말해 주세요.",
      intent: "고객 응대 경험",
      starHint: "요청과 해결 과정을 말해 보세요",
      competencies: ["소통"],
      fitTypes: ["career", "parttime", "custom"],
    },
    {
      id: "custom-cafe-q2",
      category: "growth",
      template: "{직업}으로 일하며 가장 기억에 남고 싶은 순간은 언제인가요?",
      intent: "서비스 태도와 목표",
      starHint: "손님 입장에서 생각해 말해 보세요",
      competencies: ["배려"],
      fitTypes: ["career", "parttime", "custom"],
    },
  ],
};

describe("질문 팩 매칭·후보 풀", () => {
  it("직업 키워드로 특성화고 팩을 찾는다", () => {
    const ids = (job: string) => matchVocationalPacks(job, QUESTION_PACKS).map((p) => p.id);
    expect(ids("용접 기술자")).toContain("welding");
    expect(ids("조리사")).toContain("cooking");
    expect(ids("제과제빵 기능사")).toContain("cooking");
    expect(ids("미용사")).toContain("beauty");
    expect(ids("전기 기사")).toContain("electrical");
    expect(ids("자동차 정비사")).toContain("auto");
    expect(ids("간호사")).toEqual([]);
    expect(ids("")).toEqual([]);
  });

  it("용접 직업이면 공학·제조 직무군과 용접 팩이 함께 후보에 들어간다", () => {
    const c = cfg();
    expect(matchJobFamily(c.job)).toBe("engineering");
    const pool = buildPool(c, QUESTION_BANK, QUESTION_PACKS);
    expect(pool.length).toBe(QUESTION_BANK.length + 5);
    expect(pool.filter((q) => q.packId === "welding")).toHaveLength(5);
    expect(pool.some((q) => q.id === "college-record-mot-01")).toBe(false);
  });

  it("대입 면접 유형이면 대입 전형 팩 3개(12문항)가 후보에 들어간다", () => {
    const c = cfg({ interviewType: "college", job: "간호학" });
    const pool = buildPool(c, QUESTION_BANK, QUESTION_PACKS);
    expect(pool.filter((q) => q.packKind === "college")).toHaveLength(12);
    expect(pool.some((q) => q.packId === "college-situation")).toBe(true);
    // 비대입 유형에서는 대입 팩이 들어가지 않는다
    const careerPool = buildPool(cfg({ interviewType: "career", job: "간호학" }), QUESTION_BANK, QUESTION_PACKS);
    expect(careerPool.some((q) => q.packKind === "college")).toBe(false);
  });

  it("사용자 질문 팩도 직업 키워드가 맞으면 후보에 들어간다", () => {
    const pool = buildPool(cfg({ job: "바리스타" }), QUESTION_BANK, [...QUESTION_PACKS, customPack]);
    expect(pool.filter((q) => q.packId === "custom-cafe")).toHaveLength(2);
    expect(pool.find((q) => q.id === "custom-cafe-q1")?.packCustom).toBe(true);
  });
});

describe("질문 세트 생성에서 질문 팩 활용", () => {
  it("용접 직업 세트에는 용접 팩 문항이 포함되고 packId·packLabel이 붙는다", () => {
    let found = false;
    for (let v = 0; v < 10; v++) {
      const set = generateQuestionSet(cfg({ variant: v }));
      expect(set).toHaveLength(10);
      const packQs = set.filter((q) => q.packId === "welding");
      if (packQs.length > 0) {
        found = true;
        for (const q of packQs) {
          expect(q.packLabel).toBe("용접");
          expect(q.source).toBe("bank");
          expect(q.bankQuestionId).toMatch(/^welding-/);
        }
      }
    }
    expect(found).toBe(true);
  });

  it("대입 유형 세트에는 대입 전형 팩 문항이 섞일 수 있다", () => {
    let packCount = 0;
    for (let v = 0; v < 12; v++) {
      const set = generateQuestionSet(cfg({ interviewType: "college", job: "간호학", questionCount: 10, variant: v }));
      expect(set).toHaveLength(10);
      packCount += set.filter((q) => q.packId?.startsWith("college-")).length;
    }
    expect(packCount).toBeGreaterThan(0);
  });

  it("일반 직업(간호사) 세트에는 팩 문항이 섞이지 않는다 (대입 유형 제외)", () => {
    for (let v = 0; v < 6; v++) {
      const set = generateQuestionSet(cfg({ job: "간호사", variant: v }));
      expect(set.some((q) => q.packId)).toBe(false);
    }
  });

  it("사용자 질문 팩을 넘기면 해당 직업 세트에 포함된다", () => {
    let found = false;
    for (let v = 0; v < 8; v++) {
      const set = generateQuestionSet(
        cfg({ job: "바리스타", variant: v }),
        QUESTION_BANK,
        0,
        [...QUESTION_PACKS, customPack],
      );
      if (set.some((q) => q.packId === "custom-cafe")) found = true;
    }
    expect(found).toBe(true);
  });

  it("교체 후보에도 같은 직업의 질문 팩 문항이 포함될 수 있다", () => {
    const c = cfg();
    const set = generateQuestionSet(c);
    const exp = set.find((q) => q.category === "experience")!;
    const candidates = getReplacementCandidates(c, QUESTION_BANK, exp, set.map((q) => q.text), 0, 5, QUESTION_PACKS);
    expect(candidates.length).toBeGreaterThan(0);
    for (const cand of candidates) {
      expect(cand.category).toBe("experience");
    }
  });

  it("기본 질문 팩 전체가 검증을 통과하고 packQuestionsAsBank로 펼쳐진다", () => {
    expect(validateQuestionPacks(QUESTION_PACKS)).toEqual([]);
    expect(packQuestionsAsBank(QUESTION_PACKS).every((q) => q.packId && q.packLabel)).toBe(true);
  });
});
