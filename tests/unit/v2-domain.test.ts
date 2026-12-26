import { describe, expect, it } from "vitest";
import {
  EXPORT_FORMAT,
  EXPORT_VERSION,
  buildExportData,
  exportFileName,
  mergeImportedSessions,
  sanitizeSessionForExport,
  validateImportData,
} from "../../src/domain/export-import";
import { migrateSession } from "../../src/domain/migrations";
import { createConcernFeedback, detectCrisis } from "../../src/domain/safety";
import {
  composeStructuredMemo,
  emptyStarMemo,
  parseStructuredMemo,
} from "../../src/domain/star-memo";
import {
  CUSTOM_PACK_FORMAT,
  SAMPLE_CUSTOM_PACK,
  parseCustomPacksFile,
  serializeCustomPacks,
} from "../../src/domain/custom-packs";
import { getState } from "../../src/app/store";
import { createSession } from "../../src/app/session-service";
import { QUESTION_PACKS } from "../../src/data/packs";
import { ALL_BANK_QUESTIONS } from "../../src/domain/questions";
import type { PracticeSession, SessionQuestion } from "../../src/domain/types";

function sampleQuestion(id: string, text = "간호사에 지원한 이유는 무엇인가요?"): SessionQuestion {
  return {
    id,
    source: "bank",
    bankQuestionId: "common-mot-01",
    category: "motivation",
    text,
    intent: "지원 동기와 직무 이해",
    starHint: "지원 계기와 나의 경험을 연결해 보세요",
    tags: ["전문성"],
    jobFamily: "healthcare",
  };
}

function sampleSession(overrides: Partial<PracticeSession> = {}): PracticeSession {
  const created = createSession(
    {
      interviewType: "career",
      job: "간호사",
      postingText: "공개 공고 원문 — 저장되면 안 됨",
      postingPublicConfirmed: true,
      competencies: ["배려"],
      answerSec: 60,
      prepSec: 15,
      questionCount: 5,
      mockInterviewer: true,
      tts: true,
      chime: true,
      variant: 3,
    },
    [sampleQuestion("q1")],
  );
  return { ...created, ...overrides };
}

describe("위기 표현 로컬 감지", () => {
  it("자해·폭력·학대·위기 표현을 감지한다", () => {
    expect(detectCrisis("요즘 죽고 싶다는 생각이 들어요")).toBe(true);
    expect(detectCrisis("자해를 한 적이 있어요")).toBe(true);
    expect(detectCrisis("친구가 나를 때렸어요")).toBe(true);
    expect(detectCrisis("가정폭력을 겪고 있어요")).toBe(true);
    expect(detectCrisis("학교에서 왕따를 당하고 있어요")).toBe(true);
    expect(detectCrisis("집을 나가고 싶어요")).toBe(true);
  });

  it("일반적인 면접 메모는 위기로 오탐하지 않는다", () => {
    expect(detectCrisis("")).toBe(false);
    expect(detectCrisis("중학교 때 아픈 할머니를 간호하며 배려를 배웠습니다. 결과적으로 3개월 만에 나아졌어요.")).toBe(false);
    expect(detectCrisis("팀 프로젝트에서 갈등을 해결한 경험을 말했습니다.")).toBe(false);
    expect(detectCrisis("실패가 두려웠지만 도전해서 성장했습니다.")).toBe(false);
  });

  it("로컬 위기 피드백은 빈 내용과 concern, local-safety 모델을 갖는다", () => {
    const fb = createConcernFeedback();
    expect(fb.safety).toBe("concern");
    expect(fb.model).toBe("local-safety");
    expect(fb.strengths).toEqual([]);
    expect(fb.improvements).toEqual([]);
    expect(fb.followUpQuestion).toBe("");
    expect(fb.promptVersion).toBe(1);
  });
});

