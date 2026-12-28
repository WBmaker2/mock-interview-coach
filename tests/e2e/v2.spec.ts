import { expect, test } from "@playwright/test";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  BASE,
  LONG_MEMO,
  SAMPLE_FEEDBACK,
  finishAnswer,
  geminiOk,
  gotoSetupAndGenerate,
  installMocks,
  saveApiKeyInSettings,
  startPracticeFromPreview,
} from "./helpers";

test.use({ serviceWorkers: "block" });

const GOOD_KEY = "AIza-header-key-12345678";

function jsonRoute(body: unknown, status = 200) {
  return {
    status,
    contentType: "application/json",
    body: typeof body === "string" ? body : JSON.stringify(body),
  };
}

test.describe("상단 AI 키 버튼·오버레이 팝업", () => {
  test("헤더 버튼 → 팝업(발급 링크·연결 테스트·공용 PC 저장 안 함·기기 저장·삭제)", async ({ page }) => {
    const calls: { url: string; key?: string }[] = [];
    await page.route("https://generativelanguage.googleapis.com/**", async (route) => {
      const req = route.request();
      const key = req.headers()["x-goog-api-key"];
      calls.push({ url: req.url(), key });
      if (key === GOOD_KEY) {
        await route.fulfill(jsonRoute({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] }));
      } else {
        await route.fulfill(jsonRoute({}, 403));
      }
    });

    await page.goto(`${BASE}/#/home`);
    const navKey = page.locator("#nav-api-key");
    await expect(navKey).toBeVisible();
    await expect(navKey).toContainText("API 키");
    await expect(navKey.locator(".nav-key-badge")).toHaveText("없음");

    // 팝업 열기
    await navKey.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.locator(".modal-title")).toHaveText("AI 키 설정 (Gemini)");
    await expect(dialog).toHaveAttribute("aria-modal", "true");

    // API 키 생성 링크
    const link = dialog.locator("#apikey-create-link");
    await expect(link).toHaveAttribute("href", "https://aistudio.google.com/apikey");
    await expect(link).toHaveAttribute("target", "_blank");
    expect(await link.getAttribute("rel")).toContain("noopener");
    await expect(link).toContainText("API 키 발급받기");
    // 링크를 누르지 않으므로 외부 요청은 발생하지 않는다
    expect(calls).toHaveLength(0);

    // 저장 전 키 없이 테스트
    await dialog.locator("#apikey-test").click();
    await expect(dialog.locator("#apikey-test-result")).toContainText("먼저 API 키를 입력하거나 저장해 주세요.");

    // 공용 PC 체크박스: 체크하면 '이 기기에 키 저장' 비활성
    const shared = dialog.locator("#apikey-shared");
    const remember = dialog.locator("#apikey-remember");
    await expect(shared).not.toBeChecked();
    await expect(remember).toBeEnabled();
    await shared.check();
    await expect(remember).toBeDisabled();
    await expect(remember).not.toBeChecked();

    // 입력한 키로 연결 테스트 (저장하지 않음)
    await dialog.locator("#apikey-input").fill(GOOD_KEY);
    await dialog.locator("#apikey-test").click();
    await expect(dialog.locator("#apikey-test-result")).toContainText("연결 성공");
    await expect(dialog.locator("#apikey-test-result")).toContainText("테스트한 키는 저장되지 않았어요");
    expect(calls).toHaveLength(1);
    expect(calls[0].key).toBe(GOOD_KEY);
    expect(calls[0].url).not.toContain(GOOD_KEY);
    const storageAfterTest = await page.evaluate(() => ({
      local: localStorage.getItem("mock-interview-coach:v1:apiKey"),
      session: sessionStorage.getItem("mock-interview-coach:v1:apiKey"),
    }));
    expect(storageAfterTest).toEqual({ local: null, session: null });

    // 공용 PC 모드로 저장: 저장소에 아무것도 쓰지 않는다
    await dialog.locator("#apikey-save").click();
    await expect(dialog.locator("#apikey-status")).toContainText("공용 PC 모드 · 저장하지 않음");
    await expect(dialog.locator("#apikey-status")).toContainText("AIza…5678");
    const storageShared = await page.evaluate(() => ({
      local: localStorage.getItem("mock-interview-coach:v1:apiKey"),
      session: sessionStorage.getItem("mock-interview-coach:v1:apiKey"),
    }));
    expect(storageShared).toEqual({ local: null, session: null });
    await expect(navKey.locator(".nav-key-badge")).toHaveText("공용 PC");
    // 입력칸은 비워지고, 메모리 키로 테스트 성공
    await expect(dialog.locator("#apikey-input")).toHaveValue("");
    await dialog.locator("#apikey-test").click();
    await expect(dialog.locator("#apikey-test-result")).toContainText("연결 성공");
    await expect(dialog.locator("#apikey-test-result")).not.toContainText("테스트한 키는 저장되지 않았어요");
    expect(calls).toHaveLength(2);
    // 키 원문은 화면에 노출되지 않는다
    expect(await page.locator("body").innerText()).not.toContain(GOOD_KEY);

    // 새로고침하면 공용 PC 모드 키는 사라진다
    await page.reload();
    await expect(navKey.locator(".nav-key-badge")).toHaveText("없음");
    await navKey.click();
    const dialog2 = page.getByRole("dialog");
    await expect(dialog2.locator("#apikey-status")).toContainText("저장된 키 없음");
    await page.keyboard.press("Escape");
    await expect(dialog2).toBeHidden();
    await expect(navKey).toBeFocused();

    // '이 기기에 키 저장'으로 저장 → 새로고침 후에도 유지
    await navKey.click();
    const dialog3 = page.getByRole("dialog");
    await dialog3.locator("#apikey-input").fill(GOOD_KEY);
    await dialog3.locator("#apikey-remember").check();
    await dialog3.locator("#apikey-save").click();
    await expect(dialog3.locator("#apikey-status")).toContainText("이 기기에 저장됨");
    const storageLocal = await page.evaluate(() => ({
      local: localStorage.getItem("mock-interview-coach:v1:apiKey"),
      session: sessionStorage.getItem("mock-interview-coach:v1:apiKey"),
    }));
    expect(storageLocal.local).toBe(GOOD_KEY);
    expect(storageLocal.session).toBeNull();
    await expect(navKey.locator(".nav-key-badge")).toHaveText("설정됨");
    await page.reload();
    await expect(navKey.locator(".nav-key-badge")).toHaveText("설정됨");
    await navKey.click();
    const dialog4 = page.getByRole("dialog");
    await expect(dialog4.locator("#apikey-status")).toContainText("이 기기에 저장됨");
    await expect(dialog4.locator("#apikey-input")).toHaveValue("");
    // 삭제
    await dialog4.locator("#apikey-delete").click();
    await expect(dialog4.locator("#apikey-status")).toContainText("저장된 키 없음");
    expect(await page.evaluate(() => localStorage.getItem("mock-interview-coach:v1:apiKey"))).toBeNull();
    await expect(navKey.locator(".nav-key-badge")).toHaveText("없음");
    await dialog4.getByRole("button", { name: "닫기" }).click();
    await expect(dialog4).toBeHidden();
    await expect(navKey).toBeFocused();
  });
});

