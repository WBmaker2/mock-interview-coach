#!/usr/bin/env node
// 질문 은행(src/data/questions.json) + 질문 팩(src/data/packs.json) 검증 스크립트 — 설계 문서 §4.9 / v2 확장
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const bank = JSON.parse(readFileSync(join(root, "src", "data", "questions.json"), "utf8"));
const packs = JSON.parse(readFileSync(join(root, "src", "data", "packs.json"), "utf8"));

const CATEGORIES = ["motivation", "experience", "collaboration", "growth"];
const FAMILIES = [
  "education", "healthcare", "it", "engineering", "business", "service",
  "media", "art", "public", "environment", "research", "other",
];
const COMPETENCIES = ["소통", "협업", "문제해결", "책임감", "창의성", "리더십", "성실성", "전문성", "도전정신", "배려"];
const FIT_TYPES = ["career", "club", "college", "parttime", "custom"];
const PLACEHOLDERS = ["직업", "직무군", "키워드", "역량"];
const CONDITION_PREFIX = "업무 조건 확인:";
const ALLOWED_CONDITION_PHRASES = [
  "주말·야간 근무와 교대 근무가 가능한가요?",
  "장시간 서서 일하거나 무거운 물건을 드는 업무가 가능한가요?",
];
const FORBIDDEN = [
  ["나이·출생", /나이|연세|몇\s*살|출생|생년월일|태어난\s*(날|해|곳)/],
  ["결혼·출산", /결혼|미혼|기혼|출산|임신|육아|자녀|아이를\s*낳/],
  ["가족·부모", /가족|부모|아버지|어머니|형제|자매|배우자|남편|아내/],
  ["종교", /종교|교회|성당|신앙|믿는\s*종|절에\s*다니/],
  ["정치", /정치|정당|투표|보수|진보/],
  ["출신 지역", /출신|고향|어디에서\s*태어|출생지/],
  ["외모·신체", /외모|용모|얼굴|잘생|예쁜|몸매|신장|몸무게|체중|(?:^|[^가-힣])키(?:가|는|를|의|와|과)?(?:\s|$|[?.])/],
  ["장애·병력", /장애|병력|지병|앓|수술|건강\s*상태|정신질환|복용|혈액형/],
  ["성적 지향·연애", /성적\s*지향|동성애|이성애|연애|애인/],
  ["흡연·음주", /흡연|담배|음주|술자리|술을\s*(마|좋아|즐|드|한\s*잔)/],
  ["재산·신용", /재산|신용|빚|대출|집을\s*소유|차를\s*소유/],
];

const errors = [];
const ids = new Set();
const counts = {};

function bump(key) {
  counts[key] = (counts[key] ?? 0) + 1;
}

function checkTemplate(template, where, err, { conditionCheck = false } = {}) {
  if (typeof template !== "string") {
    err("template 없음");
    return;
  }
  if (template.length < 12 || template.length > 120) err(`template 길이 ${template.length}`);
  for (const m of template.matchAll(/\{([^{}]*)\}/g)) {
    if (!PLACEHOLDERS.includes(m[1])) err(`허용되지 않은 플레이스홀더 {${m[1]}}`);
  }
  const leftover = template.replace(/\{[^{}]*\}/g, "");
  if (/[{}]/.test(leftover)) err("중괄호 불일치");
  let target = template;
  if (conditionCheck !== true && target.trim().startsWith(CONDITION_PREFIX)) {
    err("업무 조건 확인 문항은 conditionCheck: true 표시가 필요합니다");
  }
  if (conditionCheck === true) {
    if (!target.startsWith(CONDITION_PREFIX)) err("conditionCheck 접두사 없음");
    target = target.replace(CONDITION_PREFIX, "");
    let matchedPhrase = false;
    for (const phrase of ALLOWED_CONDITION_PHRASES) {
      if (target.includes(phrase)) {
        matchedPhrase = true;
        target = target.replace(phrase, " ");
      }
    }
    if (!matchedPhrase) err("conditionCheck 허용 문구 없음");
  }
  for (const [label, re] of FORBIDDEN) {
    const m = target.match(re);
    if (m) err(`금지 질문 패턴(${label}): ${m[0]}`);
  }
}

function checkTexts(q, err, { fitRequired }) {
  if (typeof q.intent !== "string") err("intent 없음");
  else if (q.intent.length < 5 || q.intent.length > 60) err(`intent 길이 ${q.intent.length}`);
  if (typeof q.starHint !== "string") err("starHint 없음");
  else if (q.starHint.length < 5 || q.starHint.length > 60) err(`starHint 길이 ${q.starHint.length}`);
  if (q.competencies !== undefined) {
    if (!Array.isArray(q.competencies)) err("competencies 배열 아님");
    else {
      if (q.competencies.length > 3) err("competencies 3개 초과");
      if (new Set(q.competencies).size !== q.competencies.length) err("competencies 중복");
      for (const c of q.competencies) if (!COMPETENCIES.includes(c)) err(`허용 외 역량 태그: ${c}`);
    }
  } else if (fitRequired === "always") {
    err("competencies 없음");
  }
  if (q.fitTypes !== undefined) {
    if (!Array.isArray(q.fitTypes) || q.fitTypes.length === 0) err("fitTypes 비어 있음");
    else {
      if (new Set(q.fitTypes).size !== q.fitTypes.length) err("fitTypes 중복");
      for (const t of q.fitTypes) if (!FIT_TYPES.includes(t)) err(`허용 외 면접 유형: ${t}`);
    }
  } else if (fitRequired === "always") {
    err("fitTypes 비어 있음");
  }
}

