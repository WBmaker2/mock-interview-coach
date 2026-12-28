import { navigate } from "../app/router";
import { getState, setState } from "../app/store";
import { loadApiKey } from "../ai/api-key";
import {
  AI_ERROR_MESSAGES,
  AiError,
  requestQuestionSuggestions,
} from "../ai/gemini";
import {
  buildQuestionSuggestionPayload,
} from "../ai/prompt";
import { AiFeedbackValidationError } from "../domain/ai-feedback";
import {
  COMPETENCY_TAGS,
  INTERVIEW_TYPES,
  INTERVIEW_TYPE_HINTS,
  INTERVIEW_TYPE_LABELS,
  INTERVIEW_TYPE_SUGGESTED_COMPETENCIES,
  JOB_SUGGESTIONS,
} from "../data/keywords";
import { QUESTION_PACKS } from "../data/packs";
import { isForbiddenQuestion } from "../data/forbidden-questions";
import {
  createSessionQuestionFromBank,
  generateQuestionSet,
} from "../domain/generator";
import { QUESTION_BANK } from "../domain/questions";
import { normalizeInterviewConfig } from "../domain/migrations";
import {
  formatShortDate,
  hasContactInfo,
  normalizeForDedupe,
  sanitizeJob,
} from "../domain/text";
import type {
  AnswerSec,
  BankQuestion,
  CompetencyTag,
  InterviewConfig,
  InterviewType,
  NextGoal,
  PrepSec,
  QuestionCategory,
  QuestionCount,
  SessionQuestion,
} from "../domain/types";
import {
  listCompletedSessions,
} from "../storage/idb";
import { loadCustomPacks, saveLastConfig } from "../storage/local";
import { isSpeechSupported } from "../media/speech";
import { openApiKeyModal } from "./api-key-modal";
import { categoryBadge, icon } from "./common";
import { h, showToast } from "./dom";
import { openConfirm } from "./modal";
import type { ViewResult } from "./view-types";

const ANSWER_SEC_OPTIONS: AnswerSec[] = [30, 45, 60, 90, 120, 180];
const PREP_SEC_OPTIONS: PrepSec[] = [0, 15, 30];
const QUESTION_COUNT_OPTIONS: QuestionCount[] = [5, 8, 10];

function fieldError(id: string): HTMLElement {
  return h("p", { id, class: "field-error", role: "alert", hidden: true });
}

