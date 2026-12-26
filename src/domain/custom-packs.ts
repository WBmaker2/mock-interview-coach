import { DEFAULT_PACK_FIT_TYPES } from "../data/packs";
import { validateQuestionPacks } from "./questions";
import type {
  CompetencyTag,
  InterviewType,
  PackQuestion,
  QuestionCategory,
  QuestionPack,
} from "./types";

export const CUSTOM_PACK_FORMAT = "mock-interview-coach-pack";
export const CUSTOM_PACK_VERSION = 1;
export const CUSTOM_PACK_MAX_QUESTIONS = 30;

const CATEGORIES: QuestionCategory[] = ["motivation", "experience", "collaboration", "growth"];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export type CustomPackImportResult = { packs: QuestionPack[]; errors: string[] };

function normalizeQuestionDraft(
  raw: unknown,
  packId: string,
  packLabel: string,
  idx: number,
): { question?: PackQuestion; error?: string } {
  if (!isRecord(raw)) return { error: `${packLabel} ${idx + 1}번째 질문이 객체가 아니에요.` };
  const qid =
    typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : `${packId}-q${idx + 1}`;
  const category = raw.category as QuestionCategory;
  if (!CATEGORIES.includes(category)) {
    return { error: `${packLabel} ${idx + 1}번째 질문의 category가 올바르지 않아요.` };
  }
  const template = typeof raw.template === "string" ? raw.template.trim() : "";
  const intent = typeof raw.intent === "string" ? raw.intent.trim() : "";
  const starHint = typeof raw.starHint === "string" ? raw.starHint.trim() : "";
  const competencies = Array.isArray(raw.competencies)
    ? (raw.competencies as CompetencyTag[]).slice(0, 3)
    : [];
  const fitTypes =
    Array.isArray(raw.fitTypes) && raw.fitTypes.length > 0
      ? (raw.fitTypes as InterviewType[])
      : [...DEFAULT_PACK_FIT_TYPES];
  return {
    question: { id: qid, category, template, intent, starHint, competencies, fitTypes },
  };
}

/**
 * 교사가 만든 질문 팩 JSON(단일 팩 또는 { format, version, packs })을 검증하고 QuestionPack으로 바꾼다.
 * 기본 질문·팩과 id가 겹치거나, 길이·플레이스홀더·금지 질문 패턴 검증을 통과하지 못하면 추가하지 않는다.
 */
