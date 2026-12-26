import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  COMPETENCY_TAGS,
  FAMILY_KEYWORDS,
  FAMILY_LABELS,
  JOB_FAMILIES,
  JOB_FAMILY_HINTS,
  POSTING_KEYWORDS,
} from "../../src/data/keywords";
import {
  ALLOWED_CONDITION_PHRASES,
  checkForbiddenQuestion,
  isConditionCheckText,
  isForbiddenQuestion,
} from "../../src/data/forbidden-questions";
import {
  QUESTION_BANK,
  checkPlaceholders,
  getBankQuestion,
  validateQuestionBank,
} from "../../src/domain/questions";
import type { BankQuestion } from "../../src/domain/types";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");

describe("질문 은행 데이터", () => {
  it("공통 80 + 직무군 60 = 140문항이고 검증 오류가 없다", () => {
    expect(QUESTION_BANK).toHaveLength(140);
    expect(QUESTION_BANK.filter((q) => q.scope === "common")).toHaveLength(80);
    for (const family of JOB_FAMILIES) {
      expect(QUESTION_BANK.filter((q) => q.scope === family)).toHaveLength(5);
    }
    expect(validateQuestionBank(QUESTION_BANK)).toEqual([]);
  });

  it("모든 문항 ID가 고유하고 길이·태그·플레이스홀더 규칙을 지킨다", () => {
    const ids = QUESTION_BANK.map((q) => q.id);
    expect(new Set(ids).size).toBe(140);
    for (const q of QUESTION_BANK) {
      expect(q.template.length).toBeGreaterThanOrEqual(12);
      expect(q.template.length).toBeLessThanOrEqual(120);
      expect(q.intent.length).toBeGreaterThanOrEqual(5);
      expect(q.intent.length).toBeLessThanOrEqual(60);
      expect(q.starHint.length).toBeGreaterThanOrEqual(5);
      expect(q.starHint.length).toBeLessThanOrEqual(60);
      expect(q.competencies.length).toBeLessThanOrEqual(3);
      for (const c of q.competencies) expect(COMPETENCY_TAGS).toContain(c);
      expect(q.fitTypes.length).toBeGreaterThan(0);
      expect(checkPlaceholders(q.template)).toEqual([]);
    }
  });

  it("공통 문항은 분류별 20문항, 직무군 문항은 1/2/1/1 구성이다", () => {
    const count = (filter: (q: BankQuestion) => boolean) => QUESTION_BANK.filter(filter).length;
    for (const cat of ["motivation", "experience", "collaboration", "growth"] as const) {
      expect(count((q) => q.scope === "common" && q.category === cat)).toBe(20);
    }
    for (const family of JOB_FAMILIES) {
      expect(count((q) => q.scope === family && q.category === "motivation")).toBe(1);
      expect(count((q) => q.scope === family && q.category === "experience")).toBe(2);
      expect(count((q) => q.scope === family && q.category === "collaboration")).toBe(1);
      expect(count((q) => q.scope === family && q.category === "growth")).toBe(1);
    }
  });

  it("금지 질문 패턴에 걸리는 문항이 없다", () => {
    for (const q of QUESTION_BANK) {
      const res = checkForbiddenQuestion(q.template, q.conditionCheck === true);
      expect(res.ok, `${q.id}: ${!res.ok ? res.label : ""}`).toBe(true);
    }
  });

  it("공고 키워드 템플릿이 경험·성장 분류에 3개 이상 있다", () => {
    const kw = QUESTION_BANK.filter((q) => q.template.includes("{키워드}"));
    expect(kw.length).toBeGreaterThanOrEqual(3);
    expect(kw.some((q) => q.category === "experience")).toBe(true);
    expect(kw.some((q) => q.category === "growth")).toBe(true);
  });

  it("업무 조건 확인 문항은 정해진 접두사와 허용 문구만 사용한다", () => {
    const conditionChecks = QUESTION_BANK.filter((q) => q.conditionCheck === true);
    expect(conditionChecks.length).toBe(2);
    for (const q of conditionChecks) {
      expect(q.template.startsWith("업무 조건 확인:")).toBe(true);
      expect(isConditionCheckText(q.template)).toBe(true);
      expect(ALLOWED_CONDITION_PHRASES.some((p) => q.template.includes(p))).toBe(true);
    }
  });

  it("getBankQuestion은 ID로 문항을 찾는다", () => {
    expect(getBankQuestion("common-mot-01")?.category).toBe("motivation");
    expect(getBankQuestion("it-exp-01")?.scope).toBe("it");
    expect(getBankQuestion("없는-id")).toBeUndefined();
  });
});

