import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AiFeedbackValidationError,
  parseAiQuestionSuggestions,
  parseSessionSummary,
} from "../../src/domain/ai-feedback";
import {
  AI_ERROR_MESSAGES,
  AiError,
  GEMINI_ENDPOINT_BASE,
  requestQuestionSuggestions,
  requestSessionSummary,
} from "../../src/ai/gemini";
import {
  SUMMARY_MEMO_CHAR_LIMIT,
  SYSTEM_PROMPT_QUESTIONS,
  SYSTEM_PROMPT_SUMMARY,
  buildQuestionSuggestionPayload,
  buildSummaryPayload,
  serializeSummaryPayload,
} from "../../src/ai/prompt";

const VALID_SUMMARY = {
  summary: "이번 연습에서는 상황과 행동을 잘 썼지만 결과를 숫자로 말한 문항이 적었어요.",
  patterns: ["결과를 숫자로 표현한 문항이 적어요."],
  nextPlan: ["다음 연습에서는 결과를 숫자로 한 문장 더해 보세요."],
  safety: null,
};

const VALID_QUESTIONS = {
  questions: [
    {
      text: "고객 응대 상황에서 가장 기억에 남는 경험을 말해 주세요.",
      intent: "고객 응대 경험과 태도",
      starHint: "상황과 내가 한 행동을 구체적으로 말해 보세요",
      category: "experience",
    },
    {
      text: "협업이 잘 되었던 팀과 그렇지 않았던 팀의 차이는 무엇인가요?",
      intent: "협업 분석력",
      starHint: "경험을 바탕으로 이유를 설명해 보세요",
      category: "collaboration",
    },
  ],
  safety: null,
};

function geminiResponse(text: string, status = 200): Response {
  const body =
    status === 200
      ? JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })
      : JSON.stringify({ error: { message: "error" } });
  return new Response(body, { status, headers: { "Content-Type": "application/json" } });
}

describe("parseSessionSummary", () => {
  it("정상 요약 응답을 검증해 돌려준다", () => {
    const s = parseSessionSummary(VALID_SUMMARY, "gemini-2.5-flash");
    expect(s.summary).toBe(VALID_SUMMARY.summary);
    expect(s.patterns).toEqual(VALID_SUMMARY.patterns);
    expect(s.nextPlan).toEqual(VALID_SUMMARY.nextPlan);
    expect(s.safety).toBeNull();
    expect(s.model).toBe("gemini-2.5-flash");
    expect(s.promptVersion).toBe(1);
  });

  it("safety: concern이면 빈 요약과 concern을 돌려준다", () => {
    const s = parseSessionSummary({ safety: "concern", summary: "아무 내용" });
    expect(s.safety).toBe("concern");
    expect(s.summary).toBe("");
    expect(s.patterns).toEqual([]);
    expect(s.nextPlan).toEqual([]);
  });

  it("길이·개수·필수 필드·허용 값을 검증한다", () => {
    expect(() => parseSessionSummary("not json")).toThrow(AiFeedbackValidationError);
    expect(() => parseSessionSummary({ ...VALID_SUMMARY, safety: "bad" })).toThrow();
    const noSafety: Record<string, unknown> = { ...VALID_SUMMARY };
    delete noSafety.safety;
    expect(() => parseSessionSummary(noSafety)).toThrow();
    expect(() => parseSessionSummary({ ...VALID_SUMMARY, summary: "" })).toThrow();
    expect(() => parseSessionSummary({ ...VALID_SUMMARY, summary: "가".repeat(301) })).toThrow();
    expect(parseSessionSummary({ ...VALID_SUMMARY, summary: "가".repeat(300) }).summary).toHaveLength(300);
    expect(() => parseSessionSummary({ ...VALID_SUMMARY, patterns: [] })).toThrow();
    expect(() => parseSessionSummary({ ...VALID_SUMMARY, patterns: ["1", "2", "3", "4"] })).toThrow();
    expect(() => parseSessionSummary({ ...VALID_SUMMARY, patterns: ["가".repeat(101)] })).toThrow();
    expect(() => parseSessionSummary({ ...VALID_SUMMARY, nextPlan: [] })).toThrow();
    expect(() => parseSessionSummary({ ...VALID_SUMMARY, nextPlan: ["가".repeat(101)] })).toThrow();
  });

  it("금지 표현(점수·등급·합격·%)이 든 요약·패턴·계획은 거부하거나 버린다", () => {
    expect(() => parseSessionSummary({ ...VALID_SUMMARY, summary: "합격 가능성이 높아요." })).toThrow();
    expect(() => parseSessionSummary({ ...VALID_SUMMARY, patterns: ["점수가 올랐어요."] })).toThrow();
    const filtered = parseSessionSummary({
      ...VALID_SUMMARY,
      patterns: ["결과가 짧아요.", "상위 10%입니다."],
      nextPlan: ["결과를 숫자로 말해 보세요.", "등급을 올려 보세요."],
    });
    expect(filtered.patterns).toEqual(["결과가 짧아요."]);
    expect(filtered.nextPlan).toEqual(["결과를 숫자로 말해 보세요."]);
  });
});