test.describe("안전: 메모 개인정보 경고·위기 표현 로컬 차단", () => {
  test("연락처가 보이면 경고, 위기 표현은 AI로 보내지 않고 위기 안내·리포트에 기록", async ({ page }) => {
    let calls = 0;
    await page.route("https://generativelanguage.googleapis.com/**", async (route) => {
      calls += 1;
      await route.fulfill(geminiOk(SAMPLE_FEEDBACK));
    });
    await saveApiKeyInSettings(page, "AIza-safety-key-000001");
    await gotoSetupAndGenerate(page, { job: "간호사", count: 5, prepSec: 0 });
    await startPracticeFromPreview(page);
    await finishAnswer(page);

    // 1) 개인정보(전화번호) 소프트 경고
    await page.locator("#answer-memo").fill("연락처는 010-1234-5678이고 이메일은 me@example.com 입니다. 제가 직접 준비했어요.");
    await expect(page.locator("#memo-pii-warning")).toBeVisible();
    await expect(page.locator("#memo-crisis-warning")).toBeHidden();
    await expect(page.locator(".ai-ask-btn")).toBeEnabled();
    await page.locator(".ai-ask-btn").click();
    const consent = page.getByRole("dialog");
    await expect(consent).toContainText("메모에 연락처(이메일·전화번호)로 보이는 내용이 있어요");
    await consent.getByRole("button", { name: "취소" }).click();
    await expect(consent).toBeHidden();
    expect(calls).toBe(0);

    // 2) 위기 표현: AI로 보내지 않고 위기 안내
    const crisisMemo = "요즘 죽고 싶다는 생각이 들어요. 학교 가기 싫어요.";
    await page.locator("#answer-memo").fill(crisisMemo);
    await expect(page.locator("#memo-crisis-warning")).toBeVisible();
    const crisis = page.locator(".ai-section .crisis-box");
    await expect(crisis).toBeVisible();
    await expect(crisis).toContainText("힘든 이야기가 나와서 AI로 보내지 않았어요.");
    await expect(crisis).toContainText("가까운 어른·선생님과 이야기해 주세요.");
    await expect(crisis).toHaveAttribute("role", "alert");
    await expect(page.locator(".ai-ask-btn")).toHaveCount(0);
    await expect(page.locator(".ai-goal-btn")).toHaveCount(0);
    expect(calls).toBe(0);

    // 3) 메모를 고쳐 위기 표현이 사라지면 다시 AI 피드백 가능
    await page.locator("#answer-memo").fill(LONG_MEMO);
    await expect(page.locator("#memo-crisis-warning")).toBeHidden();
    await expect(page.locator(".ai-ask-btn")).toBeEnabled();
    await page.locator(".ai-ask-btn").click();
    await page.getByRole("dialog").getByRole("button", { name: "동의하고 받기" }).click();
    await expect(page.locator(".ai-result")).toBeVisible();
    expect(calls).toBe(1);

    // 4) 다시 위기 메모로 바꾸면 로컬 concern이 기록되고, 리포트·세션 요약에서도 차단
    await page.locator("#answer-memo").fill(crisisMemo);
    await expect(page.locator(".ai-section .crisis-box")).toBeVisible();
    await page.getByRole("button", { name: "여기서 연습 마치기" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "리포트 만들기" }).click();
    await expect(page.locator(".report-paper")).toBeVisible();
    await expect(page.locator(".report-card").first()).toContainText("힘든 이야기가 나와 피드백을 멈췄어요");
    await expect(page.locator(".report-goals-screen .report-goal")).toHaveCount(0);
    // 세션 AI 요약도 보내지 않는다
    const summarySection = page.locator(".report-ai-summary");
    await expect(summarySection.locator(".crisis-box")).toContainText("힘든 이야기가 담긴 메모가 있어 AI 요약을 보내지 않았어요.");
    await expect(page.locator("#ai-summary-btn")).toHaveCount(0);
    expect(calls).toBe(1);
  });
});

test.describe("STAR 구조화 메모", () => {
  test("4칸으로 나눠 쓰면 하나로 합쳐지고, 한 칸 메모로 되돌리거나 다시 나눌 수 있다", async ({ page }) => {
    await gotoSetupAndGenerate(page, { job: "간호사", count: 5, prepSec: 0 });
    await startPracticeFromPreview(page);
    await finishAnswer(page);

    await expect(page.locator("#star-memo-panel")).toBeHidden();
    await page.locator("#memo-star-mode").check();
    await expect(page.locator("#star-memo-panel")).toBeVisible();
    await expect(page.locator("#answer-memo")).toBeHidden();

    const s = "중학교 때 아픈 할머니가 병원에 입원했을 때였습니다. 제가 매일 찾아가 곁을 지켰습니다.";
    const t = "할머니의 식사와 이동을 매일 도와야 하는 상황이었고, 제가 맡은 일을 끝까지 해내야 했습니다.";
    const a = "제가 직접 3개월 동안 매일 1시간씩 어머니를 도와 곁을 지켰습니다.";
    const r = "그 결과 할머니가 10분 더 걸을 수 있게 되었고, 배려와 책임감을 배웠습니다.";
    await page.locator("#star-memo-s").fill(s);
    await page.locator("#star-memo-t").fill(t);
    await page.locator("#star-memo-a").fill(a);
    await page.locator("#star-memo-r").fill(r);
    const expected = `[상황] ${s}\n[과제] ${t}\n[행동] ${a}\n[결과] ${r}`;
    await expect(page.locator("#answer-memo")).toHaveValue(expected);
    await expect(page.locator("#memo-count")).toHaveText(`${expected.length} / 1,000자`);
    // 합쳐진 메모로 규칙 기반 확인 점이 계산된다 (숫자·행동 단서가 있으므로 no-result/no-action 없음)
    await expect(page.locator('.heuristic-item[data-check="no-result"]')).toHaveCount(0);
    await expect(page.locator('.heuristic-item[data-check="no-action"]')).toHaveCount(0);

    // 한 칸 메모로 합치기
    await page.locator("#star-memo-to-single").click();
    await expect(page.locator("#star-memo-panel")).toBeHidden();
    await expect(page.locator("#answer-memo")).toBeVisible();
    await expect(page.locator("#answer-memo")).toHaveValue(expected);

    // 다시 4칸으로 나누면 값이 그대로 복원된다
    await page.locator("#memo-star-mode").check();
    await expect(page.locator("#star-memo-s")).toHaveValue(s);
    await expect(page.locator("#star-memo-t")).toHaveValue(t);
    await expect(page.locator("#star-memo-a")).toHaveValue(a);
    await expect(page.locator("#star-memo-r")).toHaveValue(r);

    // STAR 체크·저장 → 리포트에 합쳐진 메모가 보인다
    await page.locator('input[name="star-a"]').check();
    await page.getByRole("button", { name: "여기서 연습 마치기" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "리포트 만들기" }).click();
    await expect(page.locator(".report-paper")).toBeVisible();
    const first = page.locator(".report-card").first();
    await expect(first).toContainText("[상황]");
    await expect(first).toContainText("[결과]");
    await expect(first).toContainText("A 행동 ☑");
  });
});

