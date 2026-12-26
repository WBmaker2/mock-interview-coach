import rawBank from "../data/questions.json";
import {
  CATEGORY_ORDER,
  COMPETENCY_TAGS,
  FAMILY_LABELS,
  INTERVIEW_TYPES,
  JOB_FAMILIES,
} from "../data/keywords";
import { QUESTION_PACKS, packQuestionsAsBank } from "../data/packs";
import { checkForbiddenQuestion } from "../data/forbidden-questions";
import type {
  BankQuestion,
  CompetencyTag,
  InterviewType,
  JobFamily,
  PackQuestion,
  QuestionCategory,
  QuestionPack,
} from "./types";

export const QUESTION_BANK = rawBank as BankQuestion[];

/** 질문 은행(공통 + 직무군) + 기본 질문 팩(특성화고·대입) 전체 목록 — 은행 둘러보기·카드 인쇄용 */
export const ALL_BANK_QUESTIONS: BankQuestion[] = [
  ...QUESTION_BANK,
  ...packQuestionsAsBank(QUESTION_PACKS),
];

export const ALLOWED_PLACEHOLDERS = ["직업", "직무군", "키워드", "역량"] as const;

export const TECH_KEYWORD_PLACEHOLDER = "{키워드}";
export const KEYWORD_FALLBACK = "직무 핵심 역량";

export const CATEGORY_QUOTA: Record<5 | 8 | 10, Record<QuestionCategory, number>> = {
  5: { motivation: 1, experience: 2, collaboration: 1, growth: 1 },
  8: { motivation: 2, experience: 3, collaboration: 2, growth: 1 },
  10: { motivation: 2, experience: 4, collaboration: 2, growth: 2 },
};

/** 직무군별 12문항 구성 (지원동기 2 / 경험 5 / 협업 2 / 성장 3) */
export const FAMILY_CATEGORY_EXPECTED: Record<QuestionCategory, number> = {
  motivation: 2,
  experience: 5,
  collaboration: 2,
  growth: 3,
};

const CATEGORY_CODES: Record<QuestionCategory, string> = {
  motivation: "mot",
  experience: "exp",
  collaboration: "col",
  growth: "gro",
};

export function categoryCode(category: QuestionCategory): string {
  return CATEGORY_CODES[category];
}

export function getBankQuestion(id: string): BankQuestion | undefined {
  return ALL_BANK_QUESTIONS.find((q) => q.id === id);
}

export function getScopeLabel(scope: BankQuestion["scope"]): string {
  return scope === "common" ? "공통" : FAMILY_LABELS[scope];
}

/** 문항이 속한 범위 라벨 (질문 팩이면 팩 이름) */
export function getQuestionScopeLabel(q: BankQuestion): string {
  if (q.packLabel) return q.packLabel;
  return getScopeLabel(q.scope);
}

export function isCompetencyTag(value: unknown): value is CompetencyTag {
  return typeof value === "string" && (COMPETENCY_TAGS as string[]).includes(value);
}

export function isInterviewType(value: unknown): value is InterviewType {
  return typeof value === "string" && (INTERVIEW_TYPES as string[]).includes(value);
}

export function isJobFamily(value: unknown): value is JobFamily {
  return typeof value === "string" && (JOB_FAMILIES as string[]).includes(value);
}

export function isQuestionCategory(value: unknown): value is QuestionCategory {
  return typeof value === "string" && (CATEGORY_ORDER as string[]).includes(value);
}

/** 템플릿의 플레이스홀더와 중괄호 짝이 올바른지 검사한다. */
export function checkPlaceholders(template: string): string[] {
  const errors: string[] = [];
  const found = [...template.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]);
  for (const name of found) {
    if (!(ALLOWED_PLACEHOLDERS as readonly string[]).includes(name)) {
      errors.push(`허용되지 않은 플레이스홀더 {${name}}`);
    }
  }
  const leftover = template.replace(/\{[^{}]*\}/g, "");
  if (/[{}]/.test(leftover)) {
    errors.push("중괄호 짝이 맞지 않습니다");
  }
  return errors;
}

export function hasKeywordPlaceholder(template: string): boolean {
  return template.includes(TECH_KEYWORD_PLACEHOLDER);
}