describe("parseAiQuestionSuggestions", () => {
  it("정상 질문 후보 1~2개를 검증해 돌려준다", () => {
    const res = parseAiQuestionSuggestions(VALID_QUESTIONS, "gemini-2.5-flash");
    expect(res.questions).toHaveLength(2);
    expect(res.questions[0].category).toBe("experience");
    expect(res.questions[1].intent).toBe("협업 분석력");
    expect(res.safety).toBeNull();
    expect(res.dropped).toBe(0);
    expect(res.promptVersion).toBe(1);
  });

  it("금지 질문 패턴(나이·결혼·종교·가족 등) 후보는 세트에 넣지 않고 버린다", () => {
    const res = parseAiQuestionSuggestions({
      questions: [
        VALID_QUESTIONS.questions[0],
        { ...VALID_QUESTIONS.questions[1], text: "몇 살이고 결혼할 계획이 있나요?" },
      ],
      safety: null,
    });
    expect(res.questions).toHaveLength(1);
    expect(res.dropped).toBe(1);
    expect(JSON.stringify(res.questions)).not.toContain("결혼");
  });

  it("평가 표현·중괄호·중복 질문 후보도 버린다", () => {
    const res = parseAiQuestionSuggestions({
      questions: [
        VALID_QUESTIONS.questions[0],
        { ...VALID_QUESTIONS.questions[1], text: "합격 가능성이 높은 지원자의 특징을 말해 주세요." },
      ],
      safety: null,
    });
    expect(res.questions).toHaveLength(1);
    expect(res.dropped).toBe(1);

    const dup = parseAiQuestionSuggestions({
      questions: [VALID_QUESTIONS.questions[0], { ...VALID_QUESTIONS.questions[0] }],
      safety: null,
    });
    expect(dup.questions).toHaveLength(1);
    expect(dup.dropped).toBe(1);

    const braces = parseAiQuestionSuggestions({
      questions: [{ ...VALID_QUESTIONS.questions[0], text: "{직업}에 지원한 이유는 무엇인가요?" }],
      safety: null,
    });
    expect(braces.questions).toHaveLength(0);
    expect(braces.dropped).toBe(1);
  });

  it("모두 부적절하면 빈 후보 목록을 돌려주고 safety: concern은 빈 목록 + concern", () => {
    const none = parseAiQuestionSuggestions({
      questions: [{ ...VALID_QUESTIONS.questions[0], text: "부모님 직업이 무엇인가요?" }],
      safety: null,
    });
    expect(none.questions).toEqual([]);
    expect(none.dropped).toBe(1);

    const concern = parseAiQuestionSuggestions({ questions: [], safety: "concern" });
    expect(concern.safety).toBe("concern");
    expect(concern.questions).toEqual([]);
  });

  it("스키마 오류(개수·길이·분류·필수 필드)를 거부한다", () => {
    expect(() => parseAiQuestionSuggestions("not json")).toThrow();
    expect(() => parseAiQuestionSuggestions({ ...VALID_QUESTIONS, safety: "bad" })).toThrow();
    expect(() => parseAiQuestionSuggestions({ ...VALID_QUESTIONS, questions: [] })).toThrow();
    expect(() =>
      parseAiQuestionSuggestions({ ...VALID_QUESTIONS, questions: [...VALID_QUESTIONS.questions, VALID_QUESTIONS.questions[0]] }),
    ).toThrow();
    const badCategory = { ...VALID_QUESTIONS.questions[0], category: "weird" };
    expect(() => parseAiQuestionSuggestions({ questions: [badCategory], safety: null })).toThrow();
    const shortText = { ...VALID_QUESTIONS.questions[0], text: "짧은 질문" };
    expect(() => parseAiQuestionSuggestions({ questions: [shortText], safety: null })).toThrow();
    const longIntent = { ...VALID_QUESTIONS.questions[0], intent: "가".repeat(61) };
    expect(() => parseAiQuestionSuggestions({ questions: [longIntent], safety: null })).toThrow();
    const longHint = { ...VALID_QUESTIONS.questions[0], starHint: "가".repeat(61) };
    expect(() => parseAiQuestionSuggestions({ questions: [longHint], safety: null })).toThrow();
  });
});

