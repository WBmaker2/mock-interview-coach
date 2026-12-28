import { clearApiKey, loadApiKey, maskApiKey, saveApiKey } from "../ai/api-key";
import { AI_ERROR_MESSAGES, AiError, testGeminiConnection } from "../ai/gemini";
import { DEFAULT_GEMINI_MODEL } from "../ai/prompt";
import { getState } from "../app/store";
import { h, showToast } from "./dom";
import { icon } from "./icon";
import { openModal, type ModalHandle } from "./modal";

/** Google AI Studio API 키 발급 페이지 */
export const API_KEY_CREATE_URL = "https://aistudio.google.com/apikey";

/** 헤더의 API 키 버튼 배지(설정됨/없음/공용 PC)를 최신 상태로 갱신한다. */
export function refreshApiKeyIndicator(): void {
  const btn = document.getElementById("nav-api-key");
  if (!btn) return;
  const state = loadApiKey();
  const badge = btn.querySelector<HTMLElement>(".nav-key-badge");
  if (badge) {
    badge.textContent = state.key ? (state.memoryOnly ? "공용 PC" : "설정됨") : "없음";
    badge.dataset.state = state.key ? (state.memoryOnly ? "memory" : "on") : "off";
  }
  btn.setAttribute(
    "aria-label",
    state.key ? "API 키 설정 (키 설정됨)" : "API 키 설정 (키 없음)",
  );
}

/**
 * AI 키 오버레이 팝업.
 * - API 키 발급 링크(Google AI Studio, 새 탭)
 * - 키 입력·저장·삭제, 연결 테스트
 * - "이 기기에 키 저장" / "공용 PC예요 — 키를 저장하지 않아요" 체크박스
 */
