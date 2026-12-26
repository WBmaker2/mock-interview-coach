import type { AiFeedback } from "./types";

/**
 * 답변 메모에서 자해·폭력·학대·위기 단서를 1차로 감지한다.
 * AI 요청 전에 한 번 더 확인하고 도움 안내를 보여 주기 위한 보완 장치이며, 상담·진단을 대신하지 않는다.
 */
export const CRISIS_RULES: { id: string; pattern: RegExp }[] = [
  {
    id: "self-harm",
    pattern: /자살|자해|죽고\s*싶|죽어\s*버리|살기\s*싫|살고\s*싶지\s*않|목숨을\s*끊|스스로\s*목숨|사라지고\s*싶/,
  },
  {
    id: "violence",
    pattern: /폭력|폭행|때렸|맞았|맞고\s*있|죽이겠|위협|흉기|칼로\s*찌/,
  },
  {
    id: "abuse",
    pattern: /학대|성추행|성폭력|성희롱|가정폭력|방치/,
  },
  {
    id: "bullying",
    pattern: /왕따|집단따돌림|괴롭힘|자퇴하고\s*싶|학교\s*가기\s*싫/,
  },
  {
    id: "runaway",
    pattern: /가출|집을\s*나가|집에\s*들어가기\s*싫/,
  },
];

export const CRISIS_GUIDANCE_TITLE = "힘든 이야기가 나와서 피드백을 멈췄어요.";
export const CRISIS_GUIDANCE =
  "가까운 어른·선생님과 이야기해 주세요. 이 메모는 연습 통계나 다음 연습 목표에 반영하지 않아요.";
export const CRISIS_LOCAL_NOTE =
  "AI로 보내지 않았어요. 힘든 이야기가 담겨 있다면 가까운 어른·선생님과 이야기해 주세요.";

export function detectCrisis(text: string): boolean {
  const clean = String(text ?? "");
  if (!clean.trim()) return false;
  return CRISIS_RULES.some((rule) => rule.pattern.test(clean));
}

/** 로컬 감지로 AI 요청을 멈췄을 때 저장하는 위기 안내용 피드백 */
export function createConcernFeedback(model = "local-safety"): AiFeedback {
  return {
    strengths: [],
    improvements: [],
    starGaps: [],
    followUpQuestion: "",
    safety: "concern",
    model,
    promptVersion: 1,
    createdAt: Date.now(),
  };
}