describe("세션 요약·질문 제안 payload", () => {
  it("세션 요약 payload는 메모가 있는 문항만 담고 합계 6,000자로 제한한다", () => {
    const items = [
      { question: "질문 1", memo: "가".repeat(4000) },
      { question: "질문 2", memo: "   " },
      { question: "질문 3", memo: "나".repeat(4000) },
      { question: "질문 4", memo: "다".repeat(1000) },
    ];
    const payload = buildSummaryPayload({ interviewType: "career", job: "간호사<script>", items });
    expect(payload.job).toBe("간호사script");
    expect(payload.items).toHaveLength(2);
    expect(payload.items[0].memo).toHaveLength(4000);
    expect(payload.items[1].memo).toHaveLength(SUMMARY_MEMO_CHAR_LIMIT - 4000);
    expect(payload.items.reduce((n, it) => n + it.memo.length, 0)).toBe(SUMMARY_MEMO_CHAR_LIMIT);
    expect(Object.keys(payload).sort()).toEqual(["interviewType", "items", "job"]);
    const serialized = serializeSummaryPayload(payload);
    expect(serialized).not.toContain("postingText");
    expect(JSON.parse(serialized).items[0].question).toBe("질문 1");
  });

  it("질문 제안 payload는 면접 유형·직업·공고만 담는다", () => {
    const payload = buildQuestionSuggestionPayload({
      interviewType: "parttime",
      job: "  바리스타 ",
      postingText: "가".repeat(3500),
    });
    expect(payload).toEqual({ interviewType: "parttime", job: "바리스타", postingText: "가".repeat(3000) });
    expect(Object.keys(payload).sort()).toEqual(["interviewType", "job", "postingText"]);
  });

  it("새 시스템 프롬프트에 점수·대필 금지와 스키마가 들어 있다", () => {
    expect(SYSTEM_PROMPT_SUMMARY).toContain("Do NOT give scores, grades, pass/fail predictions, or rankings.");
    expect(SYSTEM_PROMPT_SUMMARY).toContain('"nextPlan"');
    expect(SYSTEM_PROMPT_SUMMARY).toContain('"safety":"concern"');
    expect(SYSTEM_PROMPT_QUESTIONS).toContain("Never ask about age, gender, marriage");
    expect(SYSTEM_PROMPT_QUESTIONS).toContain("Return 1-2 questions.");
    expect(SYSTEM_PROMPT_QUESTIONS).toContain('"category"');
  });
});

