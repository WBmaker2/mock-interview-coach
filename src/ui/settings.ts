import { navigate } from "../app/router";
import {
  applySettingsToDocument,
  getState,
  setState,
  updateSettings,
} from "../app/store";
import {
  AI_ERROR_MESSAGES,
  AiError,
  testGeminiConnection,
} from "../ai/gemini";
import {
  clearApiKey,
  loadApiKey,
  maskApiKey,
  saveApiKey,
} from "../ai/api-key";
import { DEFAULT_GEMINI_MODEL } from "../ai/prompt";
import {
  DEFAULT_SETTINGS,
  clearLocalAppData,
  defaultConfig,
} from "../storage/local";
import {
  clearAllData,
  countCompletedSessions,
  countRecordings,
  deleteAllRecordings,
} from "../storage/idb";
import { isChimeSupported } from "../media/chime";
import { isRecordingSupported } from "../media/recorder";
import { isSpeechSupported } from "../media/speech";
import type { Settings } from "../domain/types";
import { h, showToast } from "./dom";
import { icon } from "./icon";
import { openConfirm } from "./modal";
import type { ViewResult } from "./view-types";

export function renderSettings(): ViewResult {
  let destroyed = false;
  const settings = getState().settings;
  const speechSupported = isSpeechSupported();
  const recordingSupported = isRecordingSupported();

  /* ---------- AI 키 ---------- */
  const keyStateInfo = h("p", { class: "key-state", role: "status", "aria-live": "polite" });
  const keyInput = h("input", {
    id: "settings-api-key",
    type: "password",
    class: "input",
    autocomplete: "off",
    spellcheck: "false",
    placeholder: "Gemini API 키 (AIza...)",
    "aria-describedby": "key-help key-state",
  });
  const rememberKey = h("input", { type: "checkbox", id: "settings-remember-key", checked: loadApiKey().persisted });
  const keyError = h("p", { class: "field-error", role: "alert", hidden: true });
  const testResult = h("p", { class: "test-result", role: "status", "aria-live": "polite" });

  function refreshKeyState(): void {
    const state = loadApiKey();
    if (state.key) {
      keyStateInfo.textContent = `저장된 키: ${maskApiKey(state.key)} (${state.persisted ? "이 기기에 저장됨" : "이 탭에만 저장됨 · 탭을 닫으면 삭제"})`;
    } else {
      keyStateInfo.textContent = "저장된 키 없음 — AI 피드백은 선택 기능이라 키가 없어도 연습·리포트는 모두 동작해요.";
    }
  }

  const saveKeyBtn = h("button", { type: "button", class: "btn btn-primary" }, "키 저장");
  const testKeyBtn = h("button", { type: "button", class: "btn btn-secondary" }, "연결 테스트");
  const deleteKeyBtn = h("button", { type: "button", class: "btn btn-ghost btn-danger-text" }, "키 삭제");

  saveKeyBtn.addEventListener("click", () => {
    const value = keyInput.value.trim();
    if (!value) {
      keyError.hidden = false;
      keyError.textContent = "API 키를 입력해 주세요.";
      keyInput.focus();
      return;
    }
    keyError.hidden = true;
    keyError.textContent = "";
    saveApiKey(value, rememberKey.checked);
    keyInput.value = "";
    refreshKeyState();
    testResult.textContent = "";
    testResult.className = "test-result";
    showToast(rememberKey.checked ? "API 키를 이 기기에 저장했어요." : "API 키를 이 탭에만 저장했어요.");
  });

  deleteKeyBtn.addEventListener("click", () => {
    clearApiKey();
    keyInput.value = "";
    testResult.textContent = "";
    testResult.className = "test-result";
    refreshKeyState();
    showToast("저장된 API 키를 삭제했어요.");
  });

  testKeyBtn.addEventListener("click", async () => {
    const typed = keyInput.value.trim();
    const key = typed || loadApiKey().key;
    if (!key) {
      testResult.className = "test-result is-error";
      testResult.textContent = "먼저 API 키를 입력하거나 저장해 주세요.";
      keyInput.focus();
      return;
    }
    testKeyBtn.disabled = true;
    testResult.className = "test-result";
    testResult.textContent = "연결을 확인하고 있어요…";
    try {
      const model = getState().settings.geminiModel || DEFAULT_GEMINI_MODEL;
      await testGeminiConnection(key, model);
      if (destroyed) return;
      testResult.className = "test-result is-ok";
      testResult.textContent = `연결 성공: ${model} 모델에 요청할 수 있어요. (키는 저장되지 않았어요${typed ? " — 저장하려면 '키 저장'을 눌러 주세요" : ""})`;
    } catch (err) {
      if (destroyed) return;
      testResult.className = "test-result is-error";
      testResult.textContent =
        err instanceof AiError ? err.message : AI_ERROR_MESSAGES.unavailable;
    } finally {
      testKeyBtn.disabled = false;
    }
  });

  const modelInput = h("input", {
    id: "settings-model",
    type: "text",
    class: "input",
    maxlength: "80",
    value: getState().settings.geminiModel,
    spellcheck: "false",
    autocomplete: "off",
  });
  modelInput.addEventListener("change", () => {
    const clean = modelInput.value.trim().slice(0, 80) || DEFAULT_GEMINI_MODEL;
    modelInput.value = clean;
    updateSettings({ geminiModel: clean });
    showToast("모델 ID를 저장했어요.");
  });

  /* ---------- 공통 토글 ---------- */
  function toggleRow(
    id: string,
    label: string,
    checked: boolean,
    onChange: (value: boolean) => void,
    options: { disabled?: boolean; note?: string; desc?: string } = {},
  ): HTMLElement {
    const input = h("input", { type: "checkbox", id, checked, disabled: options.disabled });
    input.addEventListener("change", () => onChange(input.checked));
    return h(
      "div",
      { class: "toggle-field" },
      h("label", { class: "check-label", for: id }, input, h("span", null, label)),
      options.desc ? h("p", { class: "hint" }, options.desc) : null,
      options.note ? h("p", { class: "hint" }, options.note) : null,
    );
  }

  /* ---------- 읽기·소리 ---------- */
  const ttsToggle = toggleRow(
    "set-tts",
    "질문 읽어주기 (TTS) 사용",
    settings.ttsEnabled && speechSupported,
    (checked) => {
      const patch: Partial<Settings> = { ttsEnabled: checked };
      if (!checked) patch.ttsAutoRead = false;
      updateSettings(patch);
      autoReadInput.disabled = !(checked && speechSupported);
      if (!checked) autoReadInput.checked = false;
      speechStatus.textContent = "설정을 저장했어요.";
    },
    {
      disabled: !speechSupported,
      desc: "기기에 설치된 한국어 음성으로 질문을 읽어요. 서버 TTS가 아니며, 소리가 없어도 모든 기능이 똑같이 동작해요.",
      note: speechSupported ? undefined : "이 브라우저는 질문 읽어주기(TTS)를 지원하지 않아요.",
    },
  );
  const autoReadInput = h("input", {
    type: "checkbox",
    id: "set-tts-auto",
    checked: settings.ttsAutoRead && settings.ttsEnabled && speechSupported,
    disabled: !(settings.ttsEnabled && speechSupported),
  });
  autoReadInput.addEventListener("change", () => {
    updateSettings({ ttsAutoRead: autoReadInput.checked });
    speechStatus.textContent = "설정을 저장했어요.";
  });
  const chimeInput = h("input", { type: "checkbox", id: "set-chime", checked: settings.chimeEnabled });
  chimeInput.addEventListener("change", () => {
    updateSettings({ chimeEnabled: chimeInput.checked });
    speechStatus.textContent = "설정을 저장했어요.";
  });
  const speechStatus = h("p", { class: "hint", role: "status", "aria-live": "polite" });

  /* ---------- 화면 ---------- */
  const motionInput = h("input", { type: "checkbox", id: "set-reduced-motion", checked: settings.reducedMotion });
  motionInput.addEventListener("change", () => {
    updateSettings({ reducedMotion: motionInput.checked });
    showToast("모션 줄이기 설정을 저장했어요.");
  });

  /* ---------- 녹음 ---------- */
  const recordingsInfo = h("p", { class: "muted", role: "status", "aria-live": "polite" }, "임시 녹음 개수를 확인하고 있어요…");
  const deleteRecBtn = h(
    "button",
    { type: "button", class: "btn btn-secondary btn-small", disabled: true },
    icon("trash", 16),
    "임시 녹음 모두 삭제",
  );

  async function refreshCounts(): Promise<void> {
    try {
      const [recCount, sessCount] = await Promise.all([countRecordings(), countCompletedSessions()]);
      if (destroyed) return;
      recordingsInfo.textContent = `이 기기에 임시 보관 중인 녹음 ${recCount}개 (24시간이 지난 녹음은 앱을 열 때 자동 삭제돼요)`;
      deleteRecBtn.disabled = recCount === 0;
      sessionsInfo.textContent = `완료된 연습 기록 ${sessCount}개 (최대 20개 보관)`;
    } catch {
      if (destroyed) return;
      recordingsInfo.textContent = "녹음 보관 현황을 불러오지 못했어요.";
      sessionsInfo.textContent = "연습 기록 현황을 불러오지 못했어요.";
    }
  }

  deleteRecBtn.addEventListener("click", async () => {
    const ok = await openConfirm({
      title: "임시 녹음을 모두 삭제할까요?",
      message: "이 기기에 임시 보관 중인 답변 녹음을 모두 삭제해요. 되돌릴 수 없어요.",
      confirmLabel: "녹음 모두 삭제",
      cancelLabel: "취소",
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteAllRecordings();
    } catch {
      showToast("녹음을 삭제하지 못했어요.");
      return;
    }
    showToast("임시 녹음을 모두 삭제했어요.");
    void refreshCounts();
  });

  /* ---------- 데이터 ---------- */
  const sessionsInfo = h("p", { class: "muted", role: "status", "aria-live": "polite" }, "연습 기록 현황을 확인하고 있어요…");
  const deleteAllBtn = h(
    "button",
    { type: "button", class: "btn btn-danger" },
    icon("trash", 18),
    "전체 기록 삭제",
  );
  deleteAllBtn.addEventListener("click", async () => {
    const ok = await openConfirm({
      title: "이 기기의 모든 기록을 삭제할까요?",
      message:
        "연습 기록, 미완료 초안, 답변 녹음, 저장된 API 키, 설정을 이 기기에서 모두 삭제해요. 되돌릴 수 없어요.",
      confirmLabel: "모두 삭제",
      cancelLabel: "취소",
      danger: true,
    });
    if (!ok) return;
    try {
      await clearAllData();
    } catch {
      // 저장소를 못 써도 아래 초기화는 진행한다.
    }
    clearApiKey();
    clearLocalAppData();
    const fresh = { ...DEFAULT_SETTINGS };
    setState({
      settings: fresh,
      config: defaultConfig(),
      questionSet: null,
      questionSetConfig: null,
      activeSession: null,
      cardsInitialIds: null,
    });
    applySettingsToDocument(fresh);
    showToast("모든 기록을 삭제했어요.");
    navigate("/home");
  });

  refreshKeyState();
  void refreshCounts();

  const aiSection = h(
    "section",
    { class: "settings-section", "aria-labelledby": "set-ai-title" },
    h("h2", { id: "set-ai-title" }, "AI 코치 (선택)"),
    h(
      "p",
      { class: "hint" },
      "Google AI Studio에서 발급받은 Gemini API 키를 직접 넣어 쓰는 방식(BYOK)이에요. 키가 없거나 오프라인이어도 질문·타이머·STAR 점검·리포트는 모두 동작해요.",
    ),
    h("div", { class: "field" }, h("label", { class: "label", for: "settings-api-key" }, "Gemini API 키"), keyInput),
    h(
      "label",
      { class: "check-label", for: "settings-remember-key" },
      rememberKey,
      h("span", null, "이 기기에 키 저장 ", h("small", { class: "muted" }, "(체크 안 하면 이 탭을 닫을 때 삭제 · 공용 기기에서는 체크하지 마세요)")),
    ),
    keyError,
    keyStateInfo,
    h("div", { class: "settings-actions" }, saveKeyBtn, testKeyBtn, deleteKeyBtn),
    testResult,
    h("p", { class: "hint" }, "키는 요청 헤더로만 Google Gemini에 전해지고 주소·로그·리포트에 남지 않아요. AI에는 동의 후 현재 질문·직업·역량·답변 메모·STAR 체크만 전송하고 녹음·공고 원문은 보내지 않아요."),
    h(
      "details",
      { class: "advanced" },
      h("summary", null, "고급: Gemini 모델 ID"),
      h(
        "div",
        { class: "field" },
        h("label", { class: "label", for: "settings-model" }, "모델 ID"),
        modelInput,
        h("p", { class: "hint" }, `기본값은 ${DEFAULT_GEMINI_MODEL}이에요. 출시 시점에 유효한 Gemini Flash 계열 모델 ID를 입력할 수 있어요.`),
      ),
    ),
  );

  const speechSection = h(
    "section",
    { class: "settings-section", "aria-labelledby": "set-sound-title" },
    h("h2", { id: "set-sound-title" }, "읽기·소리"),
    ttsToggle,
    h(
      "div",
      { class: "toggle-field toggle-indent" },
      h("label", { class: "check-label", for: "set-tts-auto" }, autoReadInput, h("span", null, "질문 화면에 들어가면 자동으로 읽어주기")),
      h("p", { class: "hint" }, "차임은 답변 시간이 끝날 때 한 번 울려요. 조용한 교실에서는 둘 다 꺼도 화면 표시로 똑같이 알 수 있어요."),
    ),
    toggleRow("set-chime", "타이머 종료 차임 사용", settings.chimeEnabled && isChimeSupported(), (checked) => {
      updateSettings({ chimeEnabled: checked });
      speechStatus.textContent = "설정을 저장했어요.";
    }, { disabled: !isChimeSupported(), note: isChimeSupported() ? undefined : "이 브라우저는 차임(Web Audio)을 지원하지 않아요." }),
    speechStatus,
  );

  const screenSection = h(
    "section",
    { class: "settings-section", "aria-labelledby": "set-screen-title" },
    h("h2", { id: "set-screen-title" }, "화면"),
    h(
      "fieldset",
      { class: "fieldset-inline" },
      h("legend", null, "글자 크기"),
      h(
        "div",
        { class: "seg-tabs", role: "presentation" },
        ([["md", "기본"], ["lg", "크게"]] as const).map(([value, label]) => {
          const input = h("input", { type: "radio", name: "fontSize", id: `font-${value}`, value, checked: settings.fontSize === value });
          input.addEventListener("change", () => {
            if (input.checked) {
              updateSettings({ fontSize: value });
              showToast(value === "lg" ? "글자 크기를 크게 바꿨어요." : "글자 크기를 기본으로 바꿨어요.");
            }
          });
          return h("label", { class: "seg-btn seg-radio", for: `font-${value}` }, input, h("span", null, label));
        }),
      ),
    ),
    h(
      "fieldset",
      { class: "fieldset-inline" },
      h("legend", null, "테마"),
      h(
        "div",
        { class: "seg-tabs", role: "presentation" },
        ([["light", "밝게"], ["dark", "어둡게"]] as const).map(([value, label]) => {
          const input = h("input", { type: "radio", name: "theme", id: `theme-${value}`, value, checked: settings.theme === value });
          input.addEventListener("change", () => {
            if (input.checked) {
              updateSettings({ theme: value });
              showToast(value === "dark" ? "어두운 테마로 바꿨어요." : "밝은 테마로 바꿨어요.");
            }
          });
          return h("label", { class: "seg-btn seg-radio", for: `theme-${value}` }, input, h("span", null, label));
        }),
      ),
    ),
    h(
      "div",
      { class: "toggle-field" },
      h("label", { class: "check-label", for: "set-reduced-motion" }, motionInput, h("span", null, "모션 줄이기")),
      h("p", { class: "hint" }, "타이머 막대·카드 전환·펄스 효과를 최소화해요. 기기에서 '동작 줄이기'를 켠 경우에도 자동으로 적용돼요."),
    ),
  );

  const recordSection = h(
    "section",
    { class: "settings-section", "aria-labelledby": "set-record-title" },
    h("h2", { id: "set-record-title" }, "녹음 (기기 전용)"),
    toggleRow(
      "set-recording",
      "녹음 기능 사용",
      settings.recordingEnabled && recordingSupported,
      (checked) => {
        updateSettings({ recordingEnabled: checked });
        showToast(checked ? "녹음 기능을 켰어요." : "녹음 기능을 껐어요. 연습 화면에서 녹음 토글이 사라져요.");
      },
      {
        disabled: !recordingSupported,
        desc: "켜면 연습 화면에서 '녹음하며 연습'을 선택할 수 있어요. 교실 공용 기기에서는 꺼 두는 것을 권해요.",
        note: recordingSupported ? undefined : "이 브라우저는 녹음(MediaRecorder)을 지원하지 않아 녹음 기능을 숨겨요.",
      },
    ),
    toggleRow(
      "set-delete-on-save",
      "연습을 저장하면 녹음 즉시 삭제",
      settings.deleteRecordingOnSave,
      (checked) => {
        updateSettings({ deleteRecordingOnSave: checked });
        showToast(checked ? "연습을 저장하면 녹음을 바로 삭제해요." : "녹음을 최대 24시간까지 임시 보관해요.");
      },
      { desc: "기본값은 켜짐이에요. 꺼도 24시간이 지난 녹음은 앱을 열 때 자동으로 삭제돼요." },
    ),
    h(
      "div",
      { class: "settings-inline" },
      recordingsInfo,
      deleteRecBtn,
    ),
    h("p", { class: "hint" }, "녹음은 이 기기 안에서만 재생용으로 임시 저장되고 서버·AI·리포트·인쇄물·내보내기 어디에도 담기지 않아요. 브라우저 탭을 닫으면 녹음이 중지돼요."),
  );

  const dataSection = h(
    "section",
    { class: "settings-section", "aria-labelledby": "set-data-title" },
    h("h2", { id: "set-data-title" }, "데이터·기록"),
    h("div", { class: "settings-inline" }, sessionsInfo),
    h(
      "div",
      { class: "settings-actions" },
      deleteAllBtn,
    ),
    h("p", { class: "hint" }, "연습 기록·초안·녹음·API 키·설정을 이 기기에서 모두 지워요. 20개를 넘게 저장하려고 하면 가장 오래된 기록을 지울지 먼저 확인해요."),
  );

  const policySection = h(
    "section",
    { class: "settings-section policy", "aria-labelledby": "set-policy-title" },
    h("h2", { id: "set-policy-title" }, "면책·개인정보 안내"),
    h(
      "ul",
      { class: "policy-list" },
      h("li", null, h("strong", null, "연습이지 평가가 아니에요."), " 점수·등급·순위·합격 예측을 만들지 않으며, 화면의 '확인해 볼 점'과 AI 피드백은 참고용이에요."),
      h("li", null, h("strong", null, "이 기기에만 저장해요."), " 이름·학교·연락처·계정·카메라·위치를 받지 않고, 연습 기록은 서버로 보내지 않아요."),
      h("li", null, h("strong", null, "녹음은 기기 안에서만."), " 답변 녹음은 기기에 임시 저장되고 AI·리포트·인쇄물로 전송되지 않아요. 세션 저장 시 기본 삭제, 최대 24시간 뒤 자동 삭제돼요."),
      h("li", null, h("strong", null, "AI는 선택(BYOK)이며 동의 후에만."), " 현재 질문·직업·역량·답변 메모·STAR 체크만 Google Gemini로 전송해요. 공고 원문·녹음·다른 질문의 메모는 전송하지 않아요."),
      h("li", null, h("strong", null, "공개 정보만 입력해 주세요."), " 공개 공고·모집 요강만 붙여넣고 이름·연락처·비공개 면접 질문은 넣지 마세요. 이메일·전화번호가 감지되면 질문에 반영하지 않아요."),
      h("li", null, h("strong", null, "위기 상황 안내."), " 자해·폭력·학대·위기 이야기가 나오면 AI 피드백을 멈추고 가까운 어른·선생님과 이야기하도록 안내해요. 이 앱은 상담·치료를 대신하지 않아요."),
      h("li", null, h("strong", null, "교사는 학생 기록을 볼 수 없어요."), " 연습 기록과 녹음은 학생 기기에만 있으며, 교사가 원격에서 청취하거나 수집하지 않아요. 기록은 평가 자료가 아니에요."),
      h("li", null, h("strong", null, "질문은 연습용이에요."), " 질문 은행과 직무군 매칭은 일반적인 연습용이며 실제 면접 질문을 예측하지 않아요. 최신 모집 요강은 공식 자료를 확인하세요."),
    ),
  );

  const el = h(
    "div",
    { class: "settings-page" },
    h(
      "header",
      { class: "page-head" },
      h("a", { class: "back-link", href: "#/home" }, icon("arrow-left", 18), "홈"),
      h("h1", { class: "page-title", tabindex: "-1" }, "설정"),
      h("p", { class: "page-sub" }, "AI 키·읽기와 소리·화면·녹음·기록을 이 기기에서 관리해요. 변경 사항은 바로 저장돼요."),
    ),
    h(
      "div",
      { class: "settings-grid" },
      aiSection,
      speechSection,
      screenSection,
      recordSection,
      dataSection,
      policySection,
    ),
  );

  return {
    el,
    destroy: () => {
      destroyed = true;
    },
  };
}