describe("validateQuestionBank 오류 검출", () => {
  const base: BankQuestion = {
    id: "test-01",
    scope: "common",
    category: "motivation",
    template: "평소 존경하는 직장 선배가 있나요?",
    intent: "가치관 확인",
    starHint: "이유를 함께 말해 보세요",
    competencies: ["소통"],
    fitTypes: ["career"],
  };

  function withBank(mutator: (bank: BankQuestion[]) => BankQuestion[]): string[] {
    // 정상 은행을 복사한 뒤 하나만 망가뜨려 검증기가 잡아내는지 확인한다.
    const bank = JSON.parse(JSON.stringify(QUESTION_BANK)) as BankQuestion[];
    return validateQuestionBank(mutator(bank));
  }

  it("금지 질문(나이·결혼·종교·가족·출생지·외모 등)을 잡아낸다", () => {
    const forbidden = [
      "몇 살이고 결혼할 계획이 있나요?",
      "종교가 무엇이며 교회는 어디인가요?",
      "부모님 직업과 가족 관계를 말해 주세요.",
      "고향이 어디인지 말해 주세요.",
      "키가 크고 외모가 좋은 편이라고 생각하나요?",
      "지병이나 병력이 있나요?",
      "흡연이나 음주를 즐기나요?",
    ];
    for (const template of forbidden) {
      const res = checkForbiddenQuestion(template);
      expect(res.ok, template).toBe(false);
    }
  });

  it("허용되지 않은 플레이스홀더와 중괄호 불일치를 잡아낸다", () => {
    expect(checkPlaceholders("{이름}에 대해 말해 주세요.").length).toBeGreaterThan(0);
    expect(checkPlaceholders("중괄호가 {열려 있어요").length).toBeGreaterThan(0);
    expect(checkPlaceholders("{직업}에 지원한 이유는 무엇인가요?").length).toBe(0);
  });

  it("중복 ID·개수 부족·길이 초과·허용 외 태그를 잡아낸다", () => {
    expect(withBank((b) => [...b, { ...base, id: "common-mot-01" }])).not.toEqual([]);
    expect(withBank((b) => b.slice(0, 139))).not.toEqual([]);
    expect(
      withBank((b) => {
        b[0] = { ...b[0], template: "가".repeat(121) };
        return b;
      }),
    ).not.toEqual([]);
    expect(
      withBank((b) => {
        b[1] = { ...b[1], competencies: ["성실성", "성실성"] };
        return b;
      }),
    ).not.toEqual([]);
    expect(
      withBank((b) => {
        b[0] = { ...b[0], template: "나이가 어떻게 되시나요?" };
        return b;
      }),
    ).not.toEqual([]);
    expect(withBank((b) => b)).toEqual([]);
  });

  it("conditionCheck 문항이라도 허용 목록 밖 문구는 금지 패턴에 걸린다", () => {
    expect(isForbiddenQuestion("업무 조건 확인: 결혼할 계획이 있나요?", true)).toBe(true);
    expect(isForbiddenQuestion("업무 조건 확인: 주말·야간 근무와 교대 근무가 가능한가요?", false)).toBe(true);
    expect(
      isForbiddenQuestion("업무 조건 확인: 주말·야간 근무와 교대 근무가 가능한가요?", true),
    ).toBe(false);
  });

  it("'기술을' 같은 일반 단어를 흡연·음주 패턴으로 오탐하지 않는다", () => {
    expect(checkForbiddenQuestion("새로운 기술을 배워 본 경험을 말해 주세요.").ok).toBe(true);
  });
});

describe("키워드 사전", () => {
  it("공고 키워드 사전은 정확히 60개이고 중복이 없다", () => {
    expect(POSTING_KEYWORDS).toHaveLength(60);
    expect(new Set(POSTING_KEYWORDS).size).toBe(60);
  });

  it("12개 직무군 라벨·힌트·키워드가 있다", () => {
    expect(JOB_FAMILIES).toHaveLength(12);
    for (const f of JOB_FAMILIES) {
      expect(FAMILY_LABELS[f]).toBeTruthy();
      expect(JOB_FAMILY_HINTS[f]).toBeTruthy();
      expect(Array.isArray(FAMILY_KEYWORDS[f])).toBe(true);
    }
    expect(COMPETENCY_TAGS).toHaveLength(10);
  });
});

describe("validate:questions 스크립트", () => {
  it("npm run validate:questions가 통과한다", () => {
    const out = execFileSync(process.execPath, [join(root, "scripts", "validate-questions.mjs")], {
      encoding: "utf8",
    });
    expect(out).toContain("140문항");
  });

  it("questions.json은 스크립트가 읽는 파일과 같은 140문항이다", () => {
    const raw = JSON.parse(
      readFileSync(join(root, "src", "data", "questions.json"), "utf8"),
    ) as BankQuestion[];
    expect(raw).toHaveLength(140);
  });
});