test.describe("지난 목표 이어받기·자기체크", () => {
  test("리포트 목표를 다음 연습 설정에서 골라 이어받고, 리포트에서 했어요/더 연습할래요로 자기체크", async ({
    page,
  }) => {
    // 1차 연습: 목표 2개를 직접 적는다
    await gotoSetupAndGenerate(page, { job: "간호사", count: 5, prepSec: 0 });
    await startPracticeFromPreview(page);
    await finishAnswer(page);
    await page.locator("#answer-memo").fill(LONG_MEMO);
    await page.getByRole("button", { name: "여기서 연습 마치기" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "리포트 만들기" }).click();
    await expect(page.locator(".report-paper")).toBeVisible();
    await page.locator("#goal-input").fill("첫 문장에 핵심 결론 말하기");
    await page.getByRole("button", { name: "목표 추가" }).click();
    await page.locator("#goal-input").fill("결과를 숫자로 말하기");
    await page.getByRole("button", { name: "목표 추가" }).click();
    await expect(page.locator(".report-goals-screen .report-goal")).toHaveCount(2);

    // AI 키가 없으면 세션 요약은 비활성 + 이유 + 팝업 진입 버튼
    await expect(page.locator("#ai-summary-btn")).toBeDisabled();
    await expect(page.locator(".ai-summary-reason")).toContainText("AI 키를 설정하면 세션 요약을 받을 수 있어요.");
    await expect(page.locator("#summary-open-key-btn")).toBeVisible();

    // 2차 연습 설정: 지난 연습 목표 이어받기 카드
    await page.goto(`${BASE}/#/setup`);
    const card = page.locator(".focus-goals-card");
    await expect(card).toBeVisible();
    await expect(card).toContainText("지난 연습 목표 이어받기");
    await expect(card).toContainText("첫 문장에 핵심 결론 말하기");
    await expect(card).toContainText("결과를 숫자로 말하기");
    await expect(card.locator("input[type=checkbox]")).toHaveCount(2);
    // 두 번째 목표는 이번 연습에서 제외
    await card.locator("label.focus-goal-chip").nth(1).click();
    await expect(card.locator("input[type=checkbox]").nth(1)).not.toBeChecked();

    await page.locator("#job-input").fill("간호사");
    await page.locator("#prep-sec").selectOption("0");
    await page.locator("#question-count").selectOption("5");
    await page.getByRole("button", { name: /질문 세트 만들기/ }).click();
    await expect(page.locator(".qset-card")).toHaveCount(5);
    await startPracticeFromPreview(page);
    await finishAnswer(page);
    // 리뷰 화면에 이번 연습에서 확인할 목표 표시
    const strip = page.locator(".focus-goals-strip");
    await expect(strip).toContainText("이번 연습에서 확인할 목표");
    await expect(strip).toContainText("첫 문장에 핵심 결론 말하기");
    await expect(strip).not.toContainText("결과를 숫자로 말하기");
    await page.getByRole("button", { name: "여기서 연습 마치기" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "리포트 만들기" }).click();
    await expect(page.locator(".report-paper")).toBeVisible();

    // 리포트: 이번 연습에서 확인한 목표 + 자기체크
    const focusItem = page.locator(".focus-check-item");
    await expect(focusItem).toHaveCount(1);
    await expect(focusItem).toContainText("첫 문장에 핵심 결론 말하기");
    const doneBtn = focusItem.getByRole("button", { name: "했어요" });
    await expect(doneBtn).toHaveAttribute("aria-pressed", "false");
    await doneBtn.click();
    await expect(focusItem.locator(".focus-check-print")).toHaveText("스스로 체크: 했어요");
    await expect(focusItem.getByRole("button", { name: "했어요" })).toHaveAttribute("aria-pressed", "true");

    // 새로고침해도 유지
    await page.reload();
    await expect(page.locator(".focus-check-item")).toHaveCount(1);
    await expect(page.locator(".focus-check-item").locator(".focus-check-print")).toHaveText("스스로 체크: 했어요");

    // 더 연습할래요로 바꾸기
    await page.locator(".focus-check-item").getByRole("button", { name: "더 연습할래요" }).click();
    await expect(page.locator(".focus-check-item .focus-check-print")).toHaveText("스스로 체크: 더 연습할래요");
    // 같은 버튼을 다시 누르면 해제
    await page.locator(".focus-check-item").getByRole("button", { name: "더 연습할래요" }).click();
    await expect(page.locator(".focus-check-item .focus-check-print")).toHaveText("스스로 체크: 아직");

    // 인쇄 미리보기: 버튼 숨김, 자기체크 텍스트만 보임
    await page.emulateMedia({ media: "print" });
    await expect(page.locator(".focus-check-controls")).toBeHidden();
    await expect(page.locator(".focus-check-print")).toBeVisible();
    await expect(page.locator(".focus-check-print")).toHaveText("스스로 체크: 아직");
  });
});