/* ---------- 질문 은행 (공통 80 + 직무군 12×12) ---------- */
if (!Array.isArray(bank)) errors.push("질문 은행은 배열이어야 합니다");
bank.forEach((q, i) => {
  const where = q?.id ?? `#${i}`;
  const err = (m) => errors.push(`${where}: ${m}`);
  if (typeof q.id !== "string" || !q.id) err("id 없음");
  else if (ids.has(q.id)) err("id 중복");
  else ids.add(q.id);

  const scopeOk = q.scope === "common" || FAMILIES.includes(q.scope);
  const catOk = CATEGORIES.includes(q.category);
  if (!scopeOk) err(`scope 오류: ${q.scope}`);
  if (!catOk) err(`category 오류: ${q.category}`);

  checkTemplate(q.template, where, err, { conditionCheck: q.conditionCheck === true });
  checkTexts(q, err, { fitRequired: "always" });

  if (scopeOk && catOk) {
    bump(q.scope);
    if (q.scope === "common") bump(`common:${q.category}`);
    else bump(`${q.scope}:${q.category}`);
  }
});

if ((counts.common ?? 0) !== 80) errors.push(`공통 문항 ${counts.common ?? 0}개 (80 필요)`);
for (const c of CATEGORIES) {
  if ((counts[`common:${c}`] ?? 0) !== 20) errors.push(`공통 ${c} ${counts[`common:${c}`] ?? 0}개 (20 필요)`);
}
const familyExpected = { motivation: 2, experience: 5, collaboration: 2, growth: 3 };
const familyTotal = Object.values(familyExpected).reduce((a, b) => a + b, 0);
for (const f of FAMILIES) {
  if ((counts[f] ?? 0) !== familyTotal) errors.push(`직무군 ${f} ${counts[f] ?? 0}개 (${familyTotal} 필요)`);
  for (const c of CATEGORIES) {
    const got = counts[`${f}:${c}`] ?? 0;
    if (got !== familyExpected[c]) errors.push(`직무군 ${f}:${c} ${got}개 (${familyExpected[c]} 필요)`);
  }
}

/* ---------- 질문 팩 (특성화고·대입) ---------- */
let packQuestionCount = 0;
const packIds = new Set();
if (!Array.isArray(packs)) {
  errors.push("질문 팩은 배열이어야 합니다");
} else {
  packs.forEach((pack, pi) => {
    const where = typeof pack?.id === "string" && pack.id ? `pack:${pack.id}` : `pack#${pi}`;
    const err = (m) => errors.push(`${where}: ${m}`);
    if (typeof pack?.id !== "string" || !/^[a-z0-9][a-z0-9-]{1,39}$/.test(pack.id)) err("팩 id 형식 오류");
    else if (packIds.has(pack.id)) err("팩 id 중복");
    else packIds.add(pack.id);
    if (pack?.kind !== "vocational" && pack?.kind !== "college") err("kind는 vocational 또는 college");
    if (typeof pack?.label !== "string" || pack.label.trim().length < 1 || pack.label.length > 30) err("label은 1~30자");
    if (typeof pack?.description !== "string" || pack.description.length > 80) err("description은 80자 이하");
    if (!Array.isArray(pack?.keywords) || pack.keywords.some((k) => typeof k !== "string" || k.length > 20)) {
      err("keywords 형식 오류");
    } else if (pack.kind === "vocational" && pack.keywords.filter((k) => k.trim()).length === 0) {
      err("직무형 팩은 keywords가 1개 이상 필요");
    }
    if (!Array.isArray(pack?.questions) || pack.questions.length < 1 || pack.questions.length > 30) {
      err("questions는 1~30개");
      return;
    }
    pack.questions.forEach((q, qi) => {
      const qwhere = typeof q?.id === "string" && q.id ? q.id : `${where}#q${qi + 1}`;
      const qerr = (m) => errors.push(`${qwhere}: ${m}`);
      if (typeof q.id !== "string" || !q.id) qerr("id 없음");
      else if (ids.has(q.id)) qerr("문항 id 중복");
      else ids.add(q.id);
      if (!CATEGORIES.includes(q.category)) qerr(`category 오류: ${q.category}`);
      checkTemplate(q.template, qwhere, qerr, { conditionCheck: false });
      checkTexts(q, qerr, { fitRequired: "optional" });
      packQuestionCount += 1;
    });
  });
}

if (errors.length > 0) {
  console.error(`질문 검증 실패 (${errors.length}건)`);
  for (const e of errors) console.error(" - " + e);
  process.exit(1);
}

const conditionChecks = bank.filter((q) => q.conditionCheck === true).length;
const vocationalPacks = packs.filter((p) => p.kind === "vocational").length;
const collegePacks = packs.filter((p) => p.kind === "college").length;
console.log(
  `질문 검증 통과: 질문 은행 ${bank.length}문항 (공통 80 + 직무군 ${bank.length - 80}) + 질문 팩 ${packQuestionCount}문항 ` +
    `(특성화고 ${vocationalPacks}팩 · 대입 ${collegePacks}팩) = 총 ${bank.length + packQuestionCount}문항, ` +
    `업무 조건 확인 ${conditionChecks}문항, 금지 패턴 0건`,
);
