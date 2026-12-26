import { expect, type Page } from "@playwright/test";

// GitHub Actions처럼 base 경로가 붙는 빌드에서는 E2E_BASE_PATH=/mock-interview-coach 로 실행한다.
export const BASE = `http://127.0.0.1:4325${process.env.E2E_BASE_PATH ?? ""}`;

export type MockOptions = {
  speech?: boolean;
  chime?: boolean;
  vibrate?: boolean;
  recorder?: "ok" | "unsupported" | "denied";
};

/** TTS·차임·MediaRecorder·마이크 권한을 테스트용으로 모킹한다. */
export async function installMocks(page: Page, opts: MockOptions = {}): Promise<void> {
  await page.addInitScript((o: MockOptions) => {
    const w = window as unknown as Record<string, unknown>;
    if (o.speech) {
      w.__spoken = [];
      class FakeUtterance {
        text: string;
        lang = "";
        rate = 1;
        pitch = 1;
        voice: unknown = null;
        onend: (() => void) | null = null;
        constructor(text: string) {
          this.text = text;
        }
      }
      Object.defineProperty(w, "SpeechSynthesisUtterance", {
        value: FakeUtterance,
        configurable: true,
        writable: true,
      });
      const synth = {
        getVoices: () => [{ lang: "ko-KR", name: "Test Korean", default: true }],
        speak: (utter: { text: string; onend?: (() => void) | null }) => {
          (w.__spoken as string[]).push(utter.text);
          setTimeout(() => utter.onend?.(), 0);
        },
        cancel: () => {},
      };
      Object.defineProperty(w, "speechSynthesis", {
        value: synth,
        configurable: true,
        writable: true,
      });
    }
    if (o.chime) {
      w.__chimeCount = 0;
      class FakeParam {
        value = 0;
        setValueAtTime(): void {}
        exponentialRampToValueAtTime(): void {}
      }
      class FakeNode {
        connect(): FakeNode {
          return this;
        }
      }
      class FakeOsc extends FakeNode {
        type = "";
        frequency = new FakeParam();
        start(): void {}
        stop(): void {}
      }
      class FakeGain extends FakeNode {
        gain = new FakeParam();
      }
      class FakeAudioContext {
        currentTime = 0;
        destination = new FakeNode();
        constructor() {
          // 차임 한 번 = AudioContext 한 번 생성
          w.__chimeCount = (w.__chimeCount as number) + 1;
        }
        createOscillator(): FakeOsc {
          return new FakeOsc();
        }
        createGain(): FakeGain {
          return new FakeGain();
        }
        close(): Promise<void> {
          return Promise.resolve();
        }
      }
      Object.defineProperty(w, "AudioContext", { value: FakeAudioContext, configurable: true, writable: true });
      Object.defineProperty(w, "webkitAudioContext", { value: FakeAudioContext, configurable: true, writable: true });
    }
    if (o.vibrate) {
      w.__vibrations = [];
      const vibrate = (pattern: number | number[]): boolean => {
        (w.__vibrations as unknown[]).push(pattern);
        return true;
      };
      try {
        Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true, writable: true });
      } catch {
        // 무시
      }
    }
    if (o.recorder === "unsupported") {
      Object.defineProperty(w, "MediaRecorder", { value: undefined, configurable: true, writable: true });
    } else if (o.recorder === "ok" || o.recorder === "denied") {
      w.__micRequests = 0;
      const mediaDevices = {
        getUserMedia: async () => {
          w.__micRequests = (w.__micRequests as number) + 1;
          if (o.recorder === "denied") {
            const err = new Error("Permission denied");
            err.name = "NotAllowedError";
            throw err;
          }
          return { getTracks: () => [{ stop(): void {} }] };
        },
      };
      Object.defineProperty(navigator, "mediaDevices", { value: mediaDevices, configurable: true });
      if (o.recorder === "ok") {
        class FakeMediaRecorder {
          static isTypeSupported(mime: string): boolean {
            return mime === "audio/webm;codecs=opus";
          }
          state = "inactive";
          mimeType: string;
          ondataavailable: ((ev: { data: Blob }) => void) | null = null;
          onstop: (() => void) | null = null;
          onerror: (() => void) | null = null;
          constructor(_stream: unknown, options?: { mimeType?: string }) {
            this.mimeType = options?.mimeType ?? "audio/webm";
          }
          start(): void {
            this.state = "recording";
          }
          stop(): void {
            this.state = "inactive";
            const blob = new Blob(["fake-audio-".repeat(40)], { type: this.mimeType });
            setTimeout(() => {
              this.ondataavailable?.({ data: blob });
              this.onstop?.();
            }, 5);
          }
        }
        Object.defineProperty(w, "MediaRecorder", {
          value: FakeMediaRecorder,
          configurable: true,
          writable: true,
        });
      }
    }
  }, opts);
}

export type SetupOptions = {
  type?: "career" | "club" | "college" | "parttime" | "custom";
  job?: string;
  competencies?: string[];
  answerSec?: number;
  prepSec?: number;
  count?: number;
  posting?: string;
  mockInterviewer?: boolean;
  tts?: boolean;
  chime?: boolean;
  pairMode?: boolean;
};