test.describe("세션 전체 AI 요약", () => {
  test("메모가 있는 문항만 동의 후 전송, 요약·반복 패턴·계획 제안 표시, 계획을 목표로 담기·인쇄", async ({
    page,
  }) => {
    const calls: { body: Record<string, unknown>; key?: string }[] = [];
    await page.route("https://generativelanguage.googleapis.com/**", async (route) => {
      const req = route.request();
      calls.push({
        body: req.postDataJSON() as Record<string, unknown>,
        key: req.headers()["x-goog-api-key"],
      });
      await route.fulfill(
        geminiOk({
          summary: "상황과 행동은 구체적이었지만 결과를 숫자로 말한 문항이 적었어요.",
          patterns: ["결과를 숫자로 표현한 문항이 적어요."],
          nextPlan: ["다음 연습에서는 결과를 숫자로 한 문장 더해 보세요."],
          safety: null,
        }),
      );
    });

    await saveApiKeyInSettings(page, "AIza-summary-key-000001");
    await gotoSetupAndGenerate(page, { job: "간호사", count: 5, prepSec: 0 });
    await startPracticeFromPreview(page);
    await finishAnswer(page);
    await page.locator("#answer-memo").fill(LONG_MEMO);
    await page.getByRole("button", { name: /다음 질문/ }).click();
    await expect(page.locator(".interview-screen")).toBeVisible();
    await finishAnswer(page);
    await page.locator("#answer-memo").fill("두 번째 질문에는 짧게 답했습니다. 제가 직접 2시간 준비했고 결과가 좋아졌습니다.");
    await page.getByRole("button", { name: "여기서 연습 마치기" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "리포트 만들기" }).click();
    await expect(page.locator(".report-paper")).toBeVisible();

    const summarySection = page.locator(".report-ai-summary");
    await expect(summarySection).toContainText("AI 코칭 요약");
    const askBtn = page.locator("#ai-summary-btn");
    await expect(askBtn).toBeEnabled();
    await askBtn.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("답변 메모가 있는 문항 2개의 질문과 메모(최대 6,000자)");
    await expect(dialog).toContainText("녹음·공고 원문·다른 연습 기록은 전송하지 않아요");
    await dialog.getByRole("button", { name: "취소" }).click();
    await expect(dialog).toBeHidden();
    expect(calls).toHaveLength(0);

    await askBtn.click();
    await page.getByRole("dialog").getByRole("button", { name: "동의하고 요약받기" }).click();
    await expect(summarySection).toContainText("상황과 행동은 구체적이었지만 결과를 숫자로 말한 문항이 적었어요.");
    await expect(summarySection).toContainText("반복해서 보인 점");
    await expect(summarySection).toContainText("결과를 숫자로 표현한 문항이 적어요.");
    await expect(summarySection).toContainText("다음 연습 계획 제안");
    await expect(summarySection).toContainText("다음 연습에서는 결과를 숫자로 한 문장 더해 보세요.");
    await expect(summarySection).toContainText("평가·합격 예측이 아닙니다");
    expect(calls).toHaveLength(1);

    // 요청 본문 검증: 요약용 시스템 프롬프트 + 메모 2개만, 키는 헤더로만
    const req = calls[0];
    expect(req.key).toBe("AIza-summary-key-000001");
    const body = req.body as {
      systemInstruction: { parts: { text: string }[] };
      contents: { parts: { text: string }[] }[];
      generationConfig: Record<string, unknown>;
    };
    expect(body.systemInstruction.parts[0].text).toContain("Summarize recurring practice patterns");
    expect(body.generationConfig).toMatchObject({ responseMimeType: "application/json", temperature: 0.2, maxOutputTokens: 700 });
    const payload = JSON.parse(body.contents[0].parts[0].text) as {
      items: { question: string; memo: string }[];
      job: string;
    };
    expect(payload.job).toBe("간호사");
    expect(payload.items).toHaveLength(2);
    expect(payload.items[0].memo).toBe(LONG_MEMO);
    expect(payload.items[1].memo).toContain("두 번째 질문에는 짧게 답했습니다");
    expect(JSON.stringify(body)).not.toContain("녹음");

    // 계획 제안을 다음 목표로 담기
    const planBtn = page.locator(".ai-summary-plan-btn");
    await planBtn.click();
    await expect(page.locator(".report-goals-screen .report-goal").first()).toContainText(
      "다음 연습에서는 결과를 숫자로 한 문장 더해 보세요.",
    );
    await expect(page.locator(".report-goals-screen .report-goal").first()).toContainText("AI 제안");
    await expect(page.locator(".ai-summary-plan-btn")).toBeDisabled();
    await expect(page.locator(".ai-goal-row, .ai-goals-row").first()).toContainText("이미 다음 연습 목표에 담았어요");

    // 새로고침 후에도 요약·목표 유지
    await page.reload();
    await expect(page.locator(".report-ai-summary")).toContainText("상황과 행동은 구체적이었지만");
    await expect(page.locator(".report-goals-screen .report-goal").first()).toContainText("AI 제안");

    // 인쇄 미리보기: 요약 카드 보이고 버튼은 숨김
    await page.emulateMedia({ media: "print" });
    await expect(page.locator(".report-ai-summary")).toBeVisible();
    await expect(page.locator(".report-ai-summary-text")).toBeVisible();
    await expect(page.locator(".ai-summary-plan-btn")).toBeHidden();
    await expect(page.locator("#ai-summary-btn")).toHaveCount(0);
    const pdf = await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  });
});

