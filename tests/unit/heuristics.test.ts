import { describe, expect, it } from "vitest";
import {
  HEURISTIC_MESSAGES,
  extractQuestionKeywords,
  heuristicChecks,
} from "../../src/domain/feedback-heuristics";
import type { SessionQuestion } from "../../src/domain/types";

const QUESTION: SessionQuestion = {
  id: "q1",
  source: "bank",
  bankQuestionId: "healthcare-exp-01",
  category: "experience",
  text: "간호사로서 배려가 필요했던 상황과 내가 한 행동을 말해 주세요.",
  intent: "돌봄 경험과 배려",
  starHint: "상황과 내가 한 행동을 구체적으로 말해 보세요",
  tags: ["배려", "책임감"],
  jobFamily: "healthcare",
};

const GOOD_MEMO =
  "중학교 때 아픈 할머니를 간호하시는 모습을 보고 간호사가 되었습니다. " +
  "배려가 필요했던 상황은 할머니가 병원에 입원했을 때였고, 저는 직접 3개월 동안 매일 1시간씩 " +
  "곁을 지키며 어머니를 도왔습니다. 그 결과 할머니가 10분 더 걸을 수 있게 되었고 " +
  "어려운 사람을 배려하는 책임감을 배웠습니다.";

function ids(memo: string, overtimeSec = 0, q: SessionQuestion = QUESTION): string[] {
  return heuristicChecks(memo, q, overtimeSec).map((c) => c.id);
}

describe("heuristicChecks", () => {
  it("메모가 비어 있으면 확인 점을 만들지 않는다", () => {
    expect(heuristicChecks("", QUESTION, 0)).toEqual([]);
    expect(heuristicChecks("   \n ", QUESTION, 30)).toEqual([]);
  });

  it("충분한 정상 메모에서는 제안이 없다", () => {
    expect(ids(GOOD_MEMO)).toEqual([]);
  });

  it("짧은 메모(공백 제외 120자 미만)는 short-memo", () => {
    const short = "제가 직접 간호사 경험을 했고 배려했습니다. 결과는 좋았습니다.";
    expect(short.replace(/\s/g, "").length).toBeLessThan(120);
    expect(ids(short)).toContain("short-memo");
    expect(HEURISTIC_MESSAGES["short-memo"]).toBe(
      "메모가 짧아요. 상황·행동·결과를 한 줄씩 더 적어 보세요.",
    );
  });

  it("숫자·기간·변화 단서가 없으면 no-result", () => {
    const memo = GOOD_MEMO.replace("3개월", "오랜").replace("1시간씩", "자주").replace("10분", "조금").replace("매일", "꾸준히").replace("그 결과", "그래서").replace("때문", "통해서");
    // '등', '늘', '줄', '명', '시간', '%' 도 없도록 단어를 바꾼다
    const noResult = memo
      .replace(/할머니가/g, "어르신이")
      .replace(/어머니를/g, "보호자를")
      .replace(/했습니다/g, "했어요")
      .replace(/되었고/g, "됐고")
      .replace(/배웠습니다/g, "배웠어요");
    expect(noResult).not.toMatch(/\d|명|%|시간|등|늘|줄/);
    expect(ids(noResult)).toContain("no-result");
    expect(ids(GOOD_MEMO)).not.toContain("no-result");
  });

  it("숫자·%·명·변화 단서가 하나라도 있으면 no-result가 아니다", () => {
    for (const clue of ["3명", "20%", "2시간", "늘었다", "줄었다", "10점"]) {
      expect(ids(GOOD_MEMO + ` ${clue}`)).not.toContain("no-result");
    }
  });

  it("내가 한 행동 표현이 없으면 no-action", () => {
    const passive = GOOD_MEMO.replace(/제가|저는|직접|했|만들|도왔|해결/g, "그냥");
    expect(ids(passive)).toContain("no-action");
    expect(ids(GOOD_MEMO)).not.toContain("no-action");
  });

  it("1인칭·행동 단서 단어가 있으면 no-action이 아니다", () => {
    for (const clue of ["제가", "저는", "직접", "했", "만들", "도왔", "해결"]) {
      const base = "배려 상황 행동 결과 10분 3개월 ".repeat(12);
      expect(ids(`${base} ${clue} 노력`)).not.toContain("no-action");
    }
  });

  it("질문 핵심 키워드와 겹침이 1개 이하면 low-relevance", () => {
    const unrelated =
      "저는 어릴 때부터 축구를 좋아했습니다. 매일 2시간씩 연습해서 3개월 만에 5명의 친구와 팀을 만들었고 " +
      "대회에서 2등을 했습니다. 그 결과 협동심을 배웠고 꾸준히 노력하는 태도를 갖게 되었습니다. 앞으로도 열심히 하겠습니다.";
    const checks = heuristicChecks(unrelated, QUESTION, 0);
    expect(checks.map((c) => c.id)).toContain("low-relevance");
    expect(checks.find((c) => c.id === "low-relevance")?.message).toBe(
      "질문에서 묻는 것에 맞춰 답했는지 확인해 보세요.",
    );
    expect(ids(GOOD_MEMO)).not.toContain("low-relevance");
  });

  it("10초 초과는 overtime 문장을 추가한다", () => {
    expect(ids(GOOD_MEMO, 9)).not.toContain("overtime");
    expect(ids(GOOD_MEMO, 10)).toContain("overtime");
    expect(ids(GOOD_MEMO, 25)).toContain("overtime");
    const msg = heuristicChecks(GOOD_MEMO, QUESTION, 12).find((c) => c.id === "overtime")?.message;
    expect(msg).toBe("시간을 10초 넘겼어요. 핵심부터 말하는 연습을 해 봐요.");
  });

  it("여러 문제가 동시에 있으면 표 순서대로 안내한다", () => {
    const checks = ids("그냥 짧게 썼어요", 15);
    expect(checks).toEqual(["short-memo", "no-result", "no-action", "low-relevance", "overtime"]);
  });

  it("질문 키워드 추출은 조사·일반어를 걸러낸다", () => {
    const keywords = extractQuestionKeywords(QUESTION);
    expect(keywords).toContain("간호사");
    expect(keywords).toContain("배려");
    expect(keywords).toContain("상황");
    expect(keywords).toContain("행동");
    expect(keywords).toContain("책임감");
    expect(keywords).not.toContain("말해");
    expect(keywords).not.toContain("주세요");
    expect(keywords).not.toContain("내가");
  });

  it("점수·등급 같은 표현은 만들지 않는다", () => {
    for (const memo of [GOOD_MEMO, "짧음", "그냥 짧게 썼어요"]) {
      for (const check of heuristicChecks(memo, QUESTION, 12)) {
        expect(check.message).not.toMatch(/점수|등급|합격|순위/);
      }
    }
  });
});