/** 질문 팩 공통 문항 검증 (템플릿·의도·힌트·역량·유형·금지 패턴) */
function validatePackQuestionBody(
  q: Partial<PackQuestion>,
  where: string,
  errors: string[],
): void {
  const push = (msg: string) => errors.push(`${where}: ${msg}`);
  if (typeof q?.template !== "string") push("template이 없습니다");
  else {
    const len = q.template.length;
    if (len < 12 || len > 120) push(`template 길이 ${len} (12~120자 필요)`);
    for (const e of checkPlaceholders(q.template)) push(e);
    const res = checkForbiddenQuestion(q.template, false);
    if (!res.ok) push(`금지 질문 패턴(${res.label}): "${res.matched}"`);
  }
  if (typeof q?.intent !== "string") push("intent가 없습니다");
  else if (q.intent.length < 5 || q.intent.length > 60) push(`intent 길이 ${q.intent.length} (5~60자 필요)`);
  if (typeof q?.starHint !== "string") push("starHint가 없습니다");
  else if (q.starHint.length < 5 || q.starHint.length > 60) push(`starHint 길이 ${q.starHint.length} (5~60자 필요)`);
  if (q?.competencies !== undefined) {
    if (!Array.isArray(q.competencies)) push("competencies가 배열이 아닙니다");
    else {
      if (q.competencies.length > 3) push("competencies는 0~3개여야 합니다");
      for (const c of q.competencies) if (!isCompetencyTag(c)) push(`허용되지 않은 역량 태그: ${String(c)}`);
      if (new Set(q.competencies).size !== q.competencies.length) push("competencies에 중복이 있습니다");
    }
  }
  if (q?.fitTypes !== undefined) {
    if (!Array.isArray(q.fitTypes) || q.fitTypes.length === 0) push("fitTypes가 비어 있습니다");
    else {
      for (const t of q.fitTypes) if (!isInterviewType(t)) push(`허용되지 않은 면접 유형: ${String(t)}`);
      if (new Set(q.fitTypes).size !== q.fitTypes.length) push("fitTypes에 중복이 있습니다");
    }
  }
}

/**
 * 질문 은행(공통 80 + 직무군 12×12=144) 전체를 검증하고 오류 메시지 목록을 돌려준다.
 */
export function validateQuestionBank(bank: unknown): string[] {
  const errors: string[] = [];
  if (!Array.isArray(bank)) return ["질문 은행은 배열이어야 합니다"];

  const ids = new Set<string>();
  const scopeCounts = new Map<string, number>();
  const commonCategoryCounts = new Map<string, number>();
  const familyCategoryCounts = new Map<string, number>();

  bank.forEach((item, idx) => {
    const q = item as Partial<BankQuestion>;
    const where = typeof q?.id === "string" ? q.id : `#${idx}`;
    const push = (msg: string) => errors.push(`${where}: ${msg}`);

    if (typeof q?.id !== "string" || q.id.trim() === "") push("id가 없습니다");
    else if (ids.has(q.id)) push("id가 중복됩니다");
    else ids.add(q.id);

    const scopeOk = q?.scope === "common" || isJobFamily(q?.scope);
    if (!scopeOk) push(`scope가 올바르지 않습니다 (${String(q?.scope)})`);
    const categoryOk = isQuestionCategory(q?.category);
    if (!categoryOk) push(`category가 올바르지 않습니다 (${String(q?.category)})`);

    if (typeof q?.template !== "string") push("template이 없습니다");
    else {
      const len = q.template.length;
      if (len < 12 || len > 120) push(`template 길이 ${len} (12~120자 필요)`);
      for (const e of checkPlaceholders(q.template)) push(e);
    }

    if (typeof q?.intent !== "string") push("intent가 없습니다");
    else if (q.intent.length < 5 || q.intent.length > 60) {
      push(`intent 길이 ${q.intent.length} (5~60자 필요)`);
    }

    if (typeof q?.starHint !== "string") push("starHint가 없습니다");
    else if (q.starHint.length < 5 || q.starHint.length > 60) {
      push(`starHint 길이 ${q.starHint.length} (5~60자 필요)`);
    }

    if (!Array.isArray(q?.competencies)) push("competencies가 배열이 아닙니다");
    else {
      if (q.competencies.length > 3) push("competencies는 0~3개여야 합니다");
      for (const c of q.competencies) {
        if (!isCompetencyTag(c)) push(`허용되지 않은 역량 태그: ${String(c)}`);
      }
      if (new Set(q.competencies).size !== q.competencies.length) push("competencies에 중복이 있습니다");
    }

    if (!Array.isArray(q?.fitTypes) || q.fitTypes.length === 0) push("fitTypes가 비어 있습니다");
    else {
      for (const t of q.fitTypes) {
        if (!isInterviewType(t)) push(`허용되지 않은 면접 유형: ${String(t)}`);
      }
      if (new Set(q.fitTypes).size !== q.fitTypes.length) push("fitTypes에 중복이 있습니다");
    }

    if (typeof q?.template === "string") {
      const res = checkForbiddenQuestion(q.template, q.conditionCheck === true);
      if (!res.ok) push(`금지 질문 패턴(${res.label}): "${res.matched}"`);
      if (q.conditionCheck === true && !q.template.startsWith("업무 조건 확인:")) {
        push("conditionCheck 문항은 '업무 조건 확인:'으로 시작해야 합니다");
      }
    }

    if (scopeOk && categoryOk) {
      const scope = q.scope as string;
      const category = q.category as QuestionCategory;
      scopeCounts.set(scope, (scopeCounts.get(scope) ?? 0) + 1);
      if (scope === "common") {
        commonCategoryCounts.set(category, (commonCategoryCounts.get(category) ?? 0) + 1);
      } else {
        const key = `${scope}:${category}`;
        familyCategoryCounts.set(key, (familyCategoryCounts.get(key) ?? 0) + 1);
      }
    }
  });

  if ((scopeCounts.get("common") ?? 0) !== 80) {
    errors.push(`공통 문항 수가 ${scopeCounts.get("common") ?? 0}개입니다 (80개 필요)`);
  }
  for (const category of CATEGORY_ORDER) {
    if ((commonCategoryCounts.get(category) ?? 0) !== 20) {
      errors.push(`공통 ${category} 문항 수가 ${commonCategoryCounts.get(category) ?? 0}개입니다 (20개 필요)`);
    }
  }
  for (const family of JOB_FAMILIES) {
    const expectedTotal = Object.values(FAMILY_CATEGORY_EXPECTED).reduce((a, b) => a + b, 0);
    if ((scopeCounts.get(family) ?? 0) !== expectedTotal) {
      errors.push(`직무군 ${family} 문항 수가 ${scopeCounts.get(family) ?? 0}개입니다 (${expectedTotal}개 필요)`);
    }
    for (const category of CATEGORY_ORDER) {
      const got = familyCategoryCounts.get(`${family}:${category}`) ?? 0;
      if (got !== FAMILY_CATEGORY_EXPECTED[category]) {
        errors.push(
          `직무군 ${family}의 ${category} 문항 수가 ${got}개입니다 (${FAMILY_CATEGORY_EXPECTED[category]}개 필요)`,
        );
      }
    }
  }

  return errors;
}