test.describe("AI 맞춤 질문 제안", () => {
  test("공고 기반 후보 → 부적절 질문 제외 → 학생 확인·편집 후에만 세트에 추가", async ({ page }) => {
    let mode: "concern" | "ok" = "concern";
    const calls: Record<string, unknown>[] = [];
    await page.route("https://generativelanguage.googleapis.com/**", async (route) => {
      calls.push(route.request().postDataJSON() as Record<string, unknown>);
      if (mode === "concern") {
        await route.fulfill(geminiOk({ questions: [], safety: "concern" }));
        return;
      }
      await route.fulfill(
        geminiOk({
          questions: [
            {
              text: "바리스타로 일하며 손님 응대에서 가장 기억에 남는 경험을 말해 주세요.",
              intent: "고객 응대 경험과 태도",
              starHint: "상황과 내가 한 행동을 구체적으로 말해 보세요",
              category: "experience",
            },
            {
              text: "몇 살이고 결혼할 계획이 있나요?",
              intent: "지원자 개인 정보",
              starHint: "솔직하게 대답해 보세요",
              category: "motivation",
            },
          ],
          safety: null,
        }),
      );
    });

    await saveApiKeyInSettings(page, "AIza-questions-key-0001");
    await page.goto(`${BASE}/#/setup`);
    await expect(page.locator("h1.page-title")).toHaveText("새 면접 연습");
    await page.locator("#job-input").fill("바리스타");
    // 공고를 넣기 전에는 비활성 + 이유
    await expect(page.locator("#ai-suggest-btn")).toBeDisabled();
    await expect(page.locator("#ai-suggest-reason")).toContainText("공개 공고를 붙여넣고 확인에 체크하면");

    await page
      .locator("#posting-input")
      .fill("카페 바리스타 모집. 고객 응대와 위생 관리를 중요하게 봅니다. 음료 제조와 매장 정리를 담당합니다.");
    await page.locator("#posting-confirm").check();
    await expect(page.locator("#ai-suggest-btn")).toBeEnabled();

    // 동의 취소 → 요청 없음
    await page.locator("#ai-suggest-btn").click();
    const consent = page.getByRole("dialog");
    await expect(consent).toContainText("Google Gemini로 전송돼요");
    await expect(consent).toContainText("학생이 확인·편집해 선택한 것만 세트에 들어가요");
    await consent.getByRole("button", { name: "취소" }).click();
    await expect(consent).toBeHidden();
    expect(calls).toHaveLength(0);

    // safety: concern → 위기 안내, 후보 없음
    await page.locator("#ai-suggest-btn").click();
    await page.getByRole("dialog").getByRole("button", { name: "동의하고 제안받기" }).click();
    await expect(page.locator("#ai-suggest-status")).toContainText("힘든 이야기가 나와서 질문 제안을 멈췄어요.");
    await expect(page.locator(".ai-candidate")).toHaveCount(0);
    expect(calls).toHaveLength(1);

    // 정상 응답: 금지 질문 후보는 버리고 1개만 표시
    mode = "ok";
    await page.locator("#ai-suggest-btn").click();
    await page.getByRole("dialog").getByRole("button", { name: "동의하고 제안받기" }).click();
    await expect(page.locator(".ai-candidate")).toHaveCount(1);
    await expect(page.locator("#ai-candidates")).toContainText("부적절한 표현이 있어 1개 제외");
    await expect(page.locator("#ai-cand-text-0")).toHaveValue("바리스타로 일하며 손님 응대에서 가장 기억에 남는 경험을 말해 주세요.");
    await expect(page.locator("#ai-candidates")).not.toContainText("결혼");
    expect(await page.locator("#ai-cand-text-0").inputValue()).not.toContain("결혼");
    // 기본은 체크 안 됨, 추가 버튼 비활성
    await expect(page.locator("#ai-cand-check-0")).not.toBeChecked();
    await expect(page.locator("#ai-add-selected-btn")).toBeDisabled();
    // 요청 payload 검증 (공개 공고·직업·면접 유형만)
    const body = calls[1] as { systemInstruction: { parts: { text: string }[] }; contents: { parts: { text: string }[] }[] };
    expect(body.systemInstruction.parts[0].text).toContain("Never ask about age, gender, marriage");
    const payload = JSON.parse(body.contents[0].parts[0].text);
    expect(payload).toEqual({
      interviewType: "career",
      job: "바리스타",
      postingText: "카페 바리스타 모집. 고객 응대와 위생 관리를 중요하게 봅니다. 음료 제조와 매장 정리를 담당합니다.",
    });

    // 체크 후 질문을 금지 표현으로 고치면 추가 차단
    await page.locator("#ai-cand-check-0").check();
    await page.locator("#ai-add-selected-btn").click();
    await expect(page.locator("#ai-candidates-note")).toContainText("세트에 1개를 더했어요");
    // 내용을 잘못 고쳐 다시 시도하는 경우를 위해 후보를 다시 받는다
    await page.locator("#ai-suggest-btn").click();
    await page.getByRole("dialog").getByRole("button", { name: "동의하고 제안받기" }).click();
    await expect(page.locator(".ai-candidate")).toHaveCount(1);
    await page.locator("#ai-cand-check-0").check();
    await page.locator("#ai-cand-text-0").fill("몇 살이고 부모님 직업이 무엇인가요?");
    await page.locator("#ai-add-selected-btn").click();
    await expect(page.locator("#ai-suggest-error")).toContainText("지원자 개인 정보나 차별 소지가 있는 표현이 있어 추가할 수 없어요");
    await page.locator("#ai-cand-text-0").fill("바리스타로 일하며 손님 응대에서 가장 기억에 남는 경험을 말해 주세요.");
    await page.locator("#ai-add-selected-btn").click();
    await expect(page.locator("#ai-candidates-note")).toContainText("세트에 1개를 더했어요");

    // 세트 만들기 → 기본 8문항 + AI 제안 1문항
    await page.locator("#prep-sec").selectOption("0");
    await page.getByRole("button", { name: /질문 세트 만들기/ }).click();
    await expect(page.locator("h1.page-title")).toHaveText("질문 세트 (9문항)");
    await expect(page.locator(".qset-card")).toHaveCount(9);
    await expect(page.locator(".qset-overview")).toContainText("AI 제안 1개");
    const lastCard = page.locator(".qset-card").last();
    await expect(lastCard).toContainText("AI 제안");
    await expect(lastCard).toContainText("직접 추가");
    await expect(lastCard).toContainText("바리스타로 일하며 손님 응대에서 가장 기억에 남는 경험을 말해 주세요.");
    await expect(lastCard).toContainText("경험·상황");
    // 적용 팩(조리)이 함께 표시될 수 있다
    // 연습 시작도 정상 동작
    await startPracticeFromPreview(page);
    await expect(page.locator(".iv-progress")).toContainText("1 / 9");
  });
});

test.describe("짝 면접관 모드", () => {
  test("면접관 화면(질문·타이머만) → 지원자 인계 → 답변 정리 → 다음 질문 반복", async ({ page }) => {
    await gotoSetupAndGenerate(page, { job: "간호사", count: 5, prepSec: 0, pairMode: true });
    await expect(page.locator(".qset-overview")).toContainText("짝 면접관 모드");
    await startPracticeFromPreview(page);

    // 면접관 인계 화면
    const handoff = page.locator(".handoff-interviewer");
    await expect(handoff).toBeVisible();
    await expect(handoff.getByRole("heading", { level: 1 })).toHaveText("면접관에게 기기를 건네주세요");
    await expect(handoff).toContainText("면접관 화면");
    await expect(handoff).toContainText("평가표는 없어요");
    await expect(page.locator("#answer-memo")).toHaveCount(0);
    await expect(page.locator("#record-toggle")).toHaveCount(0);
    await page.locator("#pair-start-btn").click();

    // 면접관 화면: 질문·타이머만 (녹음·메모·화면 켜짐 토글 없음)
    const live = page.locator(".interview-screen.pair-interviewer");
    await expect(live).toBeVisible();
    await expect(live.locator(".iv-progress")).toContainText("짝 면접관");
    await expect(live.locator(".iv-progress")).toContainText("면접관 화면");
    await expect(page.locator(".q-big")).not.toBeEmpty();
    await expect(page.locator("#record-toggle")).toHaveCount(0);
    await expect(page.locator("#wake-toggle")).toHaveCount(0);
    await expect(page.locator("#answer-memo")).toHaveCount(0);
    await expect(page.locator(".iv-options")).toHaveCount(0);

    await page.getByRole("button", { name: "답변 마치기" }).click();
    // 지원자 인계 화면
    const candidateHandoff = page.locator(".handoff-candidate");
    await expect(candidateHandoff).toBeVisible();
    await expect(candidateHandoff.getByRole("heading", { level: 1 })).toHaveText("지원자에게 기기를 건네주세요");
    await expect(candidateHandoff).toContainText("지원자 화면");
    await expect(page.locator(".review-screen")).toHaveCount(0);
    await page.locator("#pair-review-start-btn").click();

    // 지원자 화면(답변 정리)
    await expect(page.locator(".review-screen")).toBeVisible();
    await expect(page.locator(".review-screen .iv-progress")).toContainText("지원자 화면");
    await page.locator("#answer-memo").fill(LONG_MEMO);
    await page.locator('input[name="star-s"]').check();
    await page.getByRole("button", { name: /다음 질문/ }).click();

    // 다음 질문 → 다시 면접관 인계
    await expect(page.locator(".handoff-interviewer")).toBeVisible();
    await expect(page.locator(".handoff-interviewer .q-count")).toContainText("질문 2 / 5");
    await page.locator("#pair-start-btn").click();
    await expect(page.locator(".interview-screen.pair-interviewer")).toBeVisible();
    await page.getByRole("button", { name: "답변 마치기" }).click();
    await expect(page.locator(".handoff-candidate")).toBeVisible();
    await page.locator("#pair-review-start-btn").click();
    await expect(page.locator(".review-screen")).toBeVisible();
    await expect(page.locator("#answer-memo")).toHaveValue("");
    await page.getByRole("button", { name: "여기서 연습 마치기" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "리포트 만들기" }).click();
    await expect(page.locator(".report-paper")).toBeVisible();
    await expect(page.locator(".report-card").first()).toContainText("S 상황 ☑");
    // 새로고침 후 초안 복구도 인계 화면부터 시작한다 (이미 답한 질문은 리뷰로)
    await expect(page.locator(".report-meta")).toContainText("5문항");
  });
});

