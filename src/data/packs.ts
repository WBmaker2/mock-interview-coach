import rawPacks from "./packs.json";
import type {
  BankQuestion,
  CompetencyTag,
  InterviewType,
  PackQuestion,
  QuestionPack,
} from "../domain/types";

export const QUESTION_PACKS = rawPacks as QuestionPack[];

export const VOCATIONAL_PACK_COUNT = QUESTION_PACKS.filter((p) => p.kind === "vocational").length;
export const COLLEGE_PACK_COUNT = QUESTION_PACKS.filter((p) => p.kind === "college").length;
export const PACK_QUESTION_COUNT = QUESTION_PACKS.reduce((n, p) => n + p.questions.length, 0);

export const DEFAULT_PACK_FIT_TYPES: InterviewType[] = ["career", "club", "college", "parttime", "custom"];

/** 질문 팩 문항을 질문 은행과 같은 모양(BankQuestion)으로 변환한다. */
export function packQuestionToBankQuestion(pack: QuestionPack, q: PackQuestion): BankQuestion {
  return {
    id: q.id,
    scope: "common",
    category: q.category,
    template: q.template,
    intent: q.intent,
    starHint: q.starHint,
    competencies: (q.competencies ?? []) as CompetencyTag[],
    fitTypes: (q.fitTypes && q.fitTypes.length > 0 ? q.fitTypes : DEFAULT_PACK_FIT_TYPES) as InterviewType[],
    packId: pack.id,
    packKind: pack.kind,
    packLabel: pack.label,
    packCustom: pack.custom === true,
  };
}

/** 모든 질문 팩의 문항을 BankQuestion 목록으로 펼친다. */
export function packQuestionsAsBank(packs: QuestionPack[]): BankQuestion[] {
  const out: BankQuestion[] = [];
  for (const pack of packs) {
    for (const q of pack.questions) out.push(packQuestionToBankQuestion(pack, q));
  }
  return out;
}

/** 직업 문자열(공백 제거·소문자)이 팩의 직무 키워드와 하나라도 겹치면 그 팩을 돌려준다. */
export function matchVocationalPacks(job: string, packs: QuestionPack[]): QuestionPack[] {
  const normalized = String(job ?? "").toLowerCase().replace(/\s+/g, "");
  if (!normalized) return [];
  return packs.filter(
    (pack) =>
      pack.kind === "vocational" &&
      pack.keywords.some((kw) => kw.trim() && normalized.includes(kw.toLowerCase().replace(/\s+/g, ""))),
  );
}