/**
 * 질문 팩(특성화고·대입·교사 제작) 검증.
 * 팩 ID·문항 ID 고유, 길이, 플레이스홀더, 금지 질문 패턴, 태그·유형을 검사한다.
 */
export function validateQuestionPacks(packs: unknown, options: { custom?: boolean } = {}): string[] {
  const errors: string[] = [];
  if (!Array.isArray(packs)) return ["질문 팩은 배열이어야 합니다"];

  const packIds = new Set<string>();
  const questionIds = new Set<string>();

  packs.forEach((raw, idx) => {
    const pack = raw as Partial<QuestionPack>;
    const where = typeof pack?.id === "string" && pack.id ? pack.id : `pack#${idx}`;
    const push = (msg: string) => errors.push(`${where}: ${msg}`);

    if (typeof pack?.id !== "string" || !/^[a-z0-9][a-z0-9-]{1,39}$/.test(pack.id)) {
      push("팩 id는 영문 소문자·숫자·하이픈 2~40자여야 합니다");
    } else if (packIds.has(pack.id)) {
      push("팩 id가 중복됩니다");
    } else {
      packIds.add(pack.id);
    }

    if (pack?.kind !== "vocational" && pack?.kind !== "college") {
      push("kind는 vocational 또는 college여야 합니다");
    }
    if (typeof pack?.label !== "string" || pack.label.trim().length < 1 || pack.label.length > 30) {
      push("label은 1~30자여야 합니다");
    }
    if (typeof pack?.description !== "string" || pack.description.length > 80) {
      push("description은 80자 이하여야 합니다");
    }
    if (!Array.isArray(pack?.keywords) || pack.keywords.some((k) => typeof k !== "string" || k.length > 20)) {
      push("keywords는 20자 이하 문자열 배열이어야 합니다");
    }
    const keywords = Array.isArray(pack?.keywords) ? pack.keywords.filter((k) => typeof k === "string" && k.trim()) : [];
    if (pack?.kind === "vocational" && keywords.length === 0) {
      push("직무형(vocational) 팩은 keywords가 1개 이상 필요합니다");
    }
    if (!Array.isArray(pack?.questions) || pack.questions.length < 1 || pack.questions.length > 30) {
      push("questions는 1~30개여야 합니다");
      return;
    }
    const maxQuestions = options.custom ? 30 : 30;
    if (pack.questions.length > maxQuestions) push(`questions는 최대 ${maxQuestions}개까지 가능합니다`);
    pack.questions.forEach((rawQ, qi) => {
      const q = rawQ as Partial<PackQuestion>;
      const qwhere = typeof q?.id === "string" && q.id ? q.id : `${where}#q${qi + 1}`;
      if (typeof q?.id !== "string" || !q.id) {
        errors.push(`${qwhere}: id가 없습니다`);
      } else if (questionIds.has(q.id)) {
        errors.push(`${qwhere}: 문항 id가 중복됩니다`);
      } else {
        questionIds.add(q.id);
      }
      if (!isQuestionCategory(q?.category)) {
        errors.push(`${qwhere}: category가 올바르지 않습니다 (${String(q?.category)})`);
      }
      validatePackQuestionBody(q, qwhere, errors);
    });
  });

  return errors;
}
