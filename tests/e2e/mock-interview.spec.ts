import { expect, test } from "@playwright/test";
import {
  BASE,
  LONG_MEMO,
  finishAnswer,
  gotoSetupAndGenerate,
  installMocks,
  skipPrepIfShown,
  startPracticeFromPreview,
} from "./helpers";

test.describe("모의 면접 코치 기본 흐름", () => {
  test("홈 → 설정(진로·직업·간호사·배려·전문성·8문항·60초/15초) → 질문 세트 8개 생성 → 분류 배분·카드 내용 확인", async ({
    page,
  }) => {
    const external: string[] = [];
    page.on("request", (req) => {
      const url = req.url();
      if (!url.startsWith(BASE) && !url.startsWith("data:") && !url.startsWith("blob:")) {
        external.push(url);
      }
    });

    await page.goto(`${BASE}/#/home`);
    await expect(page.getByRole("heading", { level: 1, name: "모의 면접 코치" })).toBeVisible();
    await expect(page.getByText("면접 연습은 평가가 아니에요.")).toBeVisible();
    await expect(page.getByText("아직 연습 기록이 없어요")).toBeVisible();

    await page.getByRole("link", { name: /새 면접 연습 시작/ }).click();
    await expect(page.locator("h1.page-title")).toHaveText("새 면접 연습");

    // 면접 유형별 역량 제안은 강제하지 않고 제안만 한다
    await page.locator('input[name="interviewType"][value="club"]').check();
    await expect(page.locator(".suggest-line")).toContainText("리더십 · 소통 · 책임감");
    await page.getByRole("button", { name: "제안 역량 넣기" }).click();
    await expect(page.locator(".chip-check input:checked")).toHaveCount(3);
    // 3개를 고르면 나머지는 비활성화된다
    await expect(page.locator('input[name="competencies"][value="성실성"]')).toBeDisabled();

    // 진로·직업 면접으로 바꾸고 배려·전문성만 남긴다
    await page.locator('input[name="interviewType"][value="career"]').check();
    for (const c of ["리더십", "소통", "책임감"]) {
      await page.locator(`input[name="competencies"][value="${c}"]`).uncheck();
    }
    await page.locator('input[name="competencies"][value="배려"]').check();
    await page.locator('input[name="competencies"][value="전문성"]').check();
    await expect(page.locator(".field-foot .counter").first()).toHaveText("2/3 선택");

    // 직업 추천 칩
    await page.getByRole("button", { name: "간호사", exact: true }).click();
    await expect(page.locator("#job-input")).toHaveValue("간호사");
    await expect(page.locator("#job-counter")).toHaveText("3/30");

    // 기본값 확인
    await expect(page.locator("#answer-sec")).toHaveValue("60");
    await expect(page.locator("#prep-sec")).toHaveValue("15");
    await expect(page.locator("#question-count")).toHaveValue("8");

    await page.getByRole("button", { name: /질문 세트 만들기/ }).click();
    await expect(page.locator("h1.page-title")).toHaveText("질문 세트 (8문항)");
    await expect(page.locator(".qset-card")).toHaveCount(8);

    // 요약: 유형·직업·역량·균형·분류별 개수
    await expect(page.locator(".qset-overview")).toContainText("8문항");
    await expect(page.locator(".qset-overview")).toContainText("진로·직업 면접");
    await expect(page.locator(".qset-overview")).toContainText("간호사");
    await expect(page.locator(".qset-overview")).toContainText("배려");
    await expect(page.locator(".qset-overview")).toContainText("2/3/2/1");
    const pills = page.locator(".balance-pill");
    await expect(pills.nth(0)).toContainText("지원 동기·직무");
    await expect(pills.nth(0)).toContainText("2");
    await expect(pills.nth(1)).toContainText("경험·상황");
    await expect(pills.nth(1)).toContainText("3");
    await expect(pills.nth(2)).toContainText("협업·갈등");
    await expect(pills.nth(2)).toContainText("2");
    await expect(pills.nth(3)).toContainText("성장·마무리");
    await expect(pills.nth(3)).toContainText("1");

    // 카드마다 분류·질문·의도·STAR 힌트가 있다
    const cards = page.locator(".qset-card");
    const count = await cards.count();
    const order = ["지원 동기·직무", "지원 동기·직무", "경험·상황", "경험·상황", "경험·상황", "협업·갈등", "협업·갈등", "성장·마무리"];
    for (let i = 0; i < count; i++) {
      const card = cards.nth(i);
      await expect(card.locator(".qset-text")).not.toBeEmpty();
      await expect(card).toContainText("의도");
      await expect(card).toContainText("STAR 힌트");
      await expect(card.locator(".qset-badges")).toContainText(order[i]);
      const len = (await card.locator(".qset-text").textContent())!.length;
      expect(len).toBeLessThanOrEqual(120);
    }
    // 간호사 직무군 질문이 포함된다
    const allText = (await cards.allTextContents()).join("\n");
    expect(allText).toMatch(/보건·의료|환자|의료/);
    // 플레이스홀더가 남지 않는다
    expect(allText).not.toMatch(/\{(직업|직무군|키워드|역량)\}/);

    // 외부 요청 없음
    expect(external).toEqual([]);
  });

  test("공고 붙여넣기: 개인정보 경고·확인 체크·키워드 질문 반영", async ({ page }) => {
    await page.goto(`${BASE}/#/setup`);
    await page.locator("#job-input").fill("간호사");
    await page
      .locator("#posting-input")
      .fill("신입 간호사 모집. 환자 돌봄, 고객 응대, 안전 수칙 준수. 협업과 고객 응대 역량을 중요하게 봅니다. 협업 정신. 연락처 010-1234-5678, hr@example.com");
    // 이메일·전화번호가 있으면 즉시 경고
    await expect(page.locator("#posting-pii")).toBeVisible();
    await expect(page.locator("#posting-pii")).toContainText("이름·연락처");
    await page.locator("#posting-confirm").check();
    await page.getByRole("button", { name: /질문 세트 만들기/ }).click();
    // 저장·생성되지 않고 설정 화면에 머문다
    await expect(page.locator("h1.page-title")).toHaveText("새 면접 연습");
    await expect(page.locator(".form-error")).toContainText("개인정보");

    // 개인정보를 지우면 확인 체크 후 진행된다
    await page
      .locator("#posting-input")
      .fill("신입 간호사 모집. 환자 돌봄, 고객 응대, 안전 수칙 준수. 협업과 고객 응대 역량을 중요하게 봅니다. 협업 정신.");
    await expect(page.locator("#posting-pii")).toBeHidden();
    await page.locator("#posting-confirm").check();
    await page.locator("#question-count").selectOption("5");
    await page.getByRole("button", { name: /질문 세트 만들기/ }).click();
    await expect(page.locator("h1.page-title")).toHaveText("질문 세트 (5문항)");
    await expect(page.locator(".qset-overview")).toContainText("공고 키워드 질문 2개");
    const postingCards = page.locator(".qset-card").filter({ has: page.locator(".badge-source-posting") });
    await expect(postingCards).toHaveCount(2);
    const postingTexts = (await postingCards.allTextContents()).join("\n");
    expect(postingTexts).toContain("협업");
    expect(postingTexts).toContain("고객 응대");
    await expect(postingCards.nth(0)).toContainText("경험·상황");
    await expect(postingCards.nth(1)).toContainText("성장·마무리");
    await expect(page.locator(".qset-card")).toHaveCount(5);

    // 확인 체크 없이 공고를 붙여넣으면 반영하지 않고 안내한다
    await page.goto(`${BASE}/#/setup`);
    await page.locator("#posting-input").fill("협업과 안전을 중요하게 봅니다.");
    await page.getByRole("button", { name: /질문 세트 만들기/ }).click();
    await expect(page.locator("h1.page-title")).toHaveText("새 면접 연습");
    await expect(page.locator("#posting-confirm-error")).toBeVisible();
  });

  test("다른 질문 조합·교체·삭제·순서 변경·질문 은행 추가 후 연습 시작", async ({ page }) => {
    await gotoSetupAndGenerate(page, { job: "간호사", competencies: ["배려", "전문성"], count: 8 });
    const texts = () => page.locator(".qset-card .qset-text").allTextContents();
    const initial = await texts();

    // 다른 질문 조합
    await page.getByRole("button", { name: "다른 질문 조합" }).click();
    await expect.poll(async () => (await texts()).join("|")).not.toBe(initial.join("|"));
    const second = await texts();
    expect(second).toHaveLength(8);
    await page.getByRole("button", { name: "다른 질문 조합" }).click();
    await expect.poll(async () => (await texts()).join("|")).not.toBe(second.join("|"));

    // 교체: 같은 분류 후보 5개 중 고르기
    const beforeReplace = await texts();
    const firstCard = page.locator(".qset-card").first();
    await firstCard.getByRole("button", { name: "교체" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("radio")).toHaveCount(5);
    const candidateText = (await dialog.locator(".radio-body strong").nth(1).textContent())!;
    await dialog.getByRole("radio").nth(1).check();
    await dialog.getByRole("button", { name: "이 질문으로 교체" }).click();
    await expect(dialog).toBeHidden();
    const afterReplace = await texts();
    expect(afterReplace[0]).toBe(candidateText);
    expect(afterReplace[0]).not.toBe(beforeReplace[0]);
    // 교체 후보는 같은 분류(지원 동기·직무)에서 나온다
    await expect(page.locator(".qset-card").first().locator(".qset-badges")).toContainText("지원 동기·직무");

    // 순서 변경: 2번 질문을 위로
    const beforeMove = await texts();
    await page.getByRole("button", { name: "2번 질문 위로 이동" }).click();
    const afterMove = await texts();
    expect(afterMove[0]).toBe(beforeMove[1]);
    expect(afterMove[1]).toBe(beforeMove[0]);
    await expect(page.getByRole("button", { name: "1번 질문 위로 이동" })).toBeDisabled();

    // 삭제: 최소 3문항까지
    for (let i = 0; i < 5; i++) {
      await page.locator(".qset-card").first().getByRole("button", { name: "삭제" }).click();
    }
    await expect(page.locator(".qset-card")).toHaveCount(3);
    await expect(page.locator(".qset-card").first().getByRole("button", { name: "삭제" })).toBeDisabled();

    // 질문 은행에서 추가
    await page.getByRole("button", { name: "질문 은행에서 추가" }).click();
    const addDialog = page.getByRole("dialog");
    await expect(addDialog).toBeVisible();
    await addDialog.locator("#add-category").selectOption("experience");
    await addDialog.locator("#add-search").fill("갈등");
    const addBtn = addDialog.locator(".bank-row .btn").first();
    await expect(addBtn).toBeEnabled();
    const addedText = (await addDialog.locator(".bank-row-text").first().textContent())!;
    await addBtn.click();
    await expect(addDialog).toBeHidden();
    await expect(page.locator(".qset-card")).toHaveCount(4);
    expect(await texts()).toContain(addedText);

    // 이미 있는 질문은 추가 버튼이 비활성화된다
    await page.getByRole("button", { name: "질문 은행에서 추가" }).click();
    const addDialog2 = page.getByRole("dialog");
    await addDialog2.locator("#add-search").fill("갈등");
    await expect(addDialog2.locator(".bank-row .btn").first()).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(addDialog2).toBeHidden();

    // 연습 시작 → 4문항 진행 화면 (미리보기의 첫 질문이 그대로 나온다)
    const finalTexts = await texts();
    expect(finalTexts).toHaveLength(4);
    await startPracticeFromPreview(page);
    await expect(page.locator(".iv-progress")).toContainText("1 / 4");
    await expect(page.locator(".q-big")).toHaveText(finalTexts[0]);
  });

  test("가짜 시계: 준비 15초 → 자동 답변 시작, 60초 종료 배너·차임·TTS, 8초 초과 후 마치면 +8초 기록, 다시 하기", async ({
    page,
  }) => {
    await installMocks(page, { speech: true, chime: true });
    const startTime = new Date("2026-12-26T10:00:00");
    await page.clock.install({ time: startTime });
    await page.clock.pauseAt(startTime);

    await gotoSetupAndGenerate(page, {
      job: "간호사",
      competencies: ["배려", "전문성"],
      count: 5,
      answerSec: 60,
      prepSec: 15,
      mockInterviewer: true,
      tts: true,
      chime: true,
    });
    await startPracticeFromPreview(page);

    // 준비 시간 15초
    await expect(page.locator(".timer-digits")).toHaveText("00:15");
    await expect(page.locator(".phase-banner")).toContainText("준비 시간이에요");
    await expect(page.locator(".iv-progress")).toContainText("1 / 5");
    await expect(page.locator(".answer-finish-btn")).toBeHidden();
    await expect(page.locator(".skip-prep-btn")).toBeVisible();

    // 질문 읽기 버튼(TTS 수동)
    const questionText = (await page.locator(".q-big").textContent())!;
    await page.getByRole("button", { name: "질문 읽어주기" }).click();
    expect(await page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken)).toContain(questionText);

    // 14초 뒤 아직 준비 단계
    await page.clock.runFor(14_000);
    await expect(page.locator(".timer-digits")).toHaveText("00:01");
    await expect(page.locator(".phase-banner")).toContainText("준비 시간이에요");
    expect(await page.evaluate(() => (window as unknown as { __chimeCount: number }).__chimeCount)).toBe(0);

    // 15초: 자동으로 답변 시작
    await page.clock.runFor(1_000);
    await expect(page.locator(".phase-banner")).toHaveText("답변을 시작하세요!");
    await expect(page.locator(".timer-digits")).toHaveText("01:00");
    await expect(page.locator(".answer-finish-btn")).toBeVisible();
    await expect(page.locator(".skip-prep-btn")).toBeHidden();
    await expect(page.locator(".answer-finish-btn")).toBeFocused();
    expect(await page.evaluate(() => (window as unknown as { __chimeCount: number }).__chimeCount)).toBe(0);

    // 60초 종료: 배너·차임 1회·TTS 1회·초과 표시 시작
    await page.clock.runFor(60_000);
    await expect(page.locator(".phase-banner")).toContainText("시간이 끝났어요. 계속 말해도 괜찮아요.");
    await expect(page.locator(".overtime-text")).toBeVisible();
    await expect(page.locator(".overtime-text")).toHaveText("시간 초과 +0초");
    await expect(page.locator(".timer-digits")).toHaveText("00:00");
    expect(await page.evaluate(() => (window as unknown as { __chimeCount: number }).__chimeCount)).toBe(1);
    expect(await page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken)).toContain("시간이 끝났습니다");
    // 답변 마치기 버튼은 그대로 있어 강제 종료하지 않는다
    await expect(page.locator(".answer-finish-btn")).toBeVisible();

    // 1초 더 지나도 차임·TTS는 다시 울리지 않는다
    await page.clock.runFor(1_000);
    expect(await page.evaluate(() => (window as unknown as { __chimeCount: number }).__chimeCount)).toBe(1);
    await page.clock.runFor(7_000);
    await expect(page.locator(".overtime-text")).toHaveText("시간 초과 +8초");

    // 8초 초과 시점에 답변 마치기
    await page.locator(".answer-finish-btn").click();
    await expect(page.locator(".review-screen")).toBeVisible();
    await expect(page.locator(".answer-summary")).toContainText("답변 시간 68초");
    await expect(page.locator(".answer-summary")).toContainText("시간 초과 +8초");

    // 메모·STAR를 남긴 뒤 이 질문 다시 하기
    await page.locator("#answer-memo").fill("다시 하기 전에 쓴 메모");
    await page.locator('input[name="star-s"]').check();
    await page.getByRole("button", { name: "이 질문 다시 하기" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("이 질문을 처음부터 다시 할까요?");
    await dialog.getByRole("button", { name: "다시 하기" }).click();
    await expect(page.locator(".interview-screen")).toBeVisible();
    await expect(page.locator(".timer-digits")).toHaveText("00:15");

    // 다시 하면 준비 건너뛰기 → 3초 답변 → 기록 초기화 확인
    await page.locator(".skip-prep-btn").click();
    await expect(page.locator(".phase-banner")).toHaveText("답변을 시작하세요!");
    await page.clock.runFor(3_000);
    await expect(page.locator(".timer-digits")).toHaveText("00:57");
    await page.locator(".answer-finish-btn").click();
    await expect(page.locator(".review-screen")).toBeVisible();
    await expect(page.locator(".answer-summary")).toContainText("답변 시간 3초");
    await expect(page.locator(".answer-summary")).toContainText("시간 초과 없음");
    await expect(page.locator("#answer-memo")).toHaveValue("");
    await expect(page.locator('input[name="star-s"]')).not.toBeChecked();
  });

  test("메모·STAR·자기 리뷰 저장 → 규칙 기반 확인 점 → 다음 질문 → 완료 → 리포트·목표", async ({
    page,
  }) => {
    await gotoSetupAndGenerate(page, {
      job: "간호사",
      competencies: ["배려", "책임감"],
      count: 5,
      answerSec: 60,
      prepSec: 0,
    });
    await startPracticeFromPreview(page);
    // 준비 0초: 곧바로 답변 시작
    await expect(page.locator(".phase-banner")).toHaveText("답변을 시작하세요!");
    await expect(page.locator(".timer-digits")).toHaveText("01:00");
    await finishAnswer(page);

    // 짧고 질문과 무관한 메모 → 확인 점 여러 개
    await page.locator("#answer-memo").fill("그냥 짧게 썼어요");
    const items = page.locator(".heuristic-item");
    await expect(items.filter({ hasText: "메모가 짧아요" })).toBeVisible();
    await expect(items.filter({ hasText: "결과를 숫자나 변화로" })).toBeVisible();
    await expect(items.filter({ hasText: "내가 직접 한 행동" })).toBeVisible();
    await expect(items.filter({ hasText: "질문에서 묻는 것에 맞춰" })).toBeVisible();
    await expect(page.locator(".heuristic-note")).toContainText("정확한 평가가 아니에요");

    // 긴 메모를 쓰면 규칙 기반 확인 결과가 세션의 질문에 맞춰 다시 계산된다
    await page.locator("#answer-memo").fill(LONG_MEMO);
    await expect(page.locator("#memo-count")).toHaveText(`${LONG_MEMO.length} / 1,000자`);
    const draftQuestion = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open("mock-interview-coach");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const sessions = await new Promise<Array<{ questions: Array<{ text: string; tags: string[] }>; runs: Array<{ answered: boolean }> }>>(
        (resolve, reject) => {
          const tx = db.transaction("sessions", "readonly");
          const req = tx.objectStore("sessions").getAll();
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        },
      );
      const draft = sessions.find((s) => s.runs.some((r) => r.answered));
      db.close();
      return draft?.questions[0] ?? null;
    });
    expect(draftQuestion).not.toBeNull();
    // 긴 메모에서 short-memo/no-result/no-action은 사라진다
    await expect(items.filter({ hasText: "메모가 짧아요" })).toHaveCount(0);
    await expect(items.filter({ hasText: "결과를 숫자나 변화로" })).toHaveCount(0);
    await expect(items.filter({ hasText: "내가 직접 한 행동" })).toHaveCount(0);

    // STAR 체크·자기 리뷰
    for (const key of ["s", "t", "a", "r"]) {
      await page.locator(`input[name="star-${key}"]`).check();
    }
    await page.locator("#self-review").fill("다음엔 결과를 숫자로 말해 보자");
    // 메모를 1,000자로 제한
    await page.locator("#answer-memo").fill("가".repeat(1005));
    await expect(page.locator("#answer-memo")).toHaveValue("가".repeat(1000));
    await expect(page.locator("#memo-count")).toHaveText("1000 / 1,000자");
    await page.locator("#answer-memo").fill(LONG_MEMO);

    // 다음 질문 → 두 번째 질문은 답하고, 세 번째에서 '여기서 연습 마치기'
    await page.getByRole("button", { name: /다음 질문/ }).click();
    await expect(page.locator(".interview-screen")).toBeVisible();
    await expect(page.locator(".iv-progress")).toContainText("2 / 5");
    await finishAnswer(page);
    await page.locator("#answer-memo").fill("두 번째 질문에는 짧게 답했습니다.");
    await page.locator('input[name="star-s"]').check();
    await page.getByRole("button", { name: /다음 질문/ }).click();
    await expect(page.locator(".iv-progress")).toContainText("3 / 5");
    await skipPrepIfShown(page);
    await page.getByRole("button", { name: "답변 마치기" }).click();
    await expect(page.locator(".review-screen")).toBeVisible();

    // 이전 질문으로 돌아가도 기록이 유지된다
    await page.getByRole("button", { name: "이전 질문" }).click();
    await expect(page.locator(".iv-progress")).toContainText("2 / 5");
    await expect(page.locator("#answer-memo")).toHaveValue("두 번째 질문에는 짧게 답했습니다.");
    await page.getByRole("button", { name: /다음 질문/ }).click();

    // 여기서 연습 마치기 → 미답변 확인 모달
    await page.getByRole("button", { name: "여기서 연습 마치기" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("아직 답하지 않은 질문이 2개 있어요");
    await dialog.getByRole("button", { name: "계속 연습하기" }).click();
    await expect(dialog).toBeHidden();
    await page.getByRole("button", { name: "여기서 연습 마치기" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "리포트 만들기" }).click();

    // 리포트
    await expect(page.locator(".report-paper")).toBeVisible();
    await expect(page.locator(".report-meta")).toContainText("진로·직업 면접");
    await expect(page.locator(".report-meta")).toContainText("간호사");
    await expect(page.locator(".report-meta")).toContainText("5문항");
    await expect(page.locator(".report-totals")).toContainText("답한 문항 3/5");
    await expect(page.locator(".report-card")).toHaveCount(5);
    const firstCard = page.locator(".report-card").first();
    await expect(firstCard).toContainText("S 상황 ☑");
    await expect(firstCard).toContainText("T 과제 ☑");
    await expect(firstCard).toContainText("A 행동 ☑");
    await expect(firstCard).toContainText("R 결과 ☑");
    await expect(firstCard).toContainText("자기 리뷰");
    await expect(firstCard).toContainText("다음엔 결과를 숫자로 말해 보자");
    await expect(firstCard).toContainText("AI 피드백을 사용하지 않았어요");
    const secondCard = page.locator(".report-card").nth(1);
    await expect(secondCard).toContainText("두 번째 질문에는 짧게 답했습니다.");
    await expect(secondCard).toContainText("S 상황 ☑");
    await expect(secondCard).toContainText("R 결과 ☐");
    // 미답변 문항
    await expect(page.locator(".report-card.is-unanswered")).toHaveCount(2);
    await expect(page.locator(".report-card.is-unanswered").first()).toContainText("아직 답하지 않음 · 답변 시간 0초 · 메모 없음");
    await expect(page.locator(".report-disclaimer")).toContainText("평가·합격 예측이 아닙니다");

    // 다음 연습 목표 직접 추가·삭제
    await expect(page.locator(".report-goals")).toContainText("아직 정한 목표가 없어요");
    await page.locator("#goal-input").fill("첫 문장에 핵심 결론 말하기");
    await page.getByRole("button", { name: "목표 추가" }).click();
    const screenGoals = page.locator(".report-goals-screen .report-goal");
    await expect(screenGoals.first()).toContainText("첫 문장에 핵심 결론 말하기");
    await expect(screenGoals.first()).not.toContainText("AI 제안");
    await page.locator("#goal-input").fill("결과를 숫자로 말하기");
    await page.getByRole("button", { name: "목표 추가" }).click();
    await page.locator("#goal-input").fill("질문 끝까지 듣고 답하기");
    await page.getByRole("button", { name: "목표 추가" }).click();
    await expect(screenGoals).toHaveCount(3);
    await expect(page.locator("#goal-input")).toBeDisabled();
    // 삭제
    await page.getByRole("button", { name: /1번 목표 삭제/ }).click();
    await expect(screenGoals).toHaveCount(2);
    // 새로고침해도 저장된 리포트가 유지된다
    await page.reload();
    await expect(page.locator(".report-paper")).toBeVisible();
    await expect(page.locator(".report-goals")).toContainText("결과를 숫자로 말하기");

    // 홈 최근 연습에 표시된다
    await page.getByRole("link", { name: "홈" }).first().click();
    await expect(page.locator(".recent-item")).toHaveCount(1);
    await expect(page.locator(".recent-item")).toContainText("간호사");
    await expect(page.locator(".recent-item")).toContainText("5문항");
    await expect(page.locator(".recent-item").getByRole("link", { name: /보기/ })).toBeVisible();
  });

  test("리포트 인쇄 미리보기: 메모 120자 발췌·버튼/입력 숨김·흑백 가독성·A4 PDF", async ({ page }) => {
    await gotoSetupAndGenerate(page, {
      job: "간호사",
      competencies: ["배려", "전문성"],
      count: 10,
      answerSec: 60,
      prepSec: 0,
    });
    await startPracticeFromPreview(page);
    await finishAnswer(page);
    const longMemo = LONG_MEMO + " " + LONG_MEMO;
    await page.locator("#answer-memo").fill(longMemo);
    await page.locator('input[name="star-s"]').check();
    await page.locator('input[name="star-a"]').check();
    await page.locator("#self-review").fill("결과와 배운 점을 한 문장으로");
    await page.getByRole("button", { name: "여기서 연습 마치기" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "리포트 만들기" }).click();
    await expect(page.locator(".report-paper")).toBeVisible();
    await expect(page.locator(".report-card")).toHaveCount(10);

    // 화면 모드: 전체 메모 표시, 발췌는 숨김
    await expect(page.locator(".report-card").first().locator(".report-memo-text.only-screen")).toContainText("중학교 때");
    await expect(page.locator(".report-memo-text.only-print")).toBeHidden();

    // 인쇄 미리보기
    await page.emulateMedia({ media: "print" });
    await expect(page.locator(".app-header")).toBeHidden();
    await expect(page.locator(".app-footer")).toBeHidden();
    await expect(page.locator(".page-head")).toBeHidden();
    await expect(page.getByRole("button", { name: /인쇄/ })).toBeHidden();
    await expect(page.locator(".goal-add")).toBeHidden();
    await expect(page.locator(".report-memo-text.only-screen")).toBeHidden();

    const printMemo = page.locator(".report-card").first().locator(".report-memo-text.only-print");
    await expect(printMemo).toBeVisible();
    const printText = (await printMemo.textContent())!;
    expect(printText).toContain("(전체 메모는 앱에서 보기)");
    // 말줄임표 포함 120자 이하 발췌
    expect(printText.replace(" (전체 메모는 앱에서 보기)", "").length).toBeLessThanOrEqual(120);
    await expect(page.locator(".report-card").first()).toContainText("AI 피드백을 사용하지 않았어요");
    await expect(page.locator(".report-disclaimer")).toBeVisible();
    await expect(page.locator(".report-disclaimer")).toContainText("평가·합격 예측이 아닙니다");
    await expect(page.locator(".report-paper")).toBeVisible();
    // 흑백 인쇄에서도 읽히도록 리포트 종이는 흰 배경
    const bg = await page.locator(".report-paper").evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bg).toBe("rgb(255, 255, 255)");
    // 목표가 없을 때 인쇄물에는 빈칸 오류 없이 한 번만 안내한다
    await expect(page.locator(".report-goals p.only-print")).toHaveText("아직 정한 목표가 없어요.");
    await expect(page.locator(".report-goals p.only-print")).toBeVisible();
    await expect(page.locator(".report-goals p.report-empty.no-print")).toBeHidden();

    // PDF 생성도 가능
    const pdf = await page.pdf({ format: "A4", printBackground: true });
    expect(pdf.length).toBeGreaterThan(1000);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  });
});