test.describe("질문 뽑기 카드 상자·세트에서 카드 인쇄", () => {
  test("질문 세트에서 바로 카드 인쇄로 이동, 상자 옵션(A4 8장 접이식) 미리보기·인쇄", async ({ page }) => {
    await gotoSetupAndGenerate(page, { job: "간호사", count: 5, prepSec: 0 });
    await page.locator("#qset-print-cards-btn").click();
    await expect(page.locator("h1.page-title")).toHaveText("질문 카드 인쇄");
    // 현재 세트 자동 로드
    await expect(page.locator(".preview-title")).toContainText("질문 세트 미리보기 5장");
    await expect(page.locator(".print-card")).toHaveCount(5);
    await expect(page.locator(".set-info")).toContainText("5문항을 불러왔어요");

    // 상자 옵션 선택
    await page.locator("#card-size").selectOption("box");
    await expect(page.locator(".print-card").first()).toHaveClass(/card-box/);
    await expect(page.locator(".print-card.card-box")).toHaveCount(5);
    await expect(page.locator(".preview-title")).toContainText("질문 뽑기 카드 상자");
    const boxCard = page.locator(".print-card.card-box").first();
    await expect(boxCard).toContainText("의도");
    await expect(boxCard.locator(".print-card-fold")).toContainText("반으로 접어 뽑기 상자에 넣으세요");
    // 상자 카드에는 STAR 힌트·메모 칸이 들어가지 않는다
    await expect(boxCard).not.toContainText("STAR 힌트");
    await page.locator("#card-memo").check();
    await expect(boxCard.locator(".print-card-memo")).toHaveCount(0);
    // A5로 바꾸면 다시 STAR 힌트·메모 칸 표시
    await page.locator("#card-size").selectOption("a5");
    await expect(page.locator(".print-card").first()).toContainText("STAR 힌트");
    await expect(page.locator(".print-card").first().locator(".print-card-memo")).toBeVisible();
    await page.locator("#card-memo").uncheck();
    await page.locator("#card-size").selectOption("box");

    // 인쇄 미리보기: 2열 그리드, 8장마다 페이지 나눔 규칙
    await page.emulateMedia({ media: "print" });
    await expect(page.locator(".cards-controls")).toBeHidden();
    await expect(page.locator(".print-card.card-box").first()).toBeVisible();
    const printInfo = await page.evaluate(() => {
      const wrap = document.querySelector(".cards-preview") as HTMLElement;
      const style = getComputedStyle(wrap);
      let breakRule = "";
      const collect = (rules: CSSRuleList): void => {
        for (const rule of Array.from(rules)) {
          const r = rule as CSSStyleRule & { cssRules?: CSSRuleList };
          if (r.selectorText?.includes(".print-card.card-box:nth-child(8n)")) {
            breakRule = r.style.breakAfter || r.style.pageBreakAfter || "";
          }
          if (r.cssRules) collect(r.cssRules);
        }
      };
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          collect(sheet.cssRules);
        } catch {
          // 접근 불가 스타일시트 무시
        }
      }
      return { display: style.display, cols: style.gridTemplateColumns.split(" ").length, breakRule };
    });
    expect(printInfo.display).toBe("grid");
    expect(printInfo.cols).toBe(2);
    expect(printInfo.breakRule).toBe("page");
    const pdf = await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  });
});

