import { navigate } from "../app/router";
import { getState, setState } from "../app/store";
import {
  COMPETENCY_TAGS,
  INTERVIEW_TYPES,
  INTERVIEW_TYPE_HINTS,
  INTERVIEW_TYPE_LABELS,
  INTERVIEW_TYPE_SUGGESTED_COMPETENCIES,
  JOB_SUGGESTIONS,
} from "../data/keywords";
import { generateQuestionSet } from "../domain/generator";
import { QUESTION_BANK } from "../domain/questions";
import {
  hasContactInfo,
  sanitizeJob,
} from "../domain/text";
import type {
  AnswerSec,
  CompetencyTag,
  InterviewConfig,
  InterviewType,
  PrepSec,
  QuestionCount,
} from "../domain/types";
import { saveLastConfig } from "../storage/local";
import { isSpeechSupported } from "../media/speech";
import { h, showToast } from "./dom";
import { icon } from "./icon";
import type { ViewResult } from "./view-types";

const ANSWER_SEC_OPTIONS: AnswerSec[] = [30, 45, 60, 90, 120, 180];
const PREP_SEC_OPTIONS: PrepSec[] = [0, 15, 30];
const QUESTION_COUNT_OPTIONS: QuestionCount[] = [5, 8, 10];

function fieldError(id: string): HTMLElement {
  return h("p", { id, class: "field-error", role: "alert", hidden: true });
}

export function renderSetup(): ViewResult {
  const speechSupported = isSpeechSupported();
  const initial = getState().config;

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
  });
  confirmInput.addEventListener("change", () => {
    postingConfirmed = confirmInput.checked;
    if (postingConfirmed) confirmError.hidden = true;
  });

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
    };
    const set = generateQuestionSet(config, QUESTION_BANK, 0);
    saveLastConfig(config);
    setState({
      config: { ...config, postingText: "", postingPublicConfirmed: false },
      questionSet: set,
      questionSetConfig: config,
    });
    if (usePosting) showToast("공개 공고의 키워드를 질문에 반영했어요.");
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