describe("STAR 구조화 메모", () => {
  it("4칸을 라벨 형식으로 합치고 다시 나눈다", () => {
    const fields = { s: "할머니가 입원했을 때", t: "매일 돌봄이 필요했다", a: "3개월간 1시간씩 도왔다", r: "10분 더 걸을 수 있었다" };
    const composed = composeStructuredMemo(fields);
    expect(composed).toBe(
      "[상황] 할머니가 입원했을 때\n[과제] 매일 돌봄이 필요했다\n[행동] 3개월간 1시간씩 도왔다\n[결과] 10분 더 걸을 수 있었다",
    );
    expect(parseStructuredMemo(composed)).toEqual(fields);
  });

  it("빈 칸은 빼고 합친다", () => {
    const composed = composeStructuredMemo({ ...emptyStarMemo(), s: "상황 설명", r: "결과 설명" });
    expect(composed).toBe("[상황] 상황 설명\n[결과] 결과 설명");
  });

  it("라벨이 없는 기존 메모는 상황 칸에 그대로 둔다", () => {
    const parsed = parseStructuredMemo("기존에 쓴 한 줄 메모입니다.");
    expect(parsed).toEqual({ s: "기존에 쓴 한 줄 메모입니다.", t: "", a: "", r: "" });
  });

  it("여러 줄 내용과 라벨 앞의 글도 잃지 않는다", () => {
    const memo = "앞에 적은 메모\n[상황] 첫 줄\n둘째 줄\n[행동] 행동 설명";
    const parsed = parseStructuredMemo(memo);
    expect(parsed.s).toContain("첫 줄");
    expect(parsed.s).toContain("둘째 줄");
    expect(parsed.a).toBe("행동 설명");
    expect(parsed.t).toBe("");
  });

  it("합친 결과는 1,000자를 넘지 않는다", () => {
    const composed = composeStructuredMemo({ s: "가".repeat(600), t: "나".repeat(600), a: "", r: "" });
    expect(composed.length).toBe(1000);
  });
});

describe("세션 마이그레이션(normalizeSession)", () => {
  it("새 선택 필드가 없는 v1 세션에 기본값을 채운다", () => {
    const raw = {
      id: "old-session",
      createdAt: 1000,
      config: { interviewType: "career", job: "간호사", postingText: "원문", postingPublicConfirmed: true },
      questions: [
        { id: "q1", category: "motivation", text: "질문입니다?", intent: "의도", starHint: "힌트", source: "bank", tags: ["배려"], jobFamily: "healthcare" },
      ],
      runs: [{ questionId: "q1", answerMemo: "메모", star: { s: true }, answered: true, answerElapsedSec: 40 }],
      nextGoals: [{ text: "목표 하나", fromAi: true }],
      completed: true,
      contentVersion: 1,
    };
    const s = migrateSession(raw)!;
    expect(s).not.toBeNull();
    expect(s.contentVersion).toBe(1);
    expect(s.config.postingText).toBe("");
    expect(s.config.pairMode).toBe(false);
    expect(s.config.answerSec).toBe(60);
    expect(s.config.prepSec).toBe(15);
    expect(s.config.questionCount).toBe(8);
    expect(s.runs[0].star).toEqual({ s: true, t: false, a: false, r: false });
    expect(s.runs[0].answerElapsedSec).toBe(40);
    expect(s.focusGoals).toBeUndefined();
    expect(s.aiSummary).toBeUndefined();
    expect(s.questions[0].packId).toBeUndefined();
    expect(s.questions[0].aiSuggested).toBeUndefined();
  });

  it("새 필드(pairMode·focusGoals·aiSummary·packId·aiSuggested)를 보존한다", () => {
    const raw = {
      ...sampleSession(),
      config: { ...sampleSession().config, pairMode: true },
      focusGoals: [{ text: "결과를 숫자로 말하기", fromAi: true, selfCheck: "done" }, { text: "  ", fromAi: false, selfCheck: null }],
      aiSummary: {
        summary: "이번 연습 요약",
        patterns: ["결과가 짧아요"],
        nextPlan: ["결과를 숫자로 말하기"],
        safety: null,
        model: "gemini-2.5-flash",
        promptVersion: 1,
        createdAt: 123,
      },
    };
    const s = migrateSession(raw)!;
    expect(s.config.pairMode).toBe(true);
    expect(s.focusGoals).toEqual([{ text: "결과를 숫자로 말하기", fromAi: true, selfCheck: "done" }]);
    expect(s.aiSummary?.summary).toBe("이번 연습 요약");
    expect(s.questions[0].id).toBe("q1");
  });

  it("최소 조건을 못 채우거나 잘못된 세션은 null을 돌려준다", () => {
    expect(migrateSession(null)).toBeNull();
    expect(migrateSession({})).toBeNull();
    expect(migrateSession({ id: "x", createdAt: 1, questions: [] })).toBeNull();
    expect(migrateSession({ id: "x", createdAt: "어제", questions: [sampleQuestion("q1")] })).toBeNull();
    const withBadQuestion = migrateSession({ id: "x", createdAt: 1, questions: [{ id: "q", category: "weird", text: "질문" }, sampleQuestion("q2")] });
    expect(withBadQuestion?.questions).toHaveLength(1);
  });

  it("문항과 런의 개수가 다르면 빈 런으로 채우고, 중복 문항 id는 바꾼다", () => {
    const s = migrateSession({
      id: "x",
      createdAt: 1,
      questions: [sampleQuestion("dup"), sampleQuestion("dup", "두 번째 질문입니다?")],
      runs: [],
      completed: false,
    })!;
    expect(s.questions.map((q) => q.id)).toEqual(["dup", "dup-1"]);
    expect(s.runs).toHaveLength(2);
    expect(s.runs.every((r) => r.answered === false && r.answerMemo === "")).toBe(true);
  });

  it("currentIndex는 문항 범위로 제한한다", () => {
    const s = migrateSession({ ...sampleSession(), currentIndex: 99 })!;
    expect(s.currentIndex).toBe(0);
  });
});

