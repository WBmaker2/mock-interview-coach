import { describe, expect, it } from "vitest";
import updateLogRaw from "../../docs/UPDATELOG.md?raw";
import { parseUpdateLog } from "../../src/ui/updatelog";

describe("parseUpdateLog", () => {
  it("날짜별 섹션을 오래된 날짜부터 순서대로 정리한다", () => {
    const md = [
      "# 업데이트 내역",
      "",
      "## 2026-12-28",
      "- 나중에 추가한 기능",
      "  - 세부 설명",
      "",
      "## 2026-12-26",
      "- 첫 설계",
      "  이어지는 설명 줄",
      "- 두 번째 항목",
    ].join("\n");
    const sections = parseUpdateLog(md);
    expect(sections.map((s) => s.date)).toEqual(["2026-12-26", "2026-12-28"]);
    expect(sections[0].items).toEqual(["첫 설계 이어지는 설명 줄", "두 번째 항목"]);
    expect(sections[1].items).toEqual(["나중에 추가한 기능 세부 설명"]);
  });

  it("항목이 없는 섹션은 버린다", () => {
    expect(parseUpdateLog("## 2026-12-26\n\n## 2026-12-27\n- 항목")).toEqual([
      { date: "2026-12-27", items: ["항목"] },
    ]);
  });

  it("실제 docs/UPDATELOG.md에 날짜별 기록이 있다", () => {
    const sections = parseUpdateLog(updateLogRaw);
    expect(sections.length).toBeGreaterThanOrEqual(1);
    expect(sections[0].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(sections[0].items.length).toBeGreaterThan(0);
  });
});
