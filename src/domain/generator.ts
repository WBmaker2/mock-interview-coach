import {
  CATEGORY_ORDER,
  FAMILY_KEYWORDS,
  FAMILY_LABELS,
  JOB_FAMILIES,
  POSTING_KEYWORDS,
} from "../data/keywords";
import { isForbiddenQuestion } from "../data/forbidden-questions";
import {
  QUESTION_PACKS,
  matchVocationalPacks,
  packQuestionToBankQuestion,
} from "../data/packs";
import {
  CATEGORY_QUOTA,
  KEYWORD_FALLBACK,
  QUESTION_BANK,
  hasKeywordPlaceholder,
} from "./questions";
import {
  collapseSpaces,
  maskContactInfo,
  normalizeForDedupe,
  sanitizeJob,
  stripControl,
  truncateText,
} from "./text";
import type {
  BankQuestion,
  InterviewConfig,
  JobFamily,
  QuestionCategory,
  QuestionPack,
  SessionQuestion,
} from "./types";

/** FNV-1a 32비트 해시 */
export function fnv1a(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** mulberry32 결정적 난수 생성기 (0 이상 1 미만) */
export function seededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 직업 문자열에서 직무군을 점수 매칭으로 추정한다. 0점이거나 동점이면 other */
export function matchJobFamily(job: string): JobFamily {
  const normalized = sanitizeJob(job).toLowerCase().replace(/\s+/g, "");
  if (!normalized) return "other";
  let best: JobFamily = "other";
  let bestScore = 0;
  let tied = false;
  for (const family of JOB_FAMILIES) {
    if (family === "other") continue;
    let score = 0;
    for (const keyword of FAMILY_KEYWORDS[family]) {
      if (normalized.includes(keyword.toLowerCase())) score += keyword.length;
    }
    if (score > bestScore) {
      best = family;
      bestScore = score;
      tied = false;
    } else if (score === bestScore && score > 0) {
      tied = true;
    }
  }
  if (bestScore === 0 || tied) return "other";
  return best;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * 공개 공고에서 허용 키워드(60개 사전)의 등장 빈도를 세어 상위 max개를 돌려준다.
 * 이메일·전화번호는 먼저 마스킹하며, 긴 키워드가 차지한 구간은 짧은 키워드가 다시 세지 않는다.
 */
export function extractPostingKeywords(text: string, max = 2): string[] {
  if (!text || max <= 0) return [];
  let work = maskContactInfo(text).toLowerCase().replace(/\s+/g, " ").trim();
  if (!work) return [];

  const sorted = [...POSTING_KEYWORDS].sort((a, b) => {
    const lenDiff = b.replace(/\s+/g, "").length - a.replace(/\s+/g, "").length;
    return lenDiff !== 0 ? lenDiff : POSTING_KEYWORDS.indexOf(a) - POSTING_KEYWORDS.indexOf(b);
  });

  const found: { keyword: string; count: number; first: number; order: number; weight: number }[] = [];
  for (const keyword of sorted) {
    const pattern = keyword
      .toLowerCase()
      .split(/\s+/)
      .map(escapeRegExp)
      .join("\\s*");
    const re = new RegExp(pattern, "g");
    let count = 0;
    let first = -1;
    let m: RegExpExecArray | null;
    while ((m = re.exec(work)) !== null) {
      if (first < 0) first = m.index;
      count++;
      if (m.index === re.lastIndex) re.lastIndex++;
    }
    if (count > 0) {
      found.push({
        keyword,
        count,
        first,
        order: POSTING_KEYWORDS.indexOf(keyword),
        weight: keyword.replace(/\s+/g, "").length,
      });
      // 이미 센 구간을 공백으로 비워 짧은 키워드가 겹쳐 세지 않게 한다. (인덱스 유지)
      work = work.replace(new RegExp(pattern, "g"), (s) => " ".repeat(s.length));
    }
  }
  if (found.length === 0) return [];
  // 빈도 우선. 빈도가 같으면 더 구체적인(긴) 키워드, 그다음 먼저 나온 순서.
  found.sort(
    (a, b) => b.count - a.count || b.weight - a.weight || a.first - b.first || a.order - b.order,
  );
  return found.slice(0, max).map((f) => f.keyword);
}

function cleanSubstitution(value: string): string {
  return collapseSpaces(stripControl(value).replace(/[<>]/g, ""));
}

/** 질문 템플릿의 플레이스홀더를 안전하게 치환하고 120자로 제한한다. */
export function questionTextForBank(
  q: Pick<BankQuestion, "template">,
  config: Pick<InterviewConfig, "job" | "competencies">,
  keyword?: string,
): string {
  const job = sanitizeJob(config.job) || "지원 분야";
  const family = matchJobFamily(config.job);
  const keywordText = cleanSubstitution(keyword ?? "") || KEYWORD_FALLBACK;
  const competency = config.competencies?.[0] ?? "역량";
  let text = q.template
    .split("{직업}")
    .join(job)
    .split("{직무군}")
    .join(FAMILY_LABELS[family])
    .split("{키워드}")
    .join(keywordText)
    .split("{역량}")
    .join(competency);
  text = cleanSubstitution(text);
  if (text.length > 120) text = truncateText(text, 120);
  return text;
}

function isEligible(q: BankQuestion, family: JobFamily): boolean {
  return q.scope === "common" || (family !== "other" && q.scope === family);
}

/**
 * 질문 세트 생성 후보 풀: 기본 질문 은행 + 직업에 맞는 특성화고 질문 팩 + (대입 유형이면) 대입 전형 질문 팩.
 * 교사가 가져온 사용자 질문 팩도 packs로 넘기면 같은 규칙으로 포함된다.
 */
export function buildPool(
  config: Pick<InterviewConfig, "job" | "interviewType">,
  bank: BankQuestion[] = QUESTION_BANK,
  packs: QuestionPack[] = QUESTION_PACKS,
): BankQuestion[] {
  const pool: BankQuestion[] = [...bank];
  for (const pack of matchVocationalPacks(config.job, packs)) {
    for (const q of pack.questions) pool.push(packQuestionToBankQuestion(pack, q));
  }
  if (config.interviewType === "college") {
    for (const pack of packs) {
      if (pack.kind !== "college") continue;
      for (const q of pack.questions) pool.push(packQuestionToBankQuestion(pack, q));
    }
  }
  return pool;
}

function baseScore(
  q: BankQuestion,
  config: InterviewConfig,
  family: JobFamily,
  random: number,
): number {
  let score = random;
  if (q.competencies.some((c) => config.competencies.includes(c))) score += 3;
  if (q.fitTypes.includes(config.interviewType)) score += 2;
  if (family !== "other" && q.scope === family) score += 4;
  // 질문 팩 문항: 직업 매칭 특성화고 팩 +4, 대입 전형 팩 +2
  if (q.packId) score += q.packKind === "vocational" ? 4 : 2;
  return score;
}

type Selected = {
  bank: BankQuestion;
  text: string;
  source: "bank" | "posting";
  category: QuestionCategory;
};

/**
 * 규칙 기반 질문 세트 생성 (AI 없음, 결정적).
 * 같은 입력·variant면 항상 같은 질문 세트가 나온다.
 */
export function generateQuestionSet(
  config: InterviewConfig,
  bank: BankQuestion[] = QUESTION_BANK,
  seedVariant = 0,
  packs: QuestionPack[] = QUESTION_PACKS,
): SessionQuestion[] {
  const variant = Math.max(0, Math.trunc((config.variant ?? 0) + seedVariant));
  const job = sanitizeJob(config.job);
  const family = matchJobFamily(job);
  const keywords = config.postingPublicConfirmed
    ? extractPostingKeywords(config.postingText ?? "", 2)
    : [];
  const pool = buildPool(config, bank, packs);
  const seedKey = JSON.stringify({
    t: config.interviewType,
    j: job,
    c: [...config.competencies].sort(),
    q: config.questionCount,
    f: family,
    k: keywords,
    v: variant,
  });
  const rng = seededRng(fnv1a(seedKey));
  const rand = new Map<string, number>();
  for (const q of pool) rand.set(q.id, rng());
  const scoreOf = (q: BankQuestion) => baseScore(q, config, family, rand.get(q.id) ?? 0);

  const quota: Record<QuestionCategory, number> = { ...CATEGORY_QUOTA[config.questionCount] };
  const selected: Selected[] = [];
  const usedTexts = new Set<string>();
  const usedBankIds = new Set<string>();

  const tryAdd = (
    q: BankQuestion,
    category: QuestionCategory,
    source: Selected["source"],
    keyword?: string,
  ): boolean => {
    const text = questionTextForBank(q, config, keyword);
    if (!text) return false;
    const norm = normalizeForDedupe(text);
    if (usedTexts.has(norm)) return false;
    if (isForbiddenQuestion(text, q.conditionCheck === true)) return false;
    usedTexts.add(norm);
    usedBankIds.add(q.id);
    selected.push({ bank: q, text, source, category });
    return true;
  };

  // 1) 공고 키워드 질문 0~2개를 experience·growth에 먼저 배치 (같은 분류 정원을 줄여 총 문항 수 유지)
  const usedKeywordTemplates = new Set<string>();
  keywords.forEach((keyword, i) => {
    const target: QuestionCategory = i === 0 ? "experience" : "growth";
    if (quota[target] <= 0) return;
    const candidates = pool
      .filter(
        (q) =>
          isEligible(q, family) &&
          q.category === target &&
          hasKeywordPlaceholder(q.template) &&
          !usedKeywordTemplates.has(q.id),
      )
      .sort((a, b) => scoreOf(b) - scoreOf(a));
    for (const q of candidates) {
      if (tryAdd(q, target, "posting", keyword)) {
        usedKeywordTemplates.add(q.id);
        quota[target] -= 1;
        break;
      }
    }
  });

  // 2) 분류별 정원만큼 점수 순으로 선택
  for (const category of CATEGORY_ORDER) {
    let need = quota[category];
    if (need <= 0) continue;
    const candidates = pool
      .filter(
        (q) =>
          isEligible(q, family) &&
          q.category === category &&
          !hasKeywordPlaceholder(q.template) &&
          !usedBankIds.has(q.id),
      )
      .sort((a, b) => scoreOf(b) - scoreOf(a));
    for (const q of candidates) {
      if (need <= 0) break;
      if (tryAdd(q, category, "bank")) need -= 1;
    }
  }

  // 3) 부족분은 같은 직무군 → 공통 순으로 보충
  const wanted = config.questionCount;
  if (selected.length < wanted) {
    const leftovers = pool
      .filter(
        (q) =>
          isEligible(q, family) &&
          !hasKeywordPlaceholder(q.template) &&
          !usedBankIds.has(q.id),
      )
      .sort((a, b) => scoreOf(b) - scoreOf(a));
    for (const q of leftovers) {
      if (selected.length >= wanted) break;
      tryAdd(q, q.category, "bank");
    }
  }

  // 4) 분류 순서(지원동기 → 경험 → 협업 → 성장)로 정렬해 인스턴스 ID 부여
  selected.sort(
    (a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category),
  );
  return selected.slice(0, wanted).map((s, idx) => ({
    id: `${s.bank.id}--v${variant}--${idx}`,
    source: s.source,
    bankQuestionId: s.bank.id,
    category: s.category,
    text: s.text,
    intent: s.bank.intent,
    starHint: s.bank.starHint,
    tags: [...s.bank.competencies],
    jobFamily: family,
    packId: s.bank.packId ?? null,
    packLabel: s.bank.packLabel ?? null,
  }));
}

/** 같은 분류에서 교체 후보를 최대 count개 돌려준다. */
export function getReplacementCandidates(
  config: InterviewConfig,
  bank: BankQuestion[],
  current: SessionQuestion,
  usedTexts: string[] = [],
  seedVariant = 0,
  count = 5,
  packs: QuestionPack[] = QUESTION_PACKS,
): SessionQuestion[] {
  const job = sanitizeJob(config.job);
  const family = matchJobFamily(job);
  const variant = Math.max(0, Math.trunc((config.variant ?? 0) + seedVariant));
  const keywords = config.postingPublicConfirmed
    ? extractPostingKeywords(config.postingText ?? "", 2)
    : [];
  const pool = buildPool(config, bank, packs);
  const used = new Set(usedTexts.map(normalizeForDedupe));
  used.add(normalizeForDedupe(current.text));
  const rng = seededRng(fnv1a(JSON.stringify({ r: current.id, t: current.text, v: variant })));

  const candidates: { sq: SessionQuestion; score: number }[] = [];
  for (const q of pool) {
    if (!isEligible(q, family) || q.category !== current.category) continue;
    if (q.id === current.bankQuestionId) continue;
    const keywordTemplate = hasKeywordPlaceholder(q.template);
    const keepPosting =
      keywordTemplate && current.source === "posting" && keywords.length > 0;
    // 공고 키워드 문항을 교체할 때만 키워드 템플릿을 후보로 허용한다.
    if (keywordTemplate && !keepPosting) continue;
    const text = questionTextForBank(q, config, keepPosting ? keywords[0] : undefined);
    const norm = normalizeForDedupe(text);
    if (used.has(norm)) continue;
    if (isForbiddenQuestion(text, q.conditionCheck === true)) continue;
    candidates.push({
      score: baseScore(q, config, family, rng()),
      sq: {
        id: `cand-${q.id}`,
        source: keepPosting ? "posting" : "bank",
        bankQuestionId: q.id,
        category: q.category,
        text,
        intent: q.intent,
        starHint: q.starHint,
        tags: [...q.competencies],
        jobFamily: family,
        packId: q.packId ?? null,
        packLabel: q.packLabel ?? null,
      },
    });
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, Math.max(0, count)).map((c) => c.sq);
}

/** 질문 은행에서 세션 문항 인스턴스를 만든다 (추가·교체용). */
export function createSessionQuestionFromBank(
  q: BankQuestion,
  config: InterviewConfig,
  options: {
    source?: SessionQuestion["source"];
    keyword?: string;
    suffix?: string;
    aiSuggested?: boolean;
  } = {},
): SessionQuestion {
  const suffix =
    options.suffix ?? Math.random().toString(36).slice(2, 8).padEnd(4, "0");
  const keywordTemplate = hasKeywordPlaceholder(q.template);
  const source =
    options.source ?? (keywordTemplate && options.keyword ? "posting" : "bank");
  return {
    id: `${q.id}--x${suffix}`,
    source,
    bankQuestionId: q.id,
    category: q.category,
    text: questionTextForBank(q, config, options.keyword),
    intent: q.intent,
    starHint: q.starHint,
    tags: [...q.competencies],
    jobFamily: matchJobFamily(config.job),
    packId: q.packId ?? null,
    packLabel: q.packLabel ?? null,
    aiSuggested: options.aiSuggested === true,
  };
}

/** 분류별 문항 수 */
export function countByCategory(
  questions: Pick<SessionQuestion, "category">[],
): Record<QuestionCategory, number> {
  const counts: Record<QuestionCategory, number> = {
    motivation: 0,
    experience: 0,
    collaboration: 0,
    growth: 0,
  };
  for (const q of questions) counts[q.category] += 1;
  return counts;
}
