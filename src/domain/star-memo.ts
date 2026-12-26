/** STAR 구조화 메모: 답변 메모를 상황(S)·과제(T)·행동(A)·결과(R) 4칸으로 나눠 쓰고 하나로 합친다. */

export type StarMemoKey = "s" | "t" | "a" | "r";
export type StarMemoFields = Record<StarMemoKey, string>;

export const STAR_MEMO_ITEMS: { key: StarMemoKey; label: string; desc: string; placeholder: string }[] = [
  { key: "s", label: "상황", desc: "어떤 상황이었나요?", placeholder: "언제, 어디서, 어떤 상황이었는지 적어 보세요." },
  { key: "t", label: "과제", desc: "무엇을 해결해야 했나요?", placeholder: "내가 맡은 일이나 해결해야 했던 문제를 적어 보세요." },
  { key: "a", label: "행동", desc: "내가 직접 한 행동은?", placeholder: "내가 직접 한 행동을 구체적으로 적어 보세요." },
  { key: "r", label: "결과", desc: "결과는 어땠나요?", placeholder: "달라진 점이나 결과를 숫자·변화로 적어 보세요." },
];

export const STAR_MEMO_MAX = 1000;

export function emptyStarMemo(): StarMemoFields {
  return { s: "", t: "", a: "", r: "" };
}

const LABEL_TO_KEY: Record<string, StarMemoKey> = {
  상황: "s",
  과제: "t",
  행동: "a",
  결과: "r",
};

/** "[상황] ..." 형식으로 저장된 메모를 4칸으로 나눈다. 형식이 아니면 전체를 상황 칸에 둔다. */
export function parseStructuredMemo(memo: string): StarMemoFields {
  const clean = String(memo ?? "").replace(/\r\n/g, "\n");
  const lines = clean.split("\n");
  const fields = emptyStarMemo();
  let current: StarMemoKey | null = null;
  let foundLabel = false;
  const leading: string[] = [];

  for (const line of lines) {
    const match = line.match(/^\[(상황|과제|행동|결과)\]\s?(.*)$/);
    if (match) {
      foundLabel = true;
      current = LABEL_TO_KEY[match[1]];
      fields[current] = fields[current] ? `${fields[current]}\n${match[2]}` : match[2];
    } else if (current) {
      fields[current] = fields[current] ? `${fields[current]}\n${line}` : line;
    } else {
      leading.push(line);
    }
  }
  if (!foundLabel) {
    return { ...emptyStarMemo(), s: clean };
  }
  const prefix = leading.join("\n").trim();
  if (prefix) fields.s = fields.s ? `${prefix}\n${fields.s}` : prefix;
  return fields;
}

/** 4칸을 "[상황] ..." 형식의 한 메모로 합친다 (최대 1,000자). */
export function composeStructuredMemo(fields: StarMemoFields, maxLen = STAR_MEMO_MAX): string {
  const parts: string[] = [];
  for (const item of STAR_MEMO_ITEMS) {
    const value = String(fields[item.key] ?? "").trim();
    if (value) parts.push(`[${item.label}] ${value}`);
  }
  const joined = parts.join("\n");
  return joined.length > maxLen ? joined.slice(0, maxLen) : joined;
}