export function parseCustomPacksFile(
  raw: unknown,
  existingPackIds: Set<string>,
  existingQuestionIds: Set<string>,
): CustomPackImportResult {
  const errors: string[] = [];
  let list: unknown[];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (isRecord(raw) && Array.isArray(raw.packs)) {
    if (raw.format !== undefined && raw.format !== CUSTOM_PACK_FORMAT) {
      return { packs: [], errors: ["질문 팩 파일 형식이 아니에요(format 불일치)."] };
    }
    if (raw.version !== undefined && raw.version !== CUSTOM_PACK_VERSION) {
      return { packs: [], errors: [`지원하지 않는 질문 팩 버전이에요 (version ${String(raw.version)}).`] };
    }
    list = raw.packs;
  } else if (isRecord(raw)) {
    if (raw.format !== CUSTOM_PACK_FORMAT) {
      return { packs: [], errors: ["질문 팩 파일 형식이 아니에요(format 불일치)."] };
    }
    if (raw.version !== CUSTOM_PACK_VERSION) {
      return { packs: [], errors: [`지원하지 않는 질문 팩 버전이에요 (version ${String(raw.version)}).`] };
    }
    list = [raw];
  } else {
    return { packs: [], errors: ["질문 팩 파일이 객체 또는 배열이 아니에요."] };
  }

  if (list.length === 0) return { packs: [], errors: ["가져올 질문 팩이 없어요."] };

  const packIds = new Set(existingPackIds);
  const questionIds = new Set(existingQuestionIds);
  const packs: QuestionPack[] = [];

  list.forEach((item, i) => {
    if (!isRecord(item)) {
      errors.push(`${i + 1}번째 팩이 객체가 아니에요.`);
      return;
    }
    const id = typeof item.id === "string" ? item.id.trim().toLowerCase() : "";
    const label = typeof item.label === "string" ? item.label.trim() : "";
    const title = label || id || `${i + 1}번째 팩`;
    if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(id)) {
      errors.push(`${title}: 팩 id는 영문 소문자·숫자·하이픈 2~40자여야 해요.`);
      return;
    }
    if (packIds.has(id)) {
      errors.push(`${title}: 이미 있는 팩 id예요 (${id}).`);
      return;
    }
    if (item.kind !== "vocational" && item.kind !== "college") {
      errors.push(`${title}: kind는 vocational 또는 college여야 해요.`);
      return;
    }
    if (typeof item.label !== "string" || !label || label.length > 30) {
      errors.push(`${title}: label은 1~30자여야 해요.`);
      return;
    }
    const description = typeof item.description === "string" ? item.description.trim() : "";
    if (description.length > 80) {
      errors.push(`${title}: description은 80자 이하여야 해요.`);
      return;
    }
    if (!Array.isArray(item.keywords) || item.keywords.some((k) => typeof k !== "string" || k.length > 20)) {
      errors.push(`${title}: keywords는 20자 이하 문자열 배열이어야 해요.`);
      return;
    }
    const keywords = (item.keywords as string[]).map((k) => k.trim()).filter(Boolean);
    if (item.kind === "vocational" && keywords.length === 0) {
      errors.push(`${title}: vocational 팩은 keywords가 1개 이상 필요해요.`);
      return;
    }
    if (!Array.isArray(item.questions) || item.questions.length < 1 || item.questions.length > CUSTOM_PACK_MAX_QUESTIONS) {
      errors.push(`${title}: questions는 1~${CUSTOM_PACK_MAX_QUESTIONS}개여야 해요.`);
      return;
    }
    const questions: PackQuestion[] = [];
    let questionFailed = false;
    item.questions.forEach((rawQ, qi) => {
      const draft = normalizeQuestionDraft(rawQ, id, title, qi);
      if (draft.error || !draft.question) {
        errors.push(draft.error ?? `${title}: 질문을 읽지 못했어요.`);
        questionFailed = true;
        return;
      }
      if (questionIds.has(draft.question.id)) {
        errors.push(`${title}: 이미 있는 문항 id예요 (${draft.question.id}).`);
        questionFailed = true;
        return;
      }
      questionIds.add(draft.question.id);
      questions.push(draft.question);
    });
    if (questionFailed) return;
    const pack: QuestionPack = {
      id,
      kind: item.kind,
      label,
      description,
      keywords,
      questions,
      custom: true,
    };
    const validation = validateQuestionPacks([pack], { custom: true });
    if (validation.length > 0) {
      for (const e of validation) errors.push(e);
      return;
    }
    packIds.add(id);
    packs.push(pack);
  });

  if (errors.length > 0) return { packs: [], errors: errors.slice(0, 8) };
  return { packs, errors: [] };
}

/** 사용자 질문 팩을 내보내기용 JSON 문자열로 만든다 (공유·백업용). */
export function serializeCustomPacks(packs: QuestionPack[]): string {
  return JSON.stringify(
    {
      format: CUSTOM_PACK_FORMAT,
      version: CUSTOM_PACK_VERSION,
      packs: packs.map((p) => ({
        id: p.id,
        kind: p.kind,
        label: p.label,
        description: p.description,
        keywords: p.keywords,
        questions: p.questions.map((q) => ({
          id: q.id,
          category: q.category,
          template: q.template,
          intent: q.intent,
          starHint: q.starHint,
          competencies: q.competencies ?? [],
          fitTypes: q.fitTypes ?? DEFAULT_PACK_FIT_TYPES,
        })),
      })),
    },
    null,
    2,
  );
}

/** 선생님이 수정해서 바로 가져올 수 있는 질문 팩 양식 (검증을 통과하는 예시) */
export const SAMPLE_CUSTOM_PACK = {
  format: CUSTOM_PACK_FORMAT,
  version: CUSTOM_PACK_VERSION,
  id: "sample-cafe",
  kind: "vocational",
  label: "예시 · 카페 서비스",
  description: "질문 팩 양식 예시예요. 내용을 고쳐서 가져오면 돼요.",
  keywords: ["카페", "바리스타"],
  questions: [
    {
      id: "sample-cafe-q1",
      category: "motivation",
      template: "{직업}으로 일할 때 손님에게 가장 중요한 것은 무엇이라고 생각하나요?",
      intent: "고객 관점과 서비스 마인드",
      starHint: "친절을 실천한 경험을 말해 보세요",
      competencies: ["배려", "소통"],
      fitTypes: ["career", "parttime", "custom"],
    },
    {
      id: "sample-cafe-q2",
      category: "experience",
      template: "바쁜 매장에서 손님의 요청을 끝까지 해결한 경험이 있나요?",
      intent: "문제 해결과 응대",
      starHint: "요청 내용과 해결 과정을 말해 보세요",
      competencies: ["문제해결", "책임감"],
      fitTypes: ["career", "parttime", "custom"],
    },
  ],
};
