import updateLogRaw from "../../docs/UPDATELOG.md?raw";
import { h } from "./dom";
import { openModal } from "./modal";

export type UpdateSection = { date: string; items: string[] };

/**
 * docs/UPDATELOG.md 를 날짜별 섹션으로 나눈다.
 * 화면에는 처음 제작 날짜부터 지금까지 순서대로 보여 주기 위해 오래된 날짜가 먼저 오게 정렬한다.
 */
export function parseUpdateLog(markdown: string): UpdateSection[] {
  const sections: UpdateSection[] = [];
  let current: UpdateSection | null = null;
  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    const heading = line.match(/^##\s+(.+)$/);
    if (heading) {
      current = { date: heading[1].trim(), items: [] };
      sections.push(current);
      continue;
    }
    if (!current) continue;
    const topBullet = line.match(/^[-*]\s+(.*)$/);
    const nestedBullet = line.match(/^\s+[-*]\s+(.*)$/);
    if (topBullet) {
      current.items.push(topBullet[1].trim());
    } else if (nestedBullet && current.items.length > 0) {
      // 들여쓴 하위 목록은 직전 항목에 이어 붙인다.
      current.items[current.items.length - 1] += " " + nestedBullet[1].trim();
    } else if (line.trim() && current.items.length > 0) {
      // 이어지는 설명 줄도 직전 항목에 붙인다.
      current.items[current.items.length - 1] += " " + line.trim();
    }
  }
  return sections
    .filter((s) => s.items.length > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function openUpdatelog(): void {
  const sections = parseUpdateLog(updateLogRaw);
  const content = h(
    "div",
    { class: "updatelog" },
    h(
      "p",
      { class: "updatelog-intro" },
      "처음 설계한 날부터 지금까지 어떤 과정으로 앱이 바뀌었는지 날짜별로 정리했어요.",
    ),
    sections.map((section) =>
      h(
        "section",
        { class: "updatelog-section" },
        h("h3", null, section.date),
        h("ul", null, section.items.map((item) => h("li", null, item))),
      ),
    ),
  );
  openModal({ title: "업데이트 내역", content, size: "md" });
}