export function openApiKeyModal(options: { onClose?: () => void } = {}): ModalHandle {
  const initial = loadApiKey();
  const keyInput = h("input", {
    id: "apikey-input",
    type: "password",
    class: "input",
    autocomplete: "off",
    spellcheck: "false",
    placeholder: "Gemini API 키 (AIza...)",
    "aria-describedby": "apikey-status apikey-help",
  });
  const sharedInput = h("input", {
    type: "checkbox",
    id: "apikey-shared",
    checked: initial.memoryOnly,
  });
  const rememberInput = h("input", {
    type: "checkbox",
    id: "apikey-remember",
    checked: initial.persisted,
    disabled: initial.memoryOnly,
  });
  const status = h("p", { id: "apikey-status", class: "key-state", role: "status", "aria-live": "polite" });
  const errorEl = h("p", { class: "field-error", id: "apikey-error", role: "alert", hidden: true });
  const testResult = h("p", {
    id: "apikey-test-result",
    class: "test-result",
    role: "status",
    "aria-live": "polite",
  });

  function refreshStatus(): void {
    const state = loadApiKey();
    if (!state.key) {
      status.textContent =
        "저장된 키 없음 — AI 기능은 선택이라 키가 없어도 연습·리포트는 모두 동작해요.";
    } else if (state.memoryOnly) {
      status.textContent = `사용 중인 키: ${maskApiKey(state.key)} (공용 PC 모드 · 저장하지 않음 · 이 탭을 닫으면 삭제)`;
    } else if (state.persisted) {
      status.textContent = `저장된 키: ${maskApiKey(state.key)} (이 기기에 저장됨)`;
    } else {
      status.textContent = `저장된 키: ${maskApiKey(state.key)} (이 탭에만 저장됨 · 탭을 닫으면 삭제)`;
    }
  }

  sharedInput.addEventListener("change", () => {
    if (sharedInput.checked) {
      rememberInput.checked = false;
      rememberInput.disabled = true;
    } else {
      rememberInput.disabled = false;
    }
  });

  const saveBtn = h(
    "button",
    { type: "button", class: "btn btn-primary", id: "apikey-save" },
    "키 저장",
  );
  const testBtn = h(
    "button",
    { type: "button", class: "btn btn-secondary", id: "apikey-test" },
    "연결 테스트",
  );
  const deleteBtn = h(
    "button",
    { type: "button", class: "btn btn-ghost btn-danger-text", id: "apikey-delete" },
    "키 삭제",
  );

  saveBtn.addEventListener("click", () => {
    const value = keyInput.value.trim();
    if (!value) {
      errorEl.hidden = false;
      errorEl.textContent = "API 키를 입력해 주세요.";
      keyInput.focus();
      return;
    }
    errorEl.hidden = true;
    errorEl.textContent = "";
    const memoryOnly = sharedInput.checked;
    const remember = !memoryOnly && rememberInput.checked;
    saveApiKey(value, remember, { memoryOnly });
    keyInput.value = "";
    testResult.textContent = "";
    testResult.className = "test-result";
    refreshStatus();
    refreshApiKeyIndicator();
    showToast(
      memoryOnly
        ? "공용 PC 모드: 키를 저장하지 않고 이 탭에서만 사용해요."
        : remember
          ? "API 키를 이 기기에 저장했어요."
          : "API 키를 이 탭에만 저장했어요.",
    );
  });

  deleteBtn.addEventListener("click", () => {
    clearApiKey();
    keyInput.value = "";
    sharedInput.checked = false;
    rememberInput.checked = false;
    rememberInput.disabled = false;
    errorEl.hidden = true;
    testResult.textContent = "";
    testResult.className = "test-result";
    refreshStatus();
    refreshApiKeyIndicator();
    showToast("저장된 API 키를 삭제했어요.");
  });

  testBtn.addEventListener("click", async () => {
    const typed = keyInput.value.trim();
    const key = typed || loadApiKey().key;
    if (!key) {
      testResult.className = "test-result is-error";
      testResult.textContent = "먼저 API 키를 입력하거나 저장해 주세요.";
      keyInput.focus();
      return;
    }
    saveBtn.disabled = true;
    testBtn.disabled = true;
    deleteBtn.disabled = true;
    testResult.className = "test-result";
    testResult.textContent = "연결을 확인하고 있어요…";
    try {
      const model = getState().settings.geminiModel || DEFAULT_GEMINI_MODEL;
      await testGeminiConnection(key, model);
      testResult.className = "test-result is-ok";
      testResult.textContent = `연결 성공: ${model} 모델에 요청할 수 있어요.${
        typed ? " (테스트한 키는 저장되지 않았어요 — 사용하려면 '키 저장'을 눌러 주세요.)" : ""
      }`;
    } catch (err) {
      testResult.className = "test-result is-error";
      testResult.textContent =
        err instanceof AiError ? err.message : AI_ERROR_MESSAGES.unavailable;
    } finally {
      saveBtn.disabled = false;
      testBtn.disabled = false;
      deleteBtn.disabled = false;
    }
  });

  const createLink = h(
    "a",
    {
      class: "api-key-link",
      id: "apikey-create-link",
      href: API_KEY_CREATE_URL,
      target: "_blank",
      rel: "noopener noreferrer",
    },
    icon("external", 16),
    "API 키 발급받기 (Google AI Studio)",
    h("span", { class: "sr-only" }, " (새 창에서 열림)"),
  );

  const content = h(
    "div",
    { class: "api-key-modal" },
    h(
      "p",
      { class: "hint" },
      "Google AI Studio에서 발급받은 Gemini API 키를 넣으면 문항별 AI 피드백·세션 요약·맞춤 질문 제안을 쓸 수 있어요. 키가 없거나 오프라인이어도 연습·리포트는 모두 동작해요.",
    ),
    h(
      "div",
      { class: "api-key-link-row" },
      createLink,
      h("span", { class: "muted small" }, "로그인 후 'API 키 만들기'를 눌러 복사하세요."),
    ),
    h(
      "div",
      { class: "field" },
      h("label", { class: "label", for: "apikey-input" }, "Gemini API 키"),
      keyInput,
    ),
    h(
      "fieldset",
      { class: "apikey-storage-options" },
      h("legend", null, "키 저장 방식"),
      h(
        "label",
        { class: "check-label", for: "apikey-remember" },
        rememberInput,
        h(
          "span",
          null,
          "이 기기에 키 저장 ",
          h("small", { class: "muted" }, "(체크 안 하면 이 탭에만 저장 · 공용 기기에서는 체크하지 마세요)"),
        ),
      ),
      h(
        "label",
        { class: "check-label", for: "apikey-shared" },
        sharedInput,
        h(
          "span",
          null,
          "공용 PC예요 — 키를 저장하지 않아요 ",
          h("small", { class: "muted" }, "(메모리에서만 사용 · 새로고침·탭 닫기로 삭제)"),
        ),
      ),
    ),
    errorEl,
    status,
    h(
      "div",
      { class: "settings-actions" },
      saveBtn,
      testBtn,
      deleteBtn,
    ),
    testResult,
    h(
      "p",
      { class: "hint", id: "apikey-help" },
      "키는 요청 헤더로만 Google Gemini에 전달되고 주소·로그·리포트·내보내기에 남지 않아요. AI에는 동의 후 현재 질문·직업·역량·답변 메모·STAR 체크만 전송하고 녹음·공고 원문은 보내지 않아요(맞춤 질문 제안은 동의 후 공개 공고만 전송).",
    ),
  );

  refreshStatus();
  return openModal({
    title: "AI 키 설정 (Gemini)",
    content,
    size: "md",
    onClose: () => options.onClose?.(),
  });
}