test.describe("설정: 모델 프리셋·공용 기기 프리셋·기록 내보내기/가져오기", () => {
  test("모델 변경, 공용 기기 프리셋(녹음 끄기·기기 키 삭제), JSON 내보내기·가져오기 검증", async ({ page }) => {
    // 1) 완료 세션 하나 만들고 목표 추가
    await gotoSetupAndGenerate(page, { job: "간호사", count: 5, prepSec: 0 });
    await startPracticeFromPreview(page);
    await finishAnswer(page);
    await page.locator("#answer-memo").fill(LONG_MEMO);
    await page.locator('input[name="star-s"]').check();
    await page.getByRole("button", { name: "여기서 연습 마치기" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "리포트 만들기" }).click();
    await expect(page.locator(".report-paper")).toBeVisible();
    await page.locator("#goal-input").fill("내보내기 목표");
    await page.getByRole("button", { name: "목표 추가" }).click();
    await expect(page.locator(".report-goals-screen .report-goal")).toHaveCount(1);

    // 2) 설정: 모델 프리셋과 직접 입력
    await page.goto(`${BASE}/#/settings`);
    await expect(page.locator("#settings-model-preset")).toHaveValue("gemini-2.5-flash");
    await expect(page.locator(".model-custom-row")).toBeHidden();
    await page.locator("#settings-model-preset").selectOption("gemini-2.5-flash-lite");
    await expect(page.locator("#settings-model-note")).toHaveText("현재 모델: gemini-2.5-flash-lite");
    expect(
      JSON.parse((await page.evaluate(() => localStorage.getItem("mock-interview-coach:v1:settings")))!).geminiModel,
    ).toBe("gemini-2.5-flash-lite");
    await page.locator("#settings-model-preset").selectOption("custom");
    await expect(page.locator(".model-custom-row")).toBeVisible();
    await page.locator("#settings-model-custom").fill("gemini-2.5-flash-preview");
    await page.locator("#settings-model-custom").press("Tab");
    await expect(page.locator("#settings-model-note")).toHaveText("현재 모델: gemini-2.5-flash-preview");
    await page.locator("#settings-model-preset").selectOption("gemini-2.5-flash");
    await expect(page.locator(".model-custom-row")).toBeHidden();

    // 3) 공용 기기 프리셋: 기기에 저장된 AI 키 삭제 + 녹음 끄기 + 저장 시 즉시 삭제
    await page.locator("#settings-open-key-modal").click();
    const keyDialog = page.getByRole("dialog");
    await keyDialog.locator("#apikey-input").fill("AIza-device-key-999999");
    await keyDialog.locator("#apikey-remember").check();
    await keyDialog.locator("#apikey-save").click();
    await expect(keyDialog.locator("#apikey-status")).toContainText("이 기기에 저장됨");
    await page.keyboard.press("Escape");
    await expect(keyDialog).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem("mock-interview-coach:v1:apiKey"))).toBe("AIza-device-key-999999");
    await expect(page.locator("#set-recording")).toBeChecked();
    await page.locator("#settings-shared-preset-btn").click();
    await expect(page.locator("#settings-shared-preset-note")).toContainText("공용 기기 프리셋을 적용했어요");
    await expect(page.locator("#settings-key-state")).toContainText("저장된 키 없음");
    expect(await page.evaluate(() => localStorage.getItem("mock-interview-coach:v1:apiKey"))).toBeNull();
    await expect(page.locator("#set-recording")).not.toBeChecked();
    await expect(page.locator("#set-delete-on-save")).toBeChecked();
    const settingsAfter = JSON.parse((await page.evaluate(() => localStorage.getItem("mock-interview-coach:v1:settings")))!);
    expect(settingsAfter.recordingEnabled).toBe(false);
    expect(settingsAfter.deleteRecordingOnSave).toBe(true);

    // 4) 내보내기: 완료 세션 1개, 초안·키·녹음·공고 원문 제외
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.locator("#settings-export-btn").click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^mock-interview-coach-\d{8}\.json$/);
    const exportPath = await download.path();
    const exported = JSON.parse(await readFile(exportPath!, "utf8"));
    expect(exported.format).toBe("mock-interview-coach");
    expect(exported.version).toBe(1);
    expect(exported.promptsVersion).toBe(1);
    expect(exported.sessions).toHaveLength(1);
    const exportedJson = JSON.stringify(exported);
    expect(exportedJson).not.toContain("apiKey");
    expect(exportedJson).not.toContain("postingText");
    expect(exportedJson).not.toContain("recording");
    expect(exportedJson).not.toContain("currentIndex");
    expect(exported.sessions[0].nextGoals[0].text).toBe("내보내기 목표");
    expect(exported.sessions[0].runs[0].answerMemo).toBe(LONG_MEMO);
    expect(await page.locator("#settings-import-note").textContent()).toContain("연습 기록 1개를 JSON 파일로 내보냈어요");

    // 5) 가져오기: 기존 기록 중복 1 + 새 기록 1 + 초안 1(제외) + 공고 원문(무시)
    const dir = await mkdtemp(join(tmpdir(), "mic-import-"));
    const baseSession = exported.sessions[0];
    const importedNew = {
      ...baseSession,
      id: "imported-session-1",
      createdAt: baseSession.createdAt + 60_000,
      updatedAt: baseSession.createdAt + 60_000,
      config: { ...baseSession.config, job: "웹 개발자", postingText: "가져오면 안 되는 공고 원문", postingPublicConfirmed: true },
      questions: baseSession.questions.map((q: Record<string, unknown>) => ({ ...q, text: `가져온 질문: ${String(q.text)}` })),
      nextGoals: [{ text: "가져온 목표", fromAi: false }],
    };
    const draft = { ...baseSession, id: "draft-import-1", completed: false };
    const importPath = join(dir, "import.json");
    await writeFile(
      importPath,
      JSON.stringify({ format: "mock-interview-coach", version: 1, exportedAt: Date.now(), promptsVersion: 1, sessions: [baseSession, importedNew, draft] }),
    );
    await page.setInputFiles("#settings-import-input", importPath);
    const importDialog = page.getByRole("dialog");
    await expect(importDialog).toContainText("새 기록 1개를 가져와요.");
    await expect(importDialog).toContainText("이미 있는 기록 1개는 건너뛰어요.");
    await expect(importDialog).toContainText("초안 1개는 제외해요.");
    await importDialog.getByRole("button", { name: "취소" }).click();
    await expect(importDialog).toBeHidden();

    await page.setInputFiles("#settings-import-input", importPath);
    await page.getByRole("dialog").getByRole("button", { name: "가져오기" }).click();
    await expect(page.locator("#settings-import-note")).toContainText("연습 기록 1개를 가져왔어요.");
    await expect(page.locator("#settings-import-note")).toContainText("중복 1개 건너뜀");

    // 홈 최근 연습 2개 + 가져온 세션에 공고 원문이 저장되지 않음
    await page.goto(`${BASE}/#/home`);
    await expect(page.locator(".recent-item")).toHaveCount(2);
    await expect(page.locator(".recent-item").first()).toContainText("웹 개발자");
    const stored = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open("mock-interview-coach");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const all = await new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
        const req = db.transaction("sessions").objectStore("sessions").getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return JSON.stringify(all);
    });
    expect(stored).not.toContain("가져오면 안 되는 공고 원문");
    expect(JSON.parse(stored).map((s: { id: string }) => s.id).sort()).toEqual(
      [baseSession.id, "imported-session-1"].sort(),
    );

    // 6) 잘못된 파일은 거부
    const wrongPath = join(dir, "wrong.json");
    await writeFile(wrongPath, JSON.stringify({ format: "other-app", version: 1, sessions: [] }));
    await page.goto(`${BASE}/#/settings`);
    await page.setInputFiles("#settings-import-input", wrongPath);
    await expect(page.locator("#settings-import-note")).toContainText("가져오지 못했어요");
    await expect(page.locator("#settings-import-note")).toContainText("format 불일치");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.goto(`${BASE}/#/home`);
    await expect(page.locator(".recent-item")).toHaveCount(2);
  });
});

