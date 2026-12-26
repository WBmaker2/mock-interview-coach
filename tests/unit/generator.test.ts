import { describe, expect, it } from "vitest";
import {
  countByCategory,
  createSessionQuestionFromBank,
  extractPostingKeywords,
  fnv1a,
  generateQuestionSet,
  getReplacementCandidates,
  matchJobFamily,
  questionTextForBank,
  seededRng,
} from "../../src/domain/generator";
import { isForbiddenQuestion } from "../../src/data/forbidden-questions";
import { QUESTION_BANK, getBankQuestion } from "../../src/domain/questions";
import { normalizeForDedupe, sanitizeJob } from "../../src/domain/text";
import type { InterviewConfig, SessionQuestion } from "../../src/domain/types";

function makeConfig(overrides: Partial<InterviewConfig> = {}): InterviewConfig {
  return {
    interviewType: "career",
    job: "간호사",
    postingText: "",
    postingPublicConfirmed: false,
    competencies: ["배려", "전문성"],
    answerSec: 60,
    prepSec: 15,
    questionCount: 8,
    mockInterviewer: true,
    tts: true,
    chime: true,
    variant: 0,
    ...overrides,
  };
}

const POSTING_TEXT = `[공개 채용 공고] 보건·의료 분야 신입 간호사를 모집합니다.
담당 업무: 환자 돌봄, 고객 응대, 안전 수칙 준수, 문서 작성, 의료진과의 협업.
지원 자격: 간호학과 졸업 예정자. 협업과 고객 응대 역량을 중요하게 봅니다.
안전 교육 이수자 우대. 협업 정신이 있는 분.
연락처: recruit@example.com / 010-1234-5678`;