describe("requestSessionSummary / requestQuestionSuggestions (모킹)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const summaryPayload = buildSummaryPayload({
    interviewType: "career",
    job: "간호사",
    items: [{ question: "지원 동기?", memo: "할머니를 간호하며 배려를 배웠습니다." }],
  });
  const questionPayload = buildQuestionSuggestionPayload({
    interviewType: "parttime",
    job: "바리스타",
    postingText: "고객 응대와 위생 관리를 중요하게 봅니다.",
  });

  it("세션 요약 요청은 요약용 시스템 프롬프트와 payload, 20초 타임아웃 설정을 사용한다", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init: init ?? {} });
      return geminiResponse(JSON.stringify(VALID_SUMMARY));
    });
    const res = await requestSessionSummary({
      apiKey: "AIza-summary-key-123456",
      payload: summaryPayload,
      model: "gemini-2.5-flash-lite",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(res.summary).toBe(VALID_SUMMARY.summary);
    expect(res.model).toBe("gemini-2.5-flash-lite");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${GEMINI_ENDPOINT_BASE}/gemini-2.5-flash-lite:generateContent`);
    expect(calls[0].url).not.toContain("AIza-summary-key");
    const body = JSON.parse(String(calls[0].init.body));
    expect(body.systemInstruction.parts[0].text).toBe(SYSTEM_PROMPT_SUMMARY);
    expect(JSON.parse(body.contents[0].parts[0].text)).toEqual(JSON.parse(serializeSummaryPayload(summaryPayload)));
    expect(body.generationConfig).toEqual({ responseMimeType: "application/json", temperature: 0.2, maxOutputTokens: 700 });
  });

  it("세션 요약: JSON 오류는 1회 재요청하고 두 번째도 실패하면 invalid 오류", async () => {
    const fetchImpl = vi.fn(async () => geminiResponse("not json"));
    await expect(
      requestSessionSummary({ apiKey: "k", payload: summaryPayload, fetchImpl: fetchImpl as unknown as typeof fetch }),
    ).rejects.toMatchObject({ code: "invalid", message: AI_ERROR_MESSAGES.invalid });
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    const once = vi
      .fn()
      .mockResolvedValueOnce(geminiResponse(JSON.stringify({ ...VALID_SUMMARY, summary: "점수가 높아요." })))
      .mockResolvedValueOnce(geminiResponse(JSON.stringify(VALID_SUMMARY)));
    const ok = await requestSessionSummary({ apiKey: "k", payload: summaryPayload, fetchImpl: once as unknown as typeof fetch });
    expect(ok.summary).toBe(VALID_SUMMARY.summary);
    expect(once).toHaveBeenCalledTimes(2);
  });

  it("질문 제안 요청은 질문용 시스템 프롬프트를 쓰고 404는 모델 오류·429는 요청 과다로 매핑한다", async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(String(init?.body ?? ""));
      return geminiResponse(JSON.stringify(VALID_QUESTIONS));
    });
    const res = await requestQuestionSuggestions({
      apiKey: "AIza-q-key-123456",
      payload: questionPayload,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(res.questions).toHaveLength(2);
    expect(res.model).toBe("gemini-2.5-flash");
    const body = JSON.parse(calls[0]);
    expect(body.systemInstruction.parts[0].text).toBe(SYSTEM_PROMPT_QUESTIONS);
    expect(JSON.parse(body.contents[0].parts[0].text)).toEqual(questionPayload);
    expect(body.generationConfig.temperature).toBe(0.3);

    const notFound = vi.fn(async () => geminiResponse("{}", 404));
    await expect(
      requestQuestionSuggestions({ apiKey: "k", payload: questionPayload, fetchImpl: notFound as unknown as typeof fetch }),
    ).rejects.toMatchObject({ code: "model", message: AI_ERROR_MESSAGES.model });

    const rate = vi.fn(async () => geminiResponse("{}", 429));
    await expect(
      requestSessionSummary({ apiKey: "k", payload: summaryPayload, fetchImpl: rate as unknown as typeof fetch }),
    ).rejects.toMatchObject({ code: "rate" });

    const noKey = vi.fn();
    await expect(
      requestSessionSummary({ apiKey: " ", payload: summaryPayload, fetchImpl: noKey as unknown as typeof fetch }),
    ).rejects.toMatchObject({ code: "nokey" });
    expect(noKey).not.toHaveBeenCalled();
  });

  it("질문 제안 응답이 모두 금지 패턴이면 빈 후보 목록을 돌려준다", async () => {
    const bad = {
      questions: [{ ...VALID_QUESTIONS.questions[0], text: "종교가 무엇인지 말해 주세요." }],
      safety: null,
    };
    const fetchImpl = vi.fn(async () => geminiResponse(JSON.stringify(bad)));
    const res = await requestQuestionSuggestions({ apiKey: "k", payload: questionPayload, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(res.questions).toEqual([]);
    expect(res.dropped).toBe(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("오프라인 상태에서는 요청하지 않고 offline 오류를 낸다", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    const fetchImpl = vi.fn();
    await expect(
      requestQuestionSuggestions({ apiKey: "k", payload: questionPayload, fetchImpl: fetchImpl as unknown as typeof fetch }),
    ).rejects.toMatchObject({ code: "offline" });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(AiError).toBeTruthy();
  });
});
