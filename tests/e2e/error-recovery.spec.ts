import { expect, test } from "@playwright/test";
import { BASE } from "./helpers";

test.describe("화면 오류 안내와 복구", () => {
  test("저장된 최근 설정이 손상되어도 새 면접 연습 화면이 기본값으로 열린다", async ({ page }) => {
    await page.goto(`${BASE}/#/home`);
    await page.evaluate(() => {
      localStorage.setItem(
        "mock-interview-coach:v1:lastConfig",
        JSON.stringify({
          interviewType: "broken-type",
          competencies: "not-an-array",
          job: 1234,
          answerSec: "sixty",
        }),
      );
    });
    await page.reload();
    await page.getByRole("link", { name: /새 면접 연습 시작/ }).click();
    await expect(page.locator("h1.page-title")).toHaveText("새 면접 연습");
    await expect(page.locator('input[name="interviewType"][value="career"]')).toBeChecked();
    await expect(page.locator("#job-input")).toHaveValue("");
    await expect(page.locator("#answer-sec")).toHaveValue("60");
  });

  test("화면을 그리다 오류가 나면 원인·해결 방법을 보여 주고 설정 초기화로 복구한다", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
    await page.goto(`${BASE}/#/home`);
    await expect(page.locator("h1.hero-title")).toBeVisible();

    // 새 면접 연습 화면을 그릴 때 한 번만 실패하도록 만들어 오류 안내 화면을 띄운다.
    await page.evaluate(() => {
      const w = window as unknown as {
        __origCreate: typeof document.createElement;
        __failFieldset: boolean;
      };
      const orig = document.createElement.bind(document);
      w.__origCreate = orig;
      w.__failFieldset = true;
      localStorage.setItem("mock-interview-coach:v1:settings", JSON.stringify({ theme: "dark", fontSize: "lg" }));
      localStorage.setItem(
        "mock-interview-coach:v1:lastConfig",
        JSON.stringify({ interviewType: "college", job: "간호사", competencies: ["배려"] }),
      );
      document.createElement = ((
        tagName: string,
        options?: ElementCreationOptions,
      ): HTMLElement => {
        if (tagName === "fieldset" && w.__failFieldset) {
          w.__failFieldset = false;
          throw new TypeError("Cannot read properties of undefined (reading 'includes')");
        }
        return orig(tagName as keyof HTMLElementTagNameMap, options);
      }) as typeof document.createElement;
    });

    await page.getByRole("link", { name: /새 면접 연습 시작/ }).click();
    await expect(page.locator("h1.page-title")).toHaveText("화면을 불러오지 못했어요");
    await expect(page.locator(".route-error-lead")).toContainText("‘새 면접 연습’ 화면");
    await expect(page.locator(".route-error-lead")).toContainText("연습 기록이 지워지지는 않아요");
    await expect(page.locator("#route-error-cause")).toContainText("예상과 다른 형태");
    await expect(page.locator("#route-error-cause")).toContainText("저장된 설정");
    await expect(page.locator(".route-error-steps li")).toHaveCount(4);
    await expect(page.locator(".route-error-steps")).toContainText("새로고침");
    await expect(page.locator(".route-error-steps")).toContainText("저장된 설정 초기화");
    await expect(page.locator(".route-error-steps")).toContainText("기본 브라우저");
    await expect(page.locator(".route-error-steps")).toContainText("오류 정보 복사");

    await expect(page.locator("#route-error-reload")).toContainText("새로고침");
    await expect(page.locator("#route-error-home")).toHaveAttribute("href", "#/home");

    // 기술 정보: 원인·화면·버전이 담긴다.
    await page.locator("#route-error-details summary").click();
    const detailsText = await page.locator("#route-error-details-text").textContent();
    expect(detailsText).toContain("[모의 면접 코치 오류 정보]");
    expect(detailsText).toContain("발생 화면: 새 면접 연습 (#/setup)");
    expect(detailsText).toContain("오류 종류: TypeError");
    expect(detailsText).toMatch(/앱 버전: \d+\.\d+\.\d+/);

    // 오류 정보 복사
    await page.locator("#route-error-copy").click();
    await expect(page.locator("#route-error-copy-status")).toContainText(/복사했어요|자동 복사가 막혀/);

    // 오류를 일으킨 코드를 되돌린 뒤 설정 초기화 → 같은 화면이 기본값으로 다시 열린다.
    await page.evaluate(() => {
      const w = window as unknown as { __origCreate: typeof document.createElement };
      document.createElement = w.__origCreate;
    });
    await page.locator("#route-error-reset").click();
    await expect(page.locator("h1.page-title")).toHaveText("새 면접 연습");
    await expect(page.locator('input[name="interviewType"][value="career"]')).toBeChecked();
    await expect(page.locator("#job-input")).toHaveValue("");
    await expect(page.locator("#toast-region")).toContainText("저장된 설정을 초기화했어요");
    const remaining = await page.evaluate(() => ({
      settings: localStorage.getItem("mock-interview-coach:v1:settings"),
      lastConfig: localStorage.getItem("mock-interview-coach:v1:lastConfig"),
    }));
    expect(remaining).toEqual({ settings: null, lastConfig: null });
  });
});