/** 설정 화면으로 이동해 값을 채우고 질문 세트를 만든다. */
export async function gotoSetupAndGenerate(page: Page, opts: SetupOptions = {}): Promise<void> {
  await page.goto(`${BASE}/#/setup`);
  await expect(page.locator("h1.page-title")).toHaveText("새 면접 연습");
  if (opts.type) {
    await page.locator(`input[name="interviewType"][value="${opts.type}"]`).check();
  }
  if (opts.job !== undefined) {
    await page.locator("#job-input").fill(opts.job);
  }
  for (const c of opts.competencies ?? []) {
    const box = page.locator(`input[name="competencies"][value="${c}"]`);
    if (!(await box.isChecked())) await box.check();
  }
  if (opts.answerSec) await page.locator("#answer-sec").selectOption(String(opts.answerSec));
  if (opts.prepSec !== undefined) await page.locator("#prep-sec").selectOption(String(opts.prepSec));
  if (opts.count) await page.locator("#question-count").selectOption(String(opts.count));
  if (opts.mockInterviewer === false) await page.locator("#mock-interviewer").uncheck();
  if (opts.tts === false) await page.locator("#tts-enabled").uncheck();
  if (opts.chime === false) await page.locator("#chime-enabled").uncheck();
  if (opts.pairMode) await page.locator("#pair-mode").check();
  if (opts.posting) {
    await page.locator("#posting-input").fill(opts.posting);
    await page.locator("#posting-confirm").check();
  }
  await page.getByRole("button", { name: "질문 세트 만들기" }).click();
  await expect(page.locator(".qset-card").first()).toBeVisible();
}

/** 질문 세트 미리보기에서 연습을 시작한다. */
export async function startPracticeFromPreview(page: Page): Promise<void> {
  await page.getByRole("button", { name: /이 세트로 연습 시작/ }).click();
  // 짝 면접관 모드에서는 면접관 인계 화면이 먼저 나온다.
  await expect(page.locator(".interview-screen, .handoff-interviewer")).toBeVisible();
}

/** 준비 시간이 있으면 건너뛰고 답변 단계로 간다. */
export async function skipPrepIfShown(page: Page): Promise<void> {
  const skip = page.getByRole("button", { name: "준비 건너뛰기" });
  if (await skip.isVisible()) await skip.click();
  await expect(page.getByRole("button", { name: "답변 마치기" })).toBeVisible();
}

/** 답변을 마치고 리뷰 화면으로 넘어간다. */
export async function finishAnswer(page: Page): Promise<void> {
  await page.getByRole("button", { name: "답변 마치기" }).click();
  await expect(page.locator(".review-screen")).toBeVisible();
}

/** 리뷰 화면에서 마지막 질문이 아니면 '다음 질문'으로 넘어가고 답변을 끝낸다. */
export async function answerQuickly(page: Page): Promise<void> {
  await skipPrepIfShown(page);
  await finishAnswer(page);
}

/** 연습을 끝내고 리포트로 이동한다. */
export async function finishPractice(page: Page): Promise<void> {
  const nextBtn = page.locator(".review-actions-main .next-btn");
  const label = (await nextBtn.textContent()) ?? "";
  if (label.includes("연습 마치기")) {
    await nextBtn.click();
  } else {
    await page.getByRole("button", { name: "여기서 연습 마치기" }).click();
  }
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "리포트 만들기" }).click();
  await expect(page.locator(".report-paper")).toBeVisible();
}

/** AI 피드백 동의 모달에서 동의하고 응답을 기다린다. */
export async function askAiAndConsent(page: Page): Promise<void> {
  await page.locator(".ai-ask-btn").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "동의하고 받기" }).click();
}

/** 설정 화면에서 AI 키 팝업을 열어 API 키를 저장하고 닫는다. */
export async function saveApiKeyInSettings(page: Page, key: string, remember = false): Promise<void> {
  await page.goto(`${BASE}/#/settings`);
  await page.locator("#settings-open-key-modal").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.locator("#apikey-input").fill(key);
  if (remember) await dialog.locator("#apikey-remember").check();
  await dialog.locator("#apikey-save").click();
  await expect(dialog.locator("#apikey-status")).toContainText("저장된 키");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
}

/** Gemini 모킹 응답을 만든다. */
export function geminiOk(feedback: Record<string, unknown>): { status: number; body: string } {
  return {
    status: 200,
    body: JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(feedback) }] } }],
    }),
  };
}

export const SAMPLE_FEEDBACK = {
  strengths: ["상황과 행동을 구체적으로 썼어요."],
  improvements: ["결과를 한 문장 더 적어 보세요."],
  starGaps: ["R"],
  followUpQuestion: "그 경험에서 배운 점을 간호에 어떻게 적용할 수 있나요?",
  safety: null,
};

/** 키보드 Tab으로 특정 텍스트/라벨을 가진 요소에 포커스가 갈 때까지 이동한다. */
export async function tabUntil(page: Page, matcher: string, max = 160): Promise<void> {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    const matched = await page.evaluate((needle: string) => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return false;
      const labelText =
        (el.closest("label")?.textContent ?? "") +
        " " +
        (el.id ? (document.querySelector(`label[for="${el.id}"]`)?.textContent ?? "") : "");
      const haystack = [
        labelText,
        el.getAttribute("aria-label") ?? "",
        el.textContent ?? "",
        (el as HTMLInputElement).value ?? "",
      ].join(" ");
      return haystack.includes(needle);
    }, matcher);
    if (matched) return;
  }
  throw new Error(`Tab으로 찾지 못했어요: ${matcher}`);
}

export const LONG_MEMO =
  "중학교 때 아픈 할머니를 간호하시는 모습을 보고 간호사의 가치를 배웠습니다. " +
  "제가 직접 3개월 동안 매일 1시간씩 곁을 지키며 돌봄을 도왔고, 그 결과 할머니가 10분 더 걸을 수 있게 되었습니다. " +
  "환자 입장에서 배려와 책임감이 가장 중요하다고 생각하며, 힘든 순간에도 끝까지 곁을 지키는 간호사가 되고 싶습니다.";