describe("연습 기록 JSON 내보내기/가져오기", () => {
  it("내보내기에는 완료 세션만 담고 초안·공고 원문·currentIndex·키·녹음을 뺀다", () => {
    const done = sampleSession({ id: "done-1", createdAt: 2000, completed: true, currentIndex: 0 });
    const draft = sampleSession({ id: "draft-1", createdAt: 3000, completed: false });
    const data = buildExportData([done, draft], 9999);
    expect(data.format).toBe(EXPORT_FORMAT);
    expect(data.version).toBe(EXPORT_VERSION);
    expect(data.exportedAt).toBe(9999);
    expect(data.promptsVersion).toBe(1);
    expect(data.sessions.map((s) => s.id)).toEqual(["done-1"]);
    const json = JSON.stringify(data);
    expect(json).not.toContain("공개 공고 원문");
    expect(json).not.toContain("postingText");
    expect(json).not.toContain("currentIndex");
    expect(json).not.toContain("apiKey");
    expect(json).not.toContain("blob");
    expect(json).not.toContain("recording");
    // 공고 관련 필드는 내보내기 설정에서 아예 빠진다
    expect("postingPublicConfirmed" in data.sessions[0].config).toBe(false);
    expect("postingText" in data.sessions[0].config).toBe(false);
    expect(exportFileName(new Date(2026, 11, 26).getTime())).toBe("mock-interview-coach-20261226.json");
  });

  it("sanitizeSessionForExport는 잘못된 세션에 오류를 낸다", () => {
    expect(() => sanitizeSessionForExport({} as PracticeSession)).toThrow();
  });

  it("가져오기 데이터 형식·버전·스키마를 검증하고 초안은 건너뛴다", () => {
    const done = sampleSession({ id: "done-1", completed: true });
    const draft = sampleSession({ id: "draft-1", completed: false });
    const ok = validateImportData({ format: EXPORT_FORMAT, version: 1, sessions: [done, draft] });
    expect(ok.ok).toBe(true);
    expect(ok.sessions.map((s) => s.id)).toEqual(["done-1"]);
    expect(ok.skippedDrafts).toBe(1);

    expect(validateImportData(null).ok).toBe(false);
    expect(validateImportData({ format: "other", version: 1, sessions: [] }).ok).toBe(false);
    expect(validateImportData({ format: EXPORT_FORMAT, version: 2, sessions: [] }).ok).toBe(false);
    expect(validateImportData({ format: EXPORT_FORMAT, version: 1, sessions: "x" }).ok).toBe(false);
    const badSession = validateImportData({ format: EXPORT_FORMAT, version: 1, sessions: [{ id: "bad" }] });
    expect(badSession.ok).toBe(false);
    expect(badSession.errors[0]).toContain("형식이 올바르지 않아요");
    const dup = validateImportData({ format: EXPORT_FORMAT, version: 1, sessions: [done, { ...done }] });
    expect(dup.ok).toBe(false);
    expect(dup.errors.join(" ")).toContain("중복");
  });

  it("병합은 중복 id를 건너뛰고 최신 20개만 남기며 넘치는 기록을 알려 준다", () => {
    const existing = Array.from({ length: 19 }, (_, i) => sampleSession({ id: `ex-${i}`, createdAt: 1000 + i * 10 }));
    const importedNew = [sampleSession({ id: "new-1", createdAt: 5000 }), sampleSession({ id: "new-2", createdAt: 10 })];
    const importedDup = [sampleSession({ id: "ex-0", createdAt: 1000 })];
    const res = mergeImportedSessions(existing, [...importedNew, ...importedDup]);
    expect(res.added).toBe(2);
    expect(res.duplicates).toBe(1);
    expect(res.overflow).toBe(1);
    expect(res.kept).toHaveLength(20);
    expect(res.kept[0].id).toBe("new-1");
    // 가장 오래된 기록(new-2, createdAt 10)이 trimmed로 밀린다
    expect(res.trimmed.map((s) => s.id)).toEqual(["new-2"]);
    expect(res.kept.map((s) => s.id)).not.toContain("new-2");
  });

  it("가져온 기록이 모두 중복이면 added=0", () => {
    const existing = [sampleSession({ id: "a", createdAt: 1 })];
    const res = mergeImportedSessions(existing, [sampleSession({ id: "a", createdAt: 1 })]);
    expect(res.added).toBe(0);
    expect(res.duplicates).toBe(1);
    expect(res.overflow).toBe(0);
  });
});

