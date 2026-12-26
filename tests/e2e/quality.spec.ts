import { expect, test } from "@playwright/test";
import {
  BASE,
  LONG_MEMO,
  finishAnswer,
  gotoSetupAndGenerate,
  startPracticeFromPreview,
  tabUntil,
} from "./helpers";

test.describe("오프라인·PWA", () => {
  test("서비스 워커 등록 후 오프라인 새로고침에서 기본 흐름 전체 동작, 허용 외 외부 요청 0건", async ({
    page,
    context,
  }) => {
    const requests: string[] = [];
    page.on("request", (req) => requests.push(req.url()));

    await page.goto(`${BASE}/#/home`);
    await expect(page.locator("h1.hero-title")).toHaveText("모의 면접 코치");

    // 오프라인에서도 AI 버튼이 비활성(키는 있지만 오프라인)임을 확인하기 위해 키를 기기에 저장해 둔다
    await page.goto(`${BASE}/#/settings`);
    await page.locator("#settings-open-key-modal").click();
    const keyDialog = page.getByRole("dialog");
    await keyDialog.locator("#apikey-input").fill("AIza-offline-test-key-0001");
    await keyDialog.locator("#apikey-remember").check();
    await keyDialog.locator("#apikey-save").click();
    await expect(keyDialog.locator("#apikey-status")).toContainText("이 기기에 저장됨");
    await page.keyboard.press("Escape");
    await expect(keyDialog).toBeHidden();
    await page.goto(`${BASE}/#/home`);
    await expect(page.locator("h1.hero-title")).toHaveText("모의 면접 코치");

    // 서비스 워커가 앱 셸·질문 은행을 캐시할 때까지 기다린다
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 6000);
          navigator.serviceWorker.addEventListener(
            "controllerchange",
            () => {
              clearTimeout(timer);
              resolve();
            },
            { once: true },
          );
        });
      }
    });
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

    // 오프라인 전환 후 새로고침
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator("h1.hero-title")).toHaveText("모의 면접 코치");
    expect(await page.evaluate(() => navigator.onLine)).toBe(false);

    // 오프라인에서 질문 생성 → 타이머 → 메모 → 리포트
    await page.getByRole("link", { name: /새 면접 연습 시작/ }).click();
    await expect(page.locator("h1.page-title")).toHaveText("새 면접 연습");
    await page.locator("#job-input").fill("간호사");
    await page.locator('input[name="competencies"][value="배려"]').check();
    await page.locator("#prep-sec").selectOption("0");
    await page.locator("#question-count").selectOption("5");
    await page.getByRole("button", { name: /질문 세트 만들기/ }).click();
    await expect(page.locator(".qset-card")).toHaveCount(5);
    await startPracticeFromPreview(page);
    await expect(page.locator(".q-big")).not.toBeEmpty();
    await finishAnswer(page);
    await page.locator("#answer-memo").fill(LONG_MEMO);
    // 오프라인이면 AI 버튼 비활성 + 이유
    await expect(page.locator(".ai-ask-btn")).toBeDisabled();
    await expect(page.locator(".ai-reason")).toContainText("오프라인 상태예요");
    await page.locator('input[name="star-s"]').check();
    await page.getByRole("button", { name: "여기서 연습 마치기" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "리포트 만들기" }).click();
    await expect(page.locator(".report-paper")).toBeVisible();
    await expect(page.locator(".report-card")).toHaveCount(5);
    await expect(page.locator(".report-card").first()).toContainText("AI 피드백을 사용하지 않았어요");

    // 오프라인에서도 질문 은행·카드·설정 화면이 열린다
    await page.evaluate(() => {
      location.hash = "#/bank";
    });
    await expect(page.locator(".bank-card")).toHaveCount(261);
    await page.evaluate(() => {
      location.hash = "#/cards";
    });
    await expect(page.locator(".pick-count")).toContainText("목록 261문항");

    // 허용 외 외부 요청 0건 (Gemini 포함)
    const external = requests.filter(
      (url) => !url.startsWith(BASE) && !url.startsWith("data:") && !url.startsWith("blob:"),
    );
    expect(external).toEqual([]);
  });
});

