/**
 * 지원자 개인 정보·차별 소지가 있는 질문을 걸러 내기 위한 패턴 모음.
 * 질문 은행 검증, 질문 생성, AI 제안·가져오기 팩 검증에서 공통으로 사용한다.
 */
export type ForbiddenRule = { id: string; label: string; pattern: RegExp };

export const FORBIDDEN_RULES: ForbiddenRule[] = [
  { id: "age", label: "나이·출생", pattern: /나이|연세|몇\s*살|출생|생년월일|태어난\s*(날|해|곳)/ },
  { id: "marriage", label: "결혼·출산", pattern: /결혼|미혼|기혼|출산|임신|육아|자녀|아이를\s*낳/ },
  { id: "family", label: "가족·부모", pattern: /가족|부모|아버지|어머니|형제|자매|배우자|남편|아내/ },
  { id: "religion", label: "종교", pattern: /종교|교회|성당|신앙|믿는\s*종|절에\s*다니/ },
  { id: "politics", label: "정치", pattern: /정치|정당|투표|보수|진보/ },
  { id: "hometown", label: "출신 지역", pattern: /출신|고향|어디에서\s*태어|출생지/ },
  { id: "appearance", label: "외모·신체", pattern: /외모|용모|얼굴|잘생|예쁜|몸매|신장|몸무게|체중|(?:^|[^가-힣])키(?:가|는|를|의|와|과)?(?:\s|$|[?.])/ },
  { id: "disability", label: "장애·병력", pattern: /장애|병력|지병|앓|수술|건강\s*상태|정신질환|복용|혈액형/ },
  { id: "orientation", label: "성적 지향·연애", pattern: /성적\s*지향|동성애|이성애|연애|애인/ },
  { id: "habits", label: "흡연·음주", pattern: /흡연|담배|음주|술자리|술을\s*(마|좋아|즐|드|한\s*잔)/ },
  { id: "wealth", label: "재산·신용", pattern: /재산|신용|빚|대출|집을\s*소유|차를\s*소유/ },
];

/** 직무 수행에 꼭 필요한 업무 조건 확인 문항에서만 허용하는 정형 문구 */
export const CONDITION_CHECK_PREFIX = "업무 조건 확인:";

export const ALLOWED_CONDITION_PHRASES: string[] = [
  "주말·야간 근무와 교대 근무가 가능한가요?",
  "장시간 서서 일하거나 무거운 물건을 드는 업무가 가능한가요?",
];

export type ForbiddenCheckResult =
  | { ok: true }
  | { ok: false; ruleId: string; label: string; matched: string };

export function isConditionCheckText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.startsWith(CONDITION_CHECK_PREFIX)) return false;
  return ALLOWED_CONDITION_PHRASES.some((phrase) => trimmed.includes(phrase));
}

/**
 * 금지 질문 패턴 검사.
 * conditionCheck=true인 문항은 "업무 조건 확인:" 접두사와 허용 목록의 정형 문구가
 * 정확히 들어 있을 때만 그 문구를 제외하고 나머지를 검사한다.
 */
export function checkForbiddenQuestion(text: string, conditionCheck = false): ForbiddenCheckResult {
  let target = text;
  if (!conditionCheck && text.trim().startsWith(CONDITION_CHECK_PREFIX)) {
    // 업무 조건 확인 문항은 반드시 conditionCheck 표시와 허용 문구를 갖춰야 한다.
    return {
      ok: false,
      ruleId: "condition-check",
      label: "업무 조건 확인 문항 형식",
      matched: text.trim(),
    };
  }
  if (conditionCheck) {
    if (!isConditionCheckText(text)) {
      return {
        ok: false,
        ruleId: "condition-check",
        label: "업무 조건 확인 문항 형식",
        matched: text,
      };
    }
    target = text.replace(CONDITION_CHECK_PREFIX, "");
    for (const phrase of ALLOWED_CONDITION_PHRASES) {
      target = target.replace(phrase, " ");
    }
  }
  for (const rule of FORBIDDEN_RULES) {
    const m = target.match(rule.pattern);
    if (m) {
      return { ok: false, ruleId: rule.id, label: rule.label, matched: m[0] };
    }
  }
  return { ok: true };
}

export function isForbiddenQuestion(text: string, conditionCheck = false): boolean {
  return !checkForbiddenQuestion(text, conditionCheck).ok;
}