export function renderSetup(): ViewResult {
  const speechSupported = isSpeechSupported();
  // 저장된 최근 설정이 손상되었거나 이전 버전과 달라도 화면은 항상 기본값으로 열린다.
  const initial = normalizeInterviewConfig(getState().config);

  let interviewType: InterviewType = initial.interviewType;
  let job: string = initial.job;
  let competencies: CompetencyTag[] = COMPETENCY_TAGS.filter((t) =>
    initial.competencies.includes(t),
  ).slice(0, 3);
  let postingText = "";
  let postingConfirmed = false;
  let answerSec: AnswerSec = initial.answerSec;
  let prepSec: PrepSec = initial.prepSec;
  let questionCount: QuestionCount = initial.questionCount;
  let mockInterviewer = initial.mockInterviewer;
  let tts = initial.tts && speechSupported;
  let chime = initial.chime;
  let pairMode = initial.pairMode === true;

  // 지난 연습 목표 이어받기 (비동기 로드)
  let selectedFocusGoals: NextGoal[] = [];
  const focusGoalsSlot = h("div", { class: "focus-goals-slot" });

  // AI 맞춤 질문 제안 (선택)
  type EditableCandidate = {
    checked: boolean;
    text: string;
    intent: string;
    starHint: string;
    category: QuestionCategory;
  };
  let aiCandidates: EditableCandidate[] = [];
  let aiPendingQuestions: SessionQuestion[] = [];
  let aiPendingAddedMessage: string | null = null;
  let aiDroppedCount = 0;
  let aiLoading = false;
  let aiError: string | null = null;
  let aiCrisis = false;

  /* ---------- 면접 유형 ---------- */
  const typeRadios = new Map<InterviewType, HTMLInputElement>();
  const typeFieldset = h(
    "fieldset",
    { class: "fieldset" },
    h("legend", null, "면접 유형"),
    h(
      "div",
      { class: "choice-grid choice-grid-types" },
      INTERVIEW_TYPES.map((type) => {
        const input = h("input", {
          type: "radio",
          name: "interviewType",
          value: type,
          checked: type === interviewType,
        });
        typeRadios.set(type, input);
        input.addEventListener("change", () => {
          if (input.checked) {
            interviewType = type;
            renderSuggestion();
          }
        });
        return h(
          "label",
          { class: "choice-card" },
          input,
          h("span", { class: "choice-body" }, h("strong", null, INTERVIEW_TYPE_LABELS[type]), h("small", null, INTERVIEW_TYPE_HINTS[type])),
        );
      }),
    ),
  );

  /* ---------- 직업 ---------- */
  const jobInput = h("input", {
    id: "job-input",
    name: "job",
    type: "text",
    class: "input",
    maxlength: "30",
    autocomplete: "off",
    placeholder: "예: 간호사, 웹 개발자, 초등교사",
    value: job,
    "aria-describedby": "job-counter job-hint",
  });
  const jobCounter = h("span", { id: "job-counter", class: "counter" }, `${job.length}/30`);
  jobInput.addEventListener("input", () => {
    job = jobInput.value;
    jobCounter.textContent = `${job.length}/30`;
  });

  const jobChips = h(
    "div",
    { class: "chip-row", role: "group", "aria-label": "추천 직업" },
    JOB_SUGGESTIONS.map((suggestion) => {
      const btn = h("button", { type: "button", class: "chip chip-button" }, suggestion);
      btn.addEventListener("click", () => {
        job = suggestion;
        jobInput.value = suggestion;
        jobCounter.textContent = `${job.length}/30`;
        jobInput.focus();
      });
      return btn;
    }),
  );

  /* ---------- 역량 태그 ---------- */
  const compInputs = new Map<CompetencyTag, HTMLInputElement>();
  const compCounter = h("span", { class: "counter", "aria-live": "polite" });
  const suggestSlot = h("div", { class: "suggest-slot" });

  function syncCompetencies(): void {
    for (const tag of COMPETENCY_TAGS) {
      const input = compInputs.get(tag);
      if (!input) continue;
      const checked = competencies.includes(tag);
      input.checked = checked;
      input.disabled = !checked && competencies.length >= 3;
    }
    compCounter.textContent = `${competencies.length}/3 선택`;
    renderSuggestion();
  }

  function renderSuggestion(): void {
    const suggested = INTERVIEW_TYPE_SUGGESTED_COMPETENCIES[interviewType];
    const allSelected = suggested.every((c) => competencies.includes(c));
    const applyBtn = h(
      "button",
      {
        type: "button",
        class: "btn btn-small btn-ghost",
        disabled: allSelected,
        onclick: () => {
          competencies = COMPETENCY_TAGS.filter((t) => suggested.includes(t)).slice(0, 3);
          syncCompetencies();
        },
      },
      allSelected ? "제안 역량을 모두 골랐어요" : "제안 역량 넣기",
    );
    suggestSlot.replaceChildren(
      h(
        "p",
        { class: "suggest-line" },
        h("span", { class: "muted" }, `${INTERVIEW_TYPE_LABELS[interviewType]}에서 자주 쓰는 역량: `),
        h("strong", null, suggested.join(" · ")),
        " ",
        applyBtn,
      ),
    );
  }

  const compFieldset = h(
    "fieldset",
    { class: "fieldset" },
    h("legend", null, "역량 태그 ", h("span", { class: "legend-extra" }, "(최대 3개 · 선택 사항)")),
    h(
      "div",
      { class: "chip-row" },
      COMPETENCY_TAGS.map((tag) => {
        const input = h("input", { type: "checkbox", name: "competencies", value: tag });
        compInputs.set(tag, input);
        input.addEventListener("change", () => {
          if (input.checked) {
            if (competencies.length >= 3) {
              input.checked = false;
              return;
            }
            competencies = COMPETENCY_TAGS.filter(
              (t) => t === tag || competencies.includes(t),
            );
          } else {
            competencies = competencies.filter((t) => t !== tag);
          }
          syncCompetencies();
        });
        return h("label", { class: "chip chip-check" }, input, h("span", null, tag));
      }),
    ),
    h("div", { class: "field-foot" }, compCounter, suggestSlot),
  );

  /* ---------- 공개 공고 ---------- */
  const postingInput = h("textarea", {
    id: "posting-input",
    name: "postingText",
    class: "textarea",
    rows: "5",
    maxlength: "3000",
    placeholder: "공개 채용 공고·모집 요강의 요구 역량 부분을 붙여넣어 보세요. (선택)",
    "aria-describedby": "posting-counter posting-pii posting-hint",
  });
  const postingCounter = h("span", { id: "posting-counter", class: "counter" }, "0/3,000자");
  const postingPii = h("p", { id: "posting-pii", class: "field-error", role: "alert", hidden: true });
  const confirmInput = h("input", { type: "checkbox", id: "posting-confirm", name: "postingPublicConfirmed" });
  const confirmError = fieldError("posting-confirm-error");

  postingInput.addEventListener("input", () => {
    postingText = postingInput.value;
    postingCounter.textContent = `${postingText.length}/3,000자`;
    if (postingText.trim() && hasContactInfo(postingText)) {
      postingPii.hidden = false;
      postingPii.textContent =
        "공고에서 이름·연락처(이메일·전화번호)로 보이는 부분을 지워 주세요. 개인정보가 들어 있으면 질문에 반영하지 않아요.";
      postingInput.setAttribute("aria-invalid", "true");
    } else {
      postingPii.hidden = true;
      postingPii.textContent = "";
      postingInput.removeAttribute("aria-invalid");
    }
    if (postingText.trim() && postingConfirmed) confirmError.hidden = true;
    // 공고 내용이 바뀌면 이전 AI 후보·추가 선택은 버린다.
    aiCandidates = [];
    aiPendingQuestions = [];
    aiPendingAddedMessage = null;
    aiDroppedCount = 0;
    aiError = null;
    aiCrisis = false;
    renderAiSuggestSection();
  });
  confirmInput.addEventListener("change", () => {
    postingConfirmed = confirmInput.checked;
    if (postingConfirmed) confirmError.hidden = true;
    renderAiSuggestSection();
  });

  /* ---------- 지난 연습 목표 이어받기 ---------- */
  function renderFocusGoalsCard(goals: NextGoal[], createdAt: number): void {
    const boxes: { goal: NextGoal; input: HTMLInputElement }[] = [];
    const card = h(
      "section",
      { class: "form-section focus-goals-card", "aria-labelledby": "focus-goals-title" },
      h(
        "h2",
        { id: "focus-goals-title", class: "form-section-title" },
        "지난 연습 목표 이어받기 ",
        h("span", { class: "legend-extra" }, `(${formatShortDate(createdAt)} 연습에서)`),
      ),
      h(
        "p",
        { class: "hint" },
        "이번 연습에서 확인하고 싶은 목표를 골라 두면, 리포트에서 '했어요 / 더 연습할래요'로 스스로 점검할 수 있어요.",
      ),
      h(
        "div",
        { class: "chip-row focus-goal-options" },
        goals.map((goal, idx) => {
          const id = `focus-goal-${idx}`;
          const input = h("input", { type: "checkbox", id, checked: true });
          input.addEventListener("change", () => {
            selectedFocusGoals = boxes
              .filter((b) => b.input.checked)
              .map((b) => ({ text: b.goal.text, fromAi: b.goal.fromAi }));
          });
          boxes.push({ goal, input });
          return h(
            "label",
            { class: "chip chip-check focus-goal-chip", for: id },
            input,
            h(
              "span",
              null,
              goal.text,
              goal.fromAi ? [" ", h("span", { class: "badge badge-ai" }, "AI 제안")] : null,
            ),
          );
        }),
      ),
    );
    focusGoalsSlot.replaceChildren(card);
  }

  async function loadFocusGoals(): Promise<void> {
    let latest: { nextGoals: NextGoal[]; createdAt: number } | undefined;
    try {
      const done = await listCompletedSessions();
      const first = done[0];
      if (first) latest = { nextGoals: first.nextGoals ?? [], createdAt: first.createdAt };
    } catch {
      return;
    }
    if (!latest) return;
    const goals = latest.nextGoals.filter((g) => g.text).slice(0, 3);
    if (goals.length === 0) return;
    selectedFocusGoals = goals.map((g) => ({ text: g.text, fromAi: g.fromAi }));
    renderFocusGoalsCard(goals, latest.createdAt);
  }
  void loadFocusGoals();

  /* ---------- AI 맞춤 질문 제안 (선택) ---------- */
  const aiSuggestBtn = h(
    "button",
    { type: "button", class: "btn btn-secondary btn-small", id: "ai-suggest-btn" },
    "AI에게 맞춤 질문 후보 2개 제안받기 (선택)",
  );
  const aiSuggestReason = h("p", { class: "hint ai-suggest-reason", id: "ai-suggest-reason" });
  const aiSuggestStatus = h("div", {
    class: "ai-suggest-status",
    id: "ai-suggest-status",
    role: "status",
    "aria-live": "polite",
    hidden: true,
  });
  const aiSuggestError = h("p", {
    class: "field-error",
    id: "ai-suggest-error",
    role: "alert",
    hidden: true,
  });
  const aiCandidatesSlot = h("div", { class: "ai-candidates", id: "ai-candidates" });
  const aiSuggestSection = h(
    "div",
    { class: "ai-suggest-box" },
    h(
      "div",
      { class: "ai-suggest-head" },
      h(
        "div",
        null,
        h("strong", null, "AI 맞춤 질문 제안 ", h("span", { class: "badge badge-optional" }, "선택")),
        h(
          "p",
          { class: "hint" },
          "공개 공고의 요구 역량을 바탕으로 질문 후보를 2개까지 제안받아요. 제안은 참고용이며, 학생이 확인·편집해 고른 질문만 세트에 더해져요.",
        ),
      ),
      aiSuggestBtn,
    ),
    aiSuggestReason,
    aiSuggestStatus,
    aiSuggestError,
    aiCandidatesSlot,
  );

  function aiSuggestAvailability(): { enabled: boolean; reason: string | null } {
    if (!postingText.trim()) {
      return { enabled: false, reason: "공개 공고를 붙여넣고 확인에 체크하면 AI가 맞춤 질문 후보를 제안할 수 있어요." };
    }
    if (hasContactInfo(postingText)) {
      return { enabled: false, reason: "공고에서 이름·연락처를 지우면 사용할 수 있어요." };
    }
    if (!postingConfirmed) {
      return { enabled: false, reason: "'공개된 공고만 붙여넣었고 개인정보를 지웠어요'에 체크하면 사용할 수 있어요." };
    }
    if (!loadApiKey().key) {
      return { enabled: false, reason: "AI 키를 설정하면 사용할 수 있어요." };
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return { enabled: false, reason: "오프라인 상태예요. 연결되면 사용할 수 있어요." };
    }
    return { enabled: true, reason: null };
  }

  function updateAiAddButton(): void {
    const btn = aiCandidatesSlot.querySelector<HTMLButtonElement>("#ai-add-selected-btn");
    const note = aiCandidatesSlot.querySelector<HTMLElement>("#ai-candidates-note");
    const selectedCount = aiCandidates.filter((c) => c.checked).length;
    if (btn) btn.disabled = selectedCount === 0 || aiLoading;
    if (note) {
      note.textContent =
        aiPendingAddedMessage ??
        (selectedCount === 0
          ? "추가할 후보를 체크해 주세요."
          : `${selectedCount}개 후보를 세트에 더해요. 세트 미리보기에서 다시 편집할 수 있어요.`);
    }
  }

  function addSelectedAiCandidates(): void {
    const chosen = aiCandidates.filter((c) => c.checked);
    if (chosen.length === 0) return;
    const problems: string[] = [];
    for (const cand of chosen) {
      const text = cand.text.trim();
      if (text.length < 12 || text.length > 120) problems.push("질문은 12~120자로 적어 주세요.");
      else if (/[{}]/.test(text)) problems.push("질문에 중괄호는 쓸 수 없어요.");
      else if (isForbiddenQuestion(text)) {
        problems.push("지원자 개인 정보나 차별 소지가 있는 표현이 있어 추가할 수 없어요. 질문을 고쳐 주세요.");
      }
    }
    if (problems.length > 0) {
      aiError = problems[0];
      aiSuggestError.hidden = false;
      aiSuggestError.textContent = aiError;
      return;
    }
    aiError = null;
    aiSuggestError.hidden = true;
    const now = Date.now();
    const snapshotJob = sanitizeJob(job);
    const snapshotType = interviewType;
    const snapshotConfig: InterviewConfig = {
      interviewType: snapshotType,
      job: snapshotJob,
      postingText: "",
      postingPublicConfirmed: false,
      competencies: [],
      answerSec,
      prepSec,
      questionCount,
      mockInterviewer,
      tts: tts && speechSupported,
      chime,
      variant: 0,
      pairMode,
    };
    aiPendingQuestions = chosen.map((cand, i) => {
      const proto: BankQuestion = {
        id: `ai-${now}-${i}`,
        scope: "common",
        category: cand.category,
        template: cand.text.trim(),
        intent: cand.intent,
        starHint: cand.starHint,
        competencies: [],
        fitTypes: [snapshotType],
      };
      return createSessionQuestionFromBank(proto, snapshotConfig, {
        source: "custom",
        suffix: `${now.toString(36)}${i}`,
        aiSuggested: true,
      });
    });
    aiPendingAddedMessage = `세트에 ${aiPendingQuestions.length}개를 더했어요. '질문 세트 만들기'를 누르면 미리보기에서 확인할 수 있어요.`;
    renderAiSuggestSection();
    showToast(`AI 질문 후보 ${aiPendingQuestions.length}개를 세트에 더했어요.`);
  }

  function renderAiCandidates(): void {
    aiCandidatesSlot.replaceChildren();
    if (aiCandidates.length === 0) return;
    const list = h("div", { class: "ai-candidate-list" });
    aiCandidates.forEach((cand, idx) => {
      const checkId = `ai-cand-check-${idx}`;
      const inputId = `ai-cand-text-${idx}`;
      const checkbox = h("input", { type: "checkbox", id: checkId, checked: cand.checked });
      checkbox.addEventListener("change", () => {
        cand.checked = checkbox.checked;
        aiPendingQuestions = [];
        aiPendingAddedMessage = null;
        updateAiAddButton();
      });
      const textInput = h("input", {
        id: inputId,
        type: "text",
        class: "input",
        maxlength: "120",
        value: cand.text,
        "aria-label": `AI 질문 후보 ${idx + 1} 수정`,
      });
      textInput.addEventListener("input", () => {
        cand.text = textInput.value;
        aiPendingQuestions = [];
        aiPendingAddedMessage = null;
        updateAiAddButton();
      });
      list.append(
        h(
          "div",
          { class: "ai-candidate" },
          h(
            "div",
            { class: "ai-candidate-head" },
            checkbox,
            h("label", { for: checkId, class: "ai-candidate-check" }, `후보 ${idx + 1} 세트에 추가`),
            categoryBadge(cand.category),
          ),
          h("label", { class: "label", for: inputId }, "질문 (직접 고칠 수 있어요)"),
          textInput,
          h(
            "p",
            { class: "ai-candidate-meta" },
            h("span", { class: "meta-label" }, "의도"),
            cand.intent,
            " · ",
            h("span", { class: "meta-label" }, "STAR 힌트"),
            cand.starHint,
          ),
        ),
      );
    });
    const addBtn = h(
      "button",
      { type: "button", class: "btn btn-primary btn-small", id: "ai-add-selected-btn" },
      "선택한 질문 세트에 더하기",
    );
    addBtn.addEventListener("click", () => addSelectedAiCandidates());
    const note = h("p", { class: "hint", id: "ai-candidates-note" });
    aiCandidatesSlot.append(
      h(
        "div",
        { class: "ai-candidates-head" },
        h("strong", null, "AI가 제안한 질문 후보"),
        aiDroppedCount > 0
          ? h("span", { class: "badge badge-optional" }, `부적절한 표현이 있어 ${aiDroppedCount}개 제외`)
          : null,
      ),
      list,
      h("div", { class: "ai-candidates-actions" }, addBtn, note),
    );
    updateAiAddButton();
  }

  function renderAiSuggestSection(): void {
    const avail = aiSuggestAvailability();
    aiSuggestBtn.disabled = !avail.enabled || aiLoading;
    aiSuggestBtn.replaceChildren(
      icon("sparkle", 16),
      aiLoading ? "AI가 질문 후보를 만들고 있어요…" : "AI에게 맞춤 질문 후보 2개 제안받기 (선택)",
    );
    aiSuggestReason.replaceChildren();
    if (!avail.enabled && avail.reason) {
      aiSuggestReason.append(avail.reason + " ");
      if (avail.reason.includes("AI 키")) {
        const keyBtn = h(
          "button",
          { type: "button", class: "link-btn inline-link-btn", id: "ai-suggest-open-key" },
          "AI 키 설정",
        );
        keyBtn.addEventListener("click", () => openApiKeyModal({ onClose: () => renderAiSuggestSection() }));
        aiSuggestReason.append(keyBtn);
      }
    }
    aiSuggestStatus.hidden = !(aiLoading || aiCrisis);
    if (aiLoading) {
      aiSuggestStatus.textContent = "AI가 공개 공고를 바탕으로 질문 후보를 만들고 있어요… (최대 20초)";
    } else if (aiCrisis) {
      aiSuggestStatus.textContent =
        "힘든 이야기가 나와서 질문 제안을 멈췄어요. 가까운 어른·선생님과 이야기해 주세요.";
    }
    aiSuggestError.hidden = !aiError;
    aiSuggestError.textContent = aiError ?? "";
    renderAiCandidates();
  }

  async function requestAiSuggestions(): Promise<void> {
    if (aiLoading) return;
    const avail = aiSuggestAvailability();
    if (!avail.enabled) {
      showToast(avail.reason ?? "지금은 AI 질문 제안을 사용할 수 없어요.");
      return;
    }
    const ok = await openConfirm({
      title: "AI 맞춤 질문을 제안받을까요?",
      message:
        "붙여넣은 공개 공고 내용과 직업·면접 유형이 Google Gemini로 전송돼요. 이름·연락처 등 개인정보가 없는지 확인해 주세요. AI가 제안한 질문은 학생이 확인·편집해 선택한 것만 세트에 들어가요.",
      confirmLabel: "동의하고 제안받기",
      cancelLabel: "취소",
    });
    if (!ok) return;
    const apiKey = loadApiKey().key;
    if (!apiKey) {
      renderAiSuggestSection();
      return;
    }
    aiLoading = true;
    aiError = null;
    aiCrisis = false;
    aiCandidates = [];
    aiPendingQuestions = [];
    aiPendingAddedMessage = null;
    aiDroppedCount = 0;
    renderAiSuggestSection();
    try {
      const result = await requestQuestionSuggestions({
        apiKey,
        model: getState().settings.geminiModel,
        payload: buildQuestionSuggestionPayload({
          interviewType,
          job: sanitizeJob(job),
          postingText: postingText.trim(),
        }),
      });
      aiLoading = false;
      if (result.safety === "concern") {
        aiCrisis = true;
        renderAiSuggestSection();
        return;
      }
      aiDroppedCount = result.dropped;
      aiCandidates = result.questions.map((q) => ({
        checked: false,
        text: q.text,
        intent: q.intent,
        starHint: q.starHint,
        category: q.category,
      }));
      if (aiCandidates.length === 0) {
        aiError = "쓸 수 있는 질문 후보가 없어요. 공고 내용을 조금 더 구체적으로 붙여넣고 다시 시도해 보세요.";
      }
      renderAiSuggestSection();
    } catch (err) {
      aiLoading = false;
      aiError =
        err instanceof AiError
          ? err.message
          : err instanceof AiFeedbackValidationError
            ? "AI 질문 제안을 정리하지 못했어요. 잠시 후 다시 시도해 주세요."
            : AI_ERROR_MESSAGES.unavailable;
      renderAiSuggestSection();
    }
  }
  aiSuggestBtn.addEventListener("click", () => void requestAiSuggestions());
  renderAiSuggestSection();

  /* ---------- 진행 설정 ---------- */
  function makeSelect<T extends number>(
    id: string,
    label: string,
    options: { value: T; label: string }[],
    current: T,
    onChange: (v: T) => void,
  ): HTMLElement {
    const select = h(
      "select",
      { id, name: id, class: "select" },
      options.map((o) => h("option", { value: String(o.value), selected: o.value === current }, o.label)),
    );
    select.addEventListener("change", () => onChange(Number(select.value) as T));
    return h("div", { class: "field" }, h("label", { for: id, class: "label" }, label), select);
  }

  const answerSelect = makeSelect(
    "answer-sec",
    "답변 시간",
    ANSWER_SEC_OPTIONS.map((v) => ({ value: v, label: `${v}초${v === 60 ? " (기본)" : ""}` })),
    answerSec,
    (v) => {
      answerSec = v as AnswerSec;
    },
  );
  const prepSelect = makeSelect(
    "prep-sec",
    "준비 시간",
    PREP_SEC_OPTIONS.map((v) => ({ value: v, label: v === 0 ? "0초 (바로 시작)" : `${v}초` })),
    prepSec,
    (v) => {
      prepSec = v as PrepSec;
    },
  );
  const countSelect = makeSelect(
    "question-count",
    "질문 수",
    QUESTION_COUNT_OPTIONS.map((v) => ({ value: v, label: `${v}개${v === 8 ? " (기본)" : ""}` })),
    questionCount,
    (v) => {
      questionCount = v as QuestionCount;
    },
  );

  function makeToggle(
    id: string,
    checked: boolean,
    label: string,
    onChange: (v: boolean) => void,
    options: { disabled?: boolean; note?: string } = {},
  ): HTMLElement {
    const input = h("input", { type: "checkbox", id, name: id, checked, disabled: options.disabled });
    input.addEventListener("change", () => onChange(input.checked));
    return h(
      "div",
      { class: "toggle-field" },
      h("label", { class: "check-label", for: id }, input, h("span", null, label)),
      options.note ? h("p", { class: "hint" }, options.note) : null,
    );
  }

  const toggleGrid = h(
    "div",
    { class: "toggle-grid" },
    makeToggle("mock-interviewer", mockInterviewer, "모의 면접관 모드 (질문을 크게 표시)", (v) => {
      mockInterviewer = v;
    }),
    makeToggle(
      "tts-enabled",
      tts,
      "질문 읽어주기 (TTS)",
      (v) => {
        tts = v;
      },
      {
        disabled: !speechSupported,
        note: speechSupported
          ? "기기에 설치된 한국어 음성으로 질문을 읽어요. 소리가 없어도 모든 기능이 동작해요."
          : "이 브라우저는 질문 읽어주기(TTS)를 지원하지 않아요.",
      },
    ),
    makeToggle("chime-enabled", chime, "타이머 종료 차임", (v) => {
      chime = v;
    }),
    makeToggle(
      "pair-mode",
      pairMode,
      "짝 면접관 모드 (면접관·지원자 화면을 번갈아 사용)",
      (v) => {
        pairMode = v;
      },
      {
        note: "면접관 화면은 질문·타이머만 보여 주고 녹음·메모·평가표는 없어요. 답변 정리는 지원자에게 기기를 건넨 뒤 진행해요.",
      },
    ),
  );

  /* ---------- 오류·제출 ---------- */
  const formError = h("div", { class: "form-error", role: "alert", hidden: true });

  const submitBtn = h(
    "button",
    { type: "submit", class: "btn btn-primary btn-large btn-pulse" },
    "질문 세트 만들기",
    icon("arrow-right", 18),
  );

  const form = h(
    "form",
    { class: "setup-form", novalidate: true },
    focusGoalsSlot,
    h(
      "section",
      { class: "form-section" },
      typeFieldset,
    ),
    h(
      "section",
      { class: "form-section" },
      h(
        "div",
        { class: "field" },
        h(
          "div",
          { class: "label-row" },
          h("label", { class: "label", for: "job-input" }, "관심 직업·분야 ", h("span", { class: "legend-extra" }, "(선택)")),
          jobCounter,
        ),
        jobInput,
        h("p", { id: "job-hint", class: "hint" }, "비워 두면 '지원 분야'로 질문을 만들어요. 직업에 맞는 직무군 질문이 자동으로 더해져요."),
        jobChips,
      ),
      compFieldset,
    ),
    h(
      "section",
      { class: "form-section" },
      h(
        "div",
        { class: "field" },
        h(
          "div",
          { class: "label-row" },
          h("label", { class: "label", for: "posting-input" }, "공개 공고 붙여넣기 ", h("span", { class: "legend-extra" }, "(선택)")),
          postingCounter,
        ),
        h(
          "p",
          { id: "posting-hint", class: "hint" },
          "공개된 채용 공고·모집 요강의 요구 역량 부분만 붙여넣어 주세요. 이름·연락처·비공개 면접 질문은 넣지 마세요. 붙여넣은 원문은 이 기기 밖으로 보내지 않아요.",
        ),
        postingInput,
        postingPii,
        h(
          "label",
          { class: "check-label", for: "posting-confirm" },
          confirmInput,
          h("span", null, "공개된 공고만 붙여넣었고 개인정보를 지웠어요"),
        ),
        confirmError,
        aiSuggestSection,
      ),
    ),
    h(
      "section",
      { class: "form-section" },
      h("h2", { class: "form-section-title" }, "진행 설정"),
      h("div", { class: "select-grid" }, answerSelect, prepSelect, countSelect),
      toggleGrid,
    ),
    formError,
    h("div", { class: "form-submit" }, submitBtn),
  );

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const problems: string[] = [];
    let focusTarget: HTMLElement | null = null;

    if (postingText.trim()) {
      if (hasContactInfo(postingText)) {
        problems.push("공고에서 이름·연락처(이메일·전화번호)를 지워 주세요. 개인정보가 들어 있으면 질문에 반영할 수 없어요.");
        focusTarget = postingInput;
      } else if (!postingConfirmed) {
        confirmError.hidden = false;
        confirmError.textContent = "공고를 질문에 반영하려면 공개 정보 확인에 체크해 주세요. 반영하지 않으려면 붙여넣은 내용을 지워 주세요.";
        problems.push(confirmError.textContent);
        focusTarget = focusTarget ?? confirmInput;
      }
    }

    if (problems.length > 0) {
      formError.hidden = false;
      formError.textContent = problems.join(" ");
      focusTarget?.focus();
      return;
    }
    formError.hidden = true;
    formError.textContent = "";

    const usePosting = Boolean(postingText.trim()) && postingConfirmed && !hasContactInfo(postingText);
    const config: InterviewConfig = {
      interviewType,
      job: sanitizeJob(job),
      postingText: usePosting ? postingText.trim().slice(0, 3000) : "",
      postingPublicConfirmed: usePosting,
      competencies: COMPETENCY_TAGS.filter((t) => competencies.includes(t)).slice(0, 3),
      answerSec,
      prepSec,
      questionCount,
      mockInterviewer,
      tts: tts && speechSupported,
      chime,
      variant: 0,
      pairMode,
    };
    // 교사가 가져온 사용자 질문 팩도 같은 규칙으로 후보에 포함한다.
    const packs = [...QUESTION_PACKS, ...loadCustomPacks()];
    const baseSet = generateQuestionSet(config, QUESTION_BANK, 0, packs);
    // AI 맞춤 질문 제안은 학생이 확인·선택한 문항만 세트 끝에 더한다 (중복 문장 제외).
    const usedTexts = new Set(baseSet.map((q) => normalizeForDedupe(q.text)));
    const extraQuestions: SessionQuestion[] = [];
    for (const q of aiPendingQuestions) {
      const norm = normalizeForDedupe(q.text);
      if (usedTexts.has(norm)) continue;
      usedTexts.add(norm);
      extraQuestions.push(q);
    }
    const set = [...baseSet, ...extraQuestions];
    saveLastConfig(config);
    setState({
      config: { ...config, postingText: "", postingPublicConfirmed: false },
      questionSet: set,
      questionSetConfig: config,
      pendingFocusGoals: selectedFocusGoals.slice(0, 3),
      pendingAiQuestions: extraQuestions.length > 0 ? extraQuestions : null,
    });
    if (usePosting) showToast("공개 공고의 키워드를 질문에 반영했어요.");
    if (extraQuestions.length > 0) {
      showToast(`AI 질문 후보 ${extraQuestions.length}개를 세트에 더했어요. 미리보기에서 확인해 주세요.`);
    }
    navigate("/questions");
  });

  syncCompetencies();

  const el = h(
    "div",
    { class: "setup-page" },
    h(
      "header",
      { class: "page-head" },
      h("a", { class: "back-link", href: "#/home" }, icon("arrow-left", 18), "홈"),
      h("h1", { class: "page-title", tabindex: "-1" }, "새 면접 연습"),
      h("p", { class: "page-sub" }, "면접 유형과 관심 직업을 고르면 규칙 기반으로 예상 질문 세트를 만들어요. AI나 인터넷 연결이 없어도 돼요."),
    ),
    h(
      "div",
      { class: "notice notice-info setup-note" },
      icon("shield", 18),
      h(
        "p",
        { class: "notice-body" },
        "이름·학교·연락처는 묻지 않아요. 입력한 내용은 이 기기에만 저장되고, 공고 원문은 저장하지 않아요.",
      ),
    ),
    form,
  );

  return { el };
}