describe("해시·난수", () => {
  it("fnv1a는 결정적이고 32비트 범위이다", () => {
    expect(fnv1a("abc")).toBe(fnv1a("abc"));
    expect(fnv1a("abc")).not.toBe(fnv1a("abd"));
    expect(fnv1a("abc")).toBeGreaterThanOrEqual(0);
    expect(fnv1a("abc")).toBeLessThanOrEqual(0xffffffff);
  });

  it("seededRng는 같은 시드에 같은 수열을 만든다", () => {
    const a = seededRng(123);
    const b = seededRng(123);
    const seqA = [a(), a(), a()];
    const seqB = [b(), b(), b()];
    expect(seqA).toEqual(seqB);
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe("matchJobFamily", () => {
  it("직업 키워드로 직무군을 추정한다", () => {
    expect(matchJobFamily("간호사")).toBe("healthcare");
    expect(matchJobFamily("웹 개발자")).toBe("it");
    expect(matchJobFamily("초등교사")).toBe("education");
    expect(matchJobFamily("바리스타")).toBe("service");
    expect(matchJobFamily("공무원")).toBe("public");
    expect(matchJobFamily("환경 기사")).toBe("environment");
    expect(matchJobFamily("연구원")).toBe("research");
    expect(matchJobFamily("기계 설비 기술자")).toBe("engineering");
    expect(matchJobFamily("회계 사무원")).toBe("business");
    expect(matchJobFamily("유튜브 크리에이터")).toBe("media");
    expect(matchJobFamily("웹툰 작가")).toBe("art");
  });

  it("빈 값·0점·동점은 other", () => {
    expect(matchJobFamily("")).toBe("other");
    expect(matchJobFamily("   ")).toBe("other");
    expect(matchJobFamily("우주비행사")).toBe("other");
    // 간호(healthcare 2점) + 교사(education 2점) 동점 → other
    expect(matchJobFamily("간호 교사")).toBe("other");
  });

  it("대소문자·공백을 무시한다", () => {
    expect(matchJobFamily("IT 개발자")).toBe("it");
    expect(matchJobFamily("  웹   개발자 ")).toBe("it");
  });
});

describe("extractPostingKeywords", () => {
  it("빈 공고는 빈 배열", () => {
    expect(extractPostingKeywords("")).toEqual([]);
    expect(extractPostingKeywords("   ")).toEqual([]);
    expect(extractPostingKeywords("협업 안전", 0)).toEqual([]);
  });

  it("이메일·전화번호는 마스킹되고 키워드로 세지 않는다", () => {
    const text = "연락처 recruit@example.com 010-1234-5678 로 지원. 협업을 중시합니다.";
    const keywords = extractPostingKeywords(text, 2);
    expect(keywords).toEqual(["협업"]);
    expect(keywords.join(" ")).not.toMatch(/@|010/);
  });

  it("빈도 상위 2개를 돌려주고 고객 응대와 고객을 겹쳐 세지 않는다", () => {
    const keywords = extractPostingKeywords(POSTING_TEXT, 2);
    // 고객 응대 2회, 협업 3회 → 협업이 1위, 고객 응대가 2위 (고객은 중복 계산되지 않음)
    expect(keywords[0]).toBe("협업");
    expect(keywords).toContain("고객 응대");
    expect(keywords).not.toContain("고객");
  });

  it("대소문자와 띄어쓰기 차이를 흡수한다", () => {
    const lower = extractPostingKeywords("sns 운영과 sns운영, 데이터분석을 합니다. 데이터 분석 데이터 분석", 2);
    expect(lower[0]).toBe("데이터 분석");
    expect(lower).toContain("SNS 운영");
  });

  it("max로 개수를 제한한다", () => {
    expect(extractPostingKeywords(POSTING_TEXT, 1)).toHaveLength(1);
    expect(extractPostingKeywords(POSTING_TEXT, 5)).toHaveLength(5);
  });
});

describe("questionTextForBank", () => {
  const q = getBankQuestion("common-mot-01")!;
  const kwQ = getBankQuestion("common-exp-16")!;
  const compQ = getBankQuestion("common-exp-10")!;
  const familyQ = getBankQuestion("it-gro-01")!;

  it("직업이 있으면 직업을, 없으면 '지원 분야'를 넣는다", () => {
    expect(questionTextForBank(q, { job: "간호사", competencies: [] })).toBe(
      "간호사에 지원한 이유는 무엇인가요?",
    );
    expect(questionTextForBank(q, { job: "", competencies: [] })).toBe(
      "지원 분야에 지원한 이유는 무엇인가요?",
    );
  });

  it("키워드·역량·직무군 플레이스홀더를 치환한다", () => {
    expect(questionTextForBank(kwQ, { job: "간호사", competencies: [] }, "협업")).toContain("'협업'");
    expect(questionTextForBank(kwQ, { job: "간호사", competencies: [] })).toContain("'직무 핵심 역량'");
    expect(questionTextForBank(compQ, { job: "간호사", competencies: ["배려"] })).toContain("배려 역량");
    expect(questionTextForBank(compQ, { job: "간호사", competencies: [] })).toContain("역량 역량");
    expect(questionTextForBank(familyQ, { job: "웹 개발자", competencies: [] })).toContain("IT·소프트웨어");
  });

  it("제어문자·꺾쇠를 제거하고 120자를 넘지 않게 줄인다", () => {
    const cleaned = questionTextForBank(q, { job: "간호\u0000사<script>", competencies: [] });
    expect(cleaned).not.toMatch(/[\u0000<>]/);
    const longJob = "가".repeat(80);
    const text = questionTextForBank(
      { template: `{직업}${"나".repeat(110)}` },
      { job: longJob, competencies: [] },
    );
    expect(text.length).toBeLessThanOrEqual(120);
    expect(text.endsWith("…")).toBe(true);
  });

  it("sanitizeJob은 30자로 제한한다", () => {
    expect(sanitizeJob("  " + "가".repeat(50)).length).toBe(30);
  });
});

describe("generateQuestionSet", () => {
  it("5/8/10문항 분류 배분이 정확하다 (공고 없음)", () => {
    const expected = {
      5: { motivation: 1, experience: 2, collaboration: 1, growth: 1 },
      8: { motivation: 2, experience: 3, collaboration: 2, growth: 1 },
      10: { motivation: 2, experience: 4, collaboration: 2, growth: 2 },
    } as const;
    for (const count of [5, 8, 10] as const) {
      const set = generateQuestionSet(makeConfig({ questionCount: count }));
      expect(set).toHaveLength(count);
      expect(countByCategory(set)).toEqual(expected[count]);
    }
  });

  it("같은 입력·variant면 같은 질문 세트, variant를 바꾸면 달라진다", () => {
    const cfg = makeConfig();
    const a = generateQuestionSet(cfg);
    const b = generateQuestionSet(cfg);
    expect(a.map((q) => q.text)).toEqual(b.map((q) => q.text));
    expect(a.map((q) => q.id)).toEqual(b.map((q) => q.id));

    const baseSig = a.map((q) => q.text).join("|");
    const variants = new Set<string>();
    for (let v = 1; v <= 4; v++) {
      const other = generateQuestionSet({ ...cfg, variant: v });
      const sig = other.map((q) => q.text).join("|");
      // 같은 variant는 항상 같은 결과
      expect(generateQuestionSet({ ...cfg, variant: v }).map((q) => q.text).join("|")).toBe(sig);
      expect(sig).not.toBe(baseSig);
      variants.add(sig);
    }
    expect(variants.size).toBeGreaterThanOrEqual(2);
  });

  it("같은 입력에서 타이머 설정만 바꿔도 질문은 같다", () => {
    const a = generateQuestionSet(makeConfig({ answerSec: 30, prepSec: 0 }));
    const b = generateQuestionSet(makeConfig({ answerSec: 120, prepSec: 30 }));
    expect(a.map((q) => q.text)).toEqual(b.map((q) => q.text));
  });

  it("중복 문장이 없고 모든 문항이 치환·금지 패턴 검사를 통과한다", () => {
    for (const job of ["간호사", "웹 개발자", "초등교사", "바리스타", "", "우주비행사"]) {
      for (const count of [5, 8, 10] as const) {
        for (const type of ["career", "club", "college", "parttime", "custom"] as const) {
          const set = generateQuestionSet(
            makeConfig({ job, questionCount: count, interviewType: type, variant: count }),
          );
          expect(set).toHaveLength(count);
          const norms = set.map((q) => normalizeForDedupe(q.text));
          expect(new Set(norms).size).toBe(set.length);
          for (const q of set) {
            expect(q.text).not.toMatch(/\{[^}]*\}/);
            expect(q.text.length).toBeLessThanOrEqual(120);
            expect(q.intent.length).toBeGreaterThanOrEqual(5);
            expect(isForbiddenQuestion(q.text)).toBe(false);
          }
        }
      }
    }
  });

  it("직업에 맞는 직무군 문항이 포함된다", () => {
    const set = generateQuestionSet(makeConfig({ job: "간호사", questionCount: 10 }));
    expect(set.some((q) => q.bankQuestionId?.startsWith("healthcare-"))).toBe(true);
    expect(set.every((q) => q.jobFamily === "healthcare")).toBe(true);

    const otherSet = generateQuestionSet(makeConfig({ job: "우주비행사", questionCount: 10 }));
    expect(otherSet.some((q) => q.bankQuestionId?.startsWith("other-"))).toBe(false);
    expect(otherSet.every((q) => q.jobFamily === "other")).toBe(true);
  });

  it("역량·면접 유형 점수가 반영된다", () => {
    // 여러 variant에서 선택된 문항의 역량/유형 일치 비율이 높아야 한다.
    const cfg = makeConfig({ job: "", competencies: ["리더십", "소통", "책임감"], interviewType: "club", questionCount: 8 });
    let matched = 0;
    let total = 0;
    for (let v = 0; v < 12; v++) {
      const set = generateQuestionSet({ ...cfg, variant: v });
      for (const q of set) {
        const bank = getBankQuestion(q.bankQuestionId!)!;
        total += 1;
        if (bank.fitTypes.includes("club")) matched += 1;
      }
    }
    expect(matched / total).toBeGreaterThan(0.9);
  });

  it("공고를 확인하지 않으면 공고 키워드를 사용하지 않는다", () => {
    const withoutConfirm = generateQuestionSet(
      makeConfig({ postingText: POSTING_TEXT, postingPublicConfirmed: false }),
    );
    const noPosting = generateQuestionSet(makeConfig());
    expect(withoutConfirm.map((q) => q.text)).toEqual(noPosting.map((q) => q.text));
    expect(withoutConfirm.some((q) => q.source === "posting")).toBe(false);
    expect(withoutConfirm.some((q) => q.text.includes("협업") || q.text.includes("고객 응대"))).toBe(false);
  });

  it("공개 공고가 확인되면 키워드 질문 0~2개를 추가하고 총 문항 수를 유지한다", () => {
    for (const count of [5, 8, 10] as const) {
      const set = generateQuestionSet(
        makeConfig({ questionCount: count, postingText: POSTING_TEXT, postingPublicConfirmed: true }),
      );
      expect(set).toHaveLength(count);
      const posting = set.filter((q) => q.source === "posting");
      expect(posting).toHaveLength(2);
      expect(posting.map((q) => q.category)).toEqual(["experience", "growth"]);
      expect(posting[0].text).toContain("협업");
      expect(posting[1].text).toContain("고객 응대");
      // 공고 키워드 질문은 경험·성장 분류 맨 앞에 온다
      expect(set[0].category).toBe("motivation");
      const exp = set.filter((q) => q.category === "experience");
      expect(exp[0].source).toBe("posting");
    }
    // 분류 순서 정렬
    const order = ["motivation", "experience", "collaboration", "growth"];
    const set = generateQuestionSet(
      makeConfig({ questionCount: 10, postingText: POSTING_TEXT, postingPublicConfirmed: true }),
    );
    let last = 0;
    for (const q of set) {
      const idx = order.indexOf(q.category);
      expect(idx).toBeGreaterThanOrEqual(last);
      last = idx;
    }
  });

  it("공고에 키워드가 하나만 있으면 키워드 질문도 하나만 넣는다", () => {
    const set = generateQuestionSet(
      makeConfig({ questionCount: 8, postingText: "협업을 중요하게 생각합니다. 협업!", postingPublicConfirmed: true }),
    );
    expect(set).toHaveLength(8);
    expect(set.filter((q) => q.source === "posting")).toHaveLength(1);
    // 8문항 기본 경험 3(일반 2 + 공고 1), 성장 1 유지 — 총 문항 수와 분류 균형이 유지된다
    expect(countByCategory(set)).toEqual({ motivation: 2, experience: 3, collaboration: 2, growth: 1 });
  });

  it("시드 variant 인자로도 다른 조합을 만들 수 있다", () => {
    const cfg = makeConfig({ questionCount: 10 });
    const base = generateQuestionSet(cfg);
    const seeded = generateQuestionSet(cfg, QUESTION_BANK, 3);
    expect(seeded).toHaveLength(10);
    expect(seeded.map((q) => q.text).join("|")).not.toBe(base.map((q) => q.text).join("|"));
  });

  it("인스턴스 ID는 세션 안에서 고유하다", () => {
    const set = generateQuestionSet(makeConfig({ questionCount: 10, variant: 2 }));
    expect(new Set(set.map((q) => q.id)).size).toBe(10);
  });
});

describe("질문 교체 후보·은행 추가", () => {
  const cfg = makeConfig({ postingText: POSTING_TEXT, postingPublicConfirmed: true, questionCount: 8 });

  it("같은 분류 후보를 최대 5개 돌려주고 현재 문항·중복 문장은 제외한다", () => {
    const set = generateQuestionSet(cfg);
    const current = set.find((q) => q.category === "experience")!;
    const candidates = getReplacementCandidates(
      cfg,
      QUESTION_BANK,
      current,
      set.map((q) => q.text),
    );
    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates.length).toBeLessThanOrEqual(5);
    const used = new Set(set.map((q) => normalizeForDedupe(q.text)));
    for (const c of candidates) {
      expect(c.category).toBe("experience");
      expect(c.id).not.toBe(current.id);
      expect(used.has(normalizeForDedupe(c.text))).toBe(false);
      expect(c.tags.length).toBeLessThanOrEqual(3);
    }
    const defaultFive = getReplacementCandidates(cfg, QUESTION_BANK, current);
    expect(defaultFive).toHaveLength(5);
  });

  it("교체 후보는 결정적이다", () => {
    const current = generateQuestionSet(cfg)[1];
    const a = getReplacementCandidates(cfg, QUESTION_BANK, current, [], 0, 5).map((c) => c.text);
    const b = getReplacementCandidates(cfg, QUESTION_BANK, current, [], 0, 5).map((c) => c.text);
    expect(a).toEqual(b);
  });

  it("createSessionQuestionFromBank는 문항 인스턴스를 만든다", () => {
    const bankQ = getBankQuestion("it-exp-01")!;
    const sq: SessionQuestion = createSessionQuestionFromBank(bankQ, makeConfig({ job: "웹 개발자" }), { suffix: "abcd" });
    expect(sq.id).toBe("it-exp-01--xabcd");
    expect(sq.source).toBe("bank");
    expect(sq.text).toBe(questionTextForBank(bankQ, makeConfig({ job: "웹 개발자" })));
    expect(sq.jobFamily).toBe("it");
    const kwQ = getBankQuestion("common-gro-18")!;
    const postingSq = createSessionQuestionFromBank(
      kwQ,
      makeConfig({ job: "간호사" }),
      { suffix: "kw01", keyword: "안전" },
    );
    expect(postingSq.source).toBe("posting");
    expect(postingSq.text).toContain("'안전'");
  });
});