describe("교사 제작 질문 팩 가져오기/내보내기", () => {
  const existingPackIds = new Set<string>([...QUESTION_PACKS.map((p) => p.id), "my-pack"]);
  const existingQuestionIds = new Set<string>(ALL_BANK_QUESTIONS.map((q) => q.id));

  const validPack = {
    format: CUSTOM_PACK_FORMAT,
    version: 1,
    id: "my-pack-2",
    kind: "vocational",
    label: "카페 서비스",
    description: "교사가 만든 질문 팩",
    keywords: ["카페", "바리스타"],
    questions: [
      {
        id: "my-pack-2-q1",
        category: "experience",
        template: "{직업}으로 일하며 손님의 요청을 해결한 경험을 말해 주세요.",
        intent: "고객 응대 경험",
        starHint: "요청과 해결 과정을 말해 보세요",
        competencies: ["소통"],
        fitTypes: ["career", "parttime"],
      },
      {
        category: "growth",
        template: "{직업}으로 일하며 가장 기억에 남고 싶은 순간은 언제인가요?",
        intent: "서비스 태도와 목표",
        starHint: "손님 입장에서 생각해 말해 보세요",
      },
    ],
  };

  it("검증을 통과한 질문 팩을 가져오고 id·기본값을 채운다", () => {
    const res = parseCustomPacksFile(validPack, existingPackIds, existingQuestionIds);
    expect(res.errors).toEqual([]);
    expect(res.packs).toHaveLength(1);
    const pack = res.packs[0];
    expect(pack.id).toBe("my-pack-2");
    expect(pack.custom).toBe(true);
    expect(pack.questions).toHaveLength(2);
    expect(pack.questions[0].competencies).toEqual(["소통"]);
    expect(pack.questions[1].id).toBe("my-pack-2-q2");
    // fitTypes를 생략하면 기본값(모든 면접 유형)을 채운다
    expect(pack.questions[1].fitTypes).toEqual(["career", "club", "college", "parttime", "custom"]);
  });

  it("양식 예시(SAMPLE_CUSTOM_PACK)는 그대로 가져올 수 있다", () => {
    const res = parseCustomPacksFile(SAMPLE_CUSTOM_PACK, existingPackIds, existingQuestionIds);
    expect(res.errors).toEqual([]);
    expect(res.packs[0].id).toBe("sample-cafe");
  });

  it("형식·버전·id 충돌·금지 질문·길이 초과·직무형 keywords 누락을 거부한다", () => {
    expect(parseCustomPacksFile({ ...validPack, format: "wrong" }, existingPackIds, existingQuestionIds).errors.length).toBeGreaterThan(0);
    expect(parseCustomPacksFile({ ...validPack, version: 2 }, existingPackIds, existingQuestionIds).errors.length).toBeGreaterThan(0);
    expect(parseCustomPacksFile({ ...validPack, id: "my-pack" }, existingPackIds, existingQuestionIds).errors.join(" ")).toContain("이미 있는 팩 id");
    expect(parseCustomPacksFile({ ...validPack, id: "welding" }, existingPackIds, existingQuestionIds).errors.join(" ")).toContain("이미 있는 팩 id");
    expect(parseCustomPacksFile({ ...validPack, id: "Bad Id" }, existingPackIds, existingQuestionIds).errors.length).toBeGreaterThan(0);
    expect(parseCustomPacksFile({ ...validPack, keywords: [] }, existingPackIds, existingQuestionIds).errors.join(" ")).toContain("keywords");
    expect(parseCustomPacksFile({ ...validPack, questions: [] }, existingPackIds, existingQuestionIds).errors.length).toBeGreaterThan(0);
    const forbidden = {
      ...validPack,
      questions: [{ ...validPack.questions[0], template: "몇 살이고 결혼할 계획이 있나요?" }],
    };
    expect(parseCustomPacksFile(forbidden, existingPackIds, existingQuestionIds).errors.join(" ")).toContain("금지 질문");
    const tooLong = {
      ...validPack,
      questions: [{ ...validPack.questions[0], template: "가".repeat(121) }],
    };
    expect(parseCustomPacksFile(tooLong, existingPackIds, existingQuestionIds).errors.join(" ")).toContain("길이");
    const dupQuestionId = {
      ...validPack,
      questions: [{ ...validPack.questions[0], id: "common-mot-01" }],
    };
    expect(parseCustomPacksFile(dupQuestionId, existingPackIds, existingQuestionIds).errors.join(" ")).toContain("이미 있는 문항 id");
    const unknownCategory = {
      ...validPack,
      questions: [{ ...validPack.questions[0], category: "weird" }],
    };
    expect(parseCustomPacksFile(unknownCategory, existingPackIds, existingQuestionIds).errors.length).toBeGreaterThan(0);
  });

  it("packs 배열 형식과 내보내기 직렬화를 지원한다", () => {
    const res = parseCustomPacksFile({ format: CUSTOM_PACK_FORMAT, version: 1, packs: [validPack] }, existingPackIds, existingQuestionIds);
    expect(res.errors).toEqual([]);
    expect(res.packs).toHaveLength(1);
    const json = serializeCustomPacks(res.packs);
    const parsed = JSON.parse(json);
    expect(parsed.format).toBe(CUSTOM_PACK_FORMAT);
    expect(parsed.packs[0].id).toBe("my-pack-2");
    // 다시 가져와도 통과한다
    const again = parseCustomPacksFile(parsed, existingPackIds, existingQuestionIds);
    expect(again.errors).toEqual([]);
  });

  it("교사 팩은 최대 30문항까지 허용한다", () => {
    const many = Array.from({ length: 31 }, (_, i) => ({
      category: "experience",
      template: `{직업}과 관련해 ${i + 1}번째 준비 경험을 말해 주세요.`,
      intent: "경험 확인",
      starHint: "구체적으로 말해 보세요",
    }));
    expect(parseCustomPacksFile({ ...validPack, questions: many }, existingPackIds, existingQuestionIds).errors.length).toBeGreaterThan(0);
  });
});

describe("store 초기 상태와 세션 생성 연결", () => {
  it("store는 v2에서 추가된 상태 필드를 기본값으로 갖는다", () => {
    const state = getState();
    expect(Array.isArray(state.pendingFocusGoals)).toBe(true);
    expect(state.cardsAutoLoadSet).toBe(false);
    expect(state.pendingAiQuestions).toBeNull();
  });

  it("createSession은 이어받은 목표를 focusGoals로 넣고 pairMode를 보존한다", () => {
    const s = createSession(
      {
        interviewType: "career",
        job: "간호사",
        postingText: "",
        postingPublicConfirmed: false,
        competencies: [],
        answerSec: 60,
        prepSec: 15,
        questionCount: 5,
        mockInterviewer: true,
        tts: true,
        chime: true,
        variant: 0,
        pairMode: true,
      },
      [sampleQuestion("q1")],
      [{ text: "결과를 숫자로 말하기", fromAi: true }],
    );
    expect(s.config.pairMode).toBe(true);
    expect(s.focusGoals).toEqual([{ text: "결과를 숫자로 말하기", fromAi: true, selfCheck: null }]);
  });
});