test.describe("접근성·키보드·모션·반응형", () => {
  test("키보드만으로 설정 → 질문 세트 → 연습 시작 → 타이머 → 메모·STAR → 리포트까지 진행", async ({
    page,
  }) => {
    await page.goto(`${BASE}/#/home`);
    await expect(page.locator("h1.hero-title")).toBeVisible();

    // 홈 → 새 면접 연습 시작
    await tabUntil(page, "새 면접 연습 시작");
    await page.keyboard.press("Enter");
    await expect(page.locator("h1.page-title")).toHaveText("새 면접 연습");

    // 직업 추천 칩 선택
    await tabUntil(page, "간호사");
    await page.keyboard.press("Enter");
    await expect(page.locator("#job-input")).toHaveValue("간호사");

    // 역량 체크박스
    await tabUntil(page, "배려");
    await page.keyboard.press("Space");
    await expect(page.locator('input[name="competencies"][value="배려"]')).toBeChecked();

    // 준비 시간 0초 (select에서 첫 글자 '0' 타이핑으로 '0초 (바로 시작)' 선택)
    await tabUntil(page, "준비 시간");
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("prep-sec");
    await page.keyboard.press("0");
    await expect(page.locator("#prep-sec")).toHaveValue("0");

    // 질문 세트 만들기
    await tabUntil(page, "질문 세트 만들기");
    await page.keyboard.press("Enter");
    await expect(page.locator(".qset-card").first()).toBeVisible();
    await expect(page.locator(".qset-card")).toHaveCount(8);

    // 연습 시작
    await tabUntil(page, "이 세트로 연습 시작");
    await page.keyboard.press("Enter");
    await expect(page.locator(".interview-screen")).toBeVisible();
    await expect(page.locator(".phase-banner")).toHaveText("답변을 시작하세요!");

    // 답변 마치기
    await tabUntil(page, "답변 마치기");
    await page.keyboard.press("Enter");
    await expect(page.locator(".review-screen")).toBeVisible();

    // 답변 메모 입력
    await tabUntil(page, "답변 메모");
    await page.keyboard.type("키보드로 작성한 답변 메모입니다. 제가 직접 3시간 동안 준비했고 결과가 좋아졌습니다.");
    await expect(page.locator("#answer-memo")).toHaveValue(/키보드로 작성한/);

    // STAR 체크
    await tabUntil(page, "상황");
    await page.keyboard.press("Space");
    await expect(page.locator('input[name="star-s"]')).toBeChecked();

    // 여기서 연습 마치기 → 모달(기본 포커스: 계속 연습하기) → Tab으로 리포트 만들기
    await tabUntil(page, "여기서 연습 마치기");
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await tabUntil(page, "리포트 만들기");
    await page.keyboard.press("Enter");
    await expect(page.locator(".report-paper")).toBeVisible();

    // 리포트에서 인쇄 버튼까지 키보드로 도달
    await tabUntil(page, "인쇄 / PDF 저장");
    expect(await page.evaluate(() => document.activeElement?.textContent)).toContain("인쇄");
  });

  test("prefers-reduced-motion과 모션 줄이기 설정에서 펄스·막대 전환 애니메이션을 끈다", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`${BASE}/#/home`);
    await expect(page.locator("html")).toHaveAttribute("data-reduced-motion", "true");
    const anim = await page
      .locator(".btn-pulse")
      .first()
      .evaluate((el) => getComputedStyle(el).animationName);
    expect(anim).toBe("none");

    // OS 설정을 끄고 설정 화면에서 직접 모션 줄이기 켜기
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(`${BASE}/#/settings`);
    await page.locator("#set-reduced-motion").check();
    await expect(page.locator("html")).toHaveAttribute("data-reduced-motion", "true");

    await gotoSetupAndGenerate(page, { job: "간호사", count: 5, prepSec: 0 });
    const setupAnim = await page.locator(".btn-pulse").first().evaluate((el) => getComputedStyle(el).animationName);
    expect(setupAnim).toBe("none");
    await startPracticeFromPreview(page);
    const dur = await page.locator(".timer-bar-fill").evaluate((el) => getComputedStyle(el).transitionDuration);
    expect(parseFloat(dur)).toBeLessThan(0.01);
  });

  test("320px 폭과 200% 글자 확대에서 가로 넘침 없이 사용할 수 있다", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });

    const noOverflow = async (label: string): Promise<void> => {
      await page.waitForTimeout(60);
      const m = await page.evaluate(() => ({
        sw: document.documentElement.scrollWidth,
        cw: document.documentElement.clientWidth,
      }));
      expect(m.sw, `${label}: scrollWidth ${m.sw} > clientWidth ${m.cw}`).toBeLessThanOrEqual(m.cw + 1);
    };

    await page.goto(`${BASE}/#/home`);
    await expect(page.locator("h1.hero-title")).toBeVisible();
    await noOverflow("홈");

    await page.goto(`${BASE}/#/setup`);
    await expect(page.locator("h1.page-title")).toBeVisible();
    await noOverflow("설정 폼");

    await gotoSetupAndGenerate(page, { job: "간호사", competencies: ["배려", "전문성"], count: 8, prepSec: 0 });
    await noOverflow("질문 세트 미리보기");

    await startPracticeFromPreview(page);
    await expect(page.locator(".interview-screen")).toBeVisible();
    await noOverflow("면접 진행");

    await finishAnswer(page);
    await page.locator("#answer-memo").fill(LONG_MEMO);
    await noOverflow("답변 메모·STAR");

    await page.getByRole("button", { name: "여기서 연습 마치기" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "리포트 만들기" }).click();
    await expect(page.locator(".report-paper")).toBeVisible();
    await noOverflow("리포트");

    await page.goto(`${BASE}/#/bank`);
    await expect(page.locator(".bank-card").first()).toBeVisible();
    await noOverflow("질문 은행");

    await page.goto(`${BASE}/#/cards`);
    await expect(page.locator(".pick-list")).toBeVisible();
    await noOverflow("질문 카드 인쇄");

    await page.goto(`${BASE}/#/settings`);
    await expect(page.locator("h1.page-title")).toBeVisible();
    await noOverflow("설정");

    // 200% 글자 확대 근사(html 기준 글자 크기 2배)
    await page.goto(`${BASE}/#/home`);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "32px";
    });
    expect(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))).toBe(32);
    await noOverflow("홈 200%");
    await page.goto(`${BASE}/#/setup`);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "32px";
    });
    await noOverflow("설정 폼 200%");
    await page.goto(`${BASE}/#/settings`);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "32px";
    });
    await noOverflow("설정 200%");
  });
});
