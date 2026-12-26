import type { SessionQuestion } from "./types";

export type HeuristicCheckId =
  | "short-memo"
  | "no-result"
  | "no-action"
  | "low-relevance"
  | "overtime";

export type HeuristicCheck = { id: HeuristicCheckId; message: string };

export const HEURISTIC_MESSAGES: Record<HeuristicCheckId, string> = {
  "short-memo": "메모가 짧아요. 상황·행동·결과를 한 줄씩 더 적어 보세요.",
  "no-result": "결과를 숫자나 변화로 말하면 더 분명해져요.",
  "no-action": "내가 직접 한 행동이 드러나게 써 보세요.",
  "low-relevance": "질문에서 묻는 것에 맞춰 답했는지 확인해 보세요.",
  overtime: "시간을 10초 넘겼어요. 핵심부터 말하는 연습을 해 봐요.",
};

export const RESULT_PATTERN = /\d|명|%|시간|등|늘|줄/;
export const ACTION_PATTERN = /제가|저는|직접|했|만들|도왔|해결/;

const KOREAN_PARTICLE =
  /(으로서|로서|으로써|에게서|에서는|에서|에게|으로는|으로|한테|께서|까지|부터|보다|처럼|인가요|인가|이란|라는|까요|나요|했던|하는|하고|하다|했|할|된|될|한|은|는|이|가|을|를|의|에|와|과|도|만|요)$/;

/** 질문 핵심어에서 제외할 일반 면접 용어 */
const GENERIC_WORDS = new Set([
  "지원", "이유", "무엇", "어떤", "어떻게", "가장", "중요", "생각", "말해", "주세요",
  "있나요", "있다면", "있었다면", "설명", "본인", "자신", "나의", "내가", "우리", "관련",
  "대해", "대한", "보세요", "하나요", "되나요", "까요", "나요", "것", "점", "때", "등",
  "및", "위해", "통해", "누구", "언제", "어디", "왜", "좀", "잘", "더", "매우", "아주",
  "정말", "이번", "최근", "평소", "만약", "경우", "주로", "다른", "사람", "분야", "무슨",
  "어느", "하고", "해서", "하면", "되는", "있는", "없는", "일까요", "할까요", "보여",
  "한다면", "했을", "일", "수", "등을", "등의", "무엇일까요", "무엇이라고", "무엇인가요",
]);

function stripParticles(token: string): string {
  let out = token;
  for (let i = 0; i < 2; i++) {
    const next = out.replace(KOREAN_PARTICLE, "");
    if (next === out || next.length < 2) break;
    out = next;
  }
  return out;
}

/** 질문 문장과 역량 태그에서 핵심 키워드를 뽑는다. */
export function extractQuestionKeywords(question: Pick<SessionQuestion, "text" | "tags">): string[] {
  const keywords = new Set<string>();
  const raw = question.text.replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/);
  for (const token of raw) {
    if (!token) continue;
    const stripped = stripParticles(token);
    if (stripped.length < 2) continue;
    if (/^\d+$/.test(stripped)) continue;
    if (GENERIC_WORDS.has(stripped) || GENERIC_WORDS.has(token)) continue;
    keywords.add(stripped);
  }
  for (const tag of question.tags ?? []) {
    if (tag) keywords.add(tag);
  }
  return [...keywords];
}

function keywordInMemo(keyword: string, memo: string): boolean {
  const k = keyword.toLowerCase();
  const m = memo.toLowerCase();
  if (m.includes(k)) return true;
  // 긴 한국어 낱말은 앞 두 글자 어간으로도 겹침을 인정한다. (예: 간호사 → 간호하시는)
  if (k.length >= 3 && /^[가-힣]+$/.test(k) && m.includes(k.slice(0, 2))) return true;
  return false;
}

/**
 * 규칙 기반 "확인해 볼 점" — 점수·등급이 아닌 참고 문장.
 * 답변 메모가 비어 있으면 아무것도 돌려주지 않는다.
 */
export function heuristicChecks(
  memo: string,
  question: Pick<SessionQuestion, "text" | "tags">,
  overtimeSec: number,
): HeuristicCheck[] {
  const text = memo.trim();
  if (!text) return [];
  const checks: HeuristicCheck[] = [];

  const compact = text.replace(/\s/g, "");
  if (compact.length < 120) {
    checks.push({ id: "short-memo", message: HEURISTIC_MESSAGES["short-memo"] });
  }
  if (!RESULT_PATTERN.test(text)) {
    checks.push({ id: "no-result", message: HEURISTIC_MESSAGES["no-result"] });
  }
  if (!ACTION_PATTERN.test(text)) {
    checks.push({ id: "no-action", message: HEURISTIC_MESSAGES["no-action"] });
  }
  const keywords = extractQuestionKeywords(question);
  const overlap = keywords.filter((k) => keywordInMemo(k, text)).length;
  if (overlap <= 1) {
    checks.push({ id: "low-relevance", message: HEURISTIC_MESSAGES["low-relevance"] });
  }
  if (overtimeSec >= 10) {
    checks.push({ id: "overtime", message: HEURISTIC_MESSAGES.overtime });
  }
  return checks;
}