test.describe("교사 제작 질문 팩 가져오기/내보내기·생성 반영", () => {
  test("양식 내려받기 → 가져오기 → 질문 은행 필터·생성 반영 → 내보내기 → 삭제, 금지 팩 거부", async ({ page }) => {
    await page.goto(`${BASE}/#/bank`);
    await expect(page.locator(".bank-count")).toHaveText("전체 261문항 중 261문항");

    // 양식 내려받기
    const [tplDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.locator("#pack-template-btn").click(),
    ]);
    expect(tplDownload.suggestedFilename()).toBe("mock-interview-coach-pack-template.json");
    const tplPath = await tplDownload.path();
    const tpl = JSON.parse(await readFile(tplPath!, "utf8"));
    expect(tpl.format).toBe("mock-interview-coach-pack");
    expect(tpl.id).toBe("sample-cafe");

    // 가져오기
    await expect(page.locator("#pack-import-note")).toContainText("질문 팩 양식(JSON)을 내려받았어요");
    await page.setInputFiles("#pack-import-input", tplPath!);
    await expect(page.locator("#pack-import-note")).toContainText("질문 팩 1개(문항 2개)를 가져왔어요");
    await expect(page.locator(".custom-pack-row")).toHaveCount(1);
    await expect(page.locator(".custom-pack-row")).toContainText("예시 · 카페 서비스");
    await expect(page.locator(".bank-count")).toHaveText("전체 263문항 중 263문항");
    await expect(page.locator(".bank-card")).toHaveCount(263);

    // 같은 팩 다시 가져오기 → 거부
    await page.setInputFiles("#pack-import-input", tplPath!);
    await expect(page.locator("#pack-import-note")).toContainText("이미 있는 팩 id");

    // 금지 질문이 든 팩 거부
    const dir = await mkdtemp(join(tmpdir(), "mic-pack-"));
    const badPath = join(dir, "bad-pack.json");
    await writeFile(
      badPath,
      JSON.stringify({
        format: "mock-interview-coach-pack",
        version: 1,
        id: "bad-pack",
        kind: "vocational",
        label: "나쁜 팩",
        description: "",
        keywords: ["테스트"],
        questions: [
          {
            category: "experience",
            template: "몇 살이고 결혼할 계획이 있나요?",
            intent: "지원자 개인 정보",
            starHint: "솔직하게 말해 보세요",
          },
        ],
      }),
    );
    await page.setInputFiles("#pack-import-input", badPath);
    await expect(page.locator("#pack-import-note")).toContainText("금지 질문");
    await expect(page.locator(".custom-pack-row")).toHaveCount(1);

    // 필터: 가져온 팩
    await page.locator("#bank-family").selectOption("pack:sample-cafe");
    await expect(page.locator(".bank-count")).toHaveText("전체 263문항 중 2문항");
    await expect(page.locator(".bank-card")).toHaveCount(2);
    await expect(page.locator(".bank-card").first()).toContainText("팩 · 예시 · 카페 서비스");

    // 필터: 기본 제공 대입 팩
    await page.locator("#bank-family").selectOption("pack:college-situation");
    await expect(page.locator(".bank-count")).toHaveText("전체 263문항 중 4문항");

    // 생성 반영: 바리스타(키워드 '카페'·'바리스타') + 10문항 세트에서 다른 질문 조합을 누르며 팩 문항 확인
    await page.goto(`${BASE}/#/setup`);
    await page.locator("#job-input").fill("바리스타");
    await page.locator("#prep-sec").selectOption("0");
    await page.locator("#question-count").selectOption("10");
    await page.getByRole("button", { name: /질문 세트 만들기/ }).click();
    await expect(page.locator(".qset-card")).toHaveCount(10);
    let foundPack = false;
    for (let i = 0; i < 8 && !foundPack; i++) {
      const texts = await page.locator(".qset-card").allTextContents();
      if (texts.some((t) => t.includes("팩 · 예시 · 카페 서비스"))) {
        foundPack = true;
        break;
      }
      await page.getByRole("button", { name: "다른 질문 조합" }).click();
      await page.waitForTimeout(80);
    }
    expect(foundPack).toBe(true);
    await expect(page.locator(".qset-card").filter({ hasText: "팩 · 예시 · 카페 서비스" }).first()).toContainText("바리스타");

    // 내보내기 → 삭제
    await page.goto(`${BASE}/#/bank`);
    const row = page.locator(".custom-pack-row");
    const [packDownload] = await Promise.all([
      page.waitForEvent("download"),
      row.getByRole("button", { name: "내보내기" }).click(),
    ]);
    expect(packDownload.suggestedFilename()).toBe("mock-interview-coach-pack-sample-cafe.json");
    const exportedPack = JSON.parse(await readFile((await packDownload.path())!, "utf8"));
    expect(exportedPack.packs[0].id).toBe("sample-cafe");
    expect(exportedPack.packs[0].questions).toHaveLength(2);

    await row.getByRole("button", { name: "삭제" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("가져온 질문 팩을 삭제할까요?");
    await dialog.getByRole("button", { name: "팩 삭제" }).click();
    await expect(page.locator(".custom-pack-row")).toHaveCount(0);
    await expect(page.locator("#pack-import-note")).toContainText("삭제했어요");
    await expect(page.locator(".bank-count")).toHaveText("전체 261문항 중 261문항");
  });
});

test.describe("타이머 접근성: 30초/10초 마커·진동·Enter 단축키", () => {
  test("Enter로 준비 건너뛰기·답변 마치기, 30초·10초 남음 표시, 종료 시 진동", async ({ page }) => {
    await installMocks(page, { speech: true, chime: true, vibrate: true });
    const startTime = new Date("2026-12-26T11:00:00");
    await page.clock.install({ time: startTime });
    await page.clock.pauseAt(startTime);

    await gotoSetupAndGenerate(page, {
      job: "간호사",
      count: 5,
      answerSec: 60,
      prepSec: 15,
      tts: false,
      chime: true,
    });
    await startPracticeFromPreview(page);
    await expect(page.locator(".timer-digits")).toHaveText("00:15");
    await expect(page.locator(".timer-marker")).toBeHidden();
    // 단축키 안내가 보인다
    await expect(page.locator(".iv-shortcut-hint")).toContainText("Enter");

    // Enter 단축키로 준비 건너뛰기 (포커스가 버튼·입력칸에 없을 때)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
    await page.keyboard.press("Enter");
    await expect(page.locator(".phase-banner")).toHaveText("답변을 시작하세요!");
    await expect(page.locator(".timer-digits")).toHaveText("01:00");

    // 30초 남음
    await page.clock.runFor(30_000);
    await expect(page.locator(".timer-marker")).toBeVisible();
    await expect(page.locator(".timer-marker")).toHaveText("30초 남았어요");
    await expect(page.locator(".timer-digits")).toHaveText("00:30");

    // 10초 남음
    await page.clock.runFor(20_000);
    await expect(page.locator(".timer-marker")).toHaveText("10초 남았어요");
    await expect(page.locator(".timer-digits")).toHaveText("00:10");

    // 종료: 배너·차임·진동, 마커 숨김
    await page.clock.runFor(10_000);
    await expect(page.locator(".phase-banner")).toContainText("시간이 끝났어요. 계속 말해도 괜찮아요.");
    await expect(page.locator(".timer-marker")).toBeHidden();
    expect(await page.evaluate(() => (window as unknown as { __vibrations: unknown[] }).__vibrations)).toEqual([[120, 80, 120]]);
    expect(await page.evaluate(() => (window as unknown as { __chimeCount: number }).__chimeCount)).toBe(1);

    // Enter 단축키로 답변 마치기
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
    await page.keyboard.press("Enter");
    await expect(page.locator(".review-screen")).toBeVisible();
  });
});
