import { navigate } from "../app/router";
import { setState } from "../app/store";
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  FAMILY_LABELS,
  INTERVIEW_TYPE_LABELS,
  INTERVIEW_TYPES,
  JOB_FAMILIES,
} from "../data/keywords";
import { questionTextForBank } from "../domain/generator";
import {
  QUESTION_BANK,
  isJobFamily,
  isQuestionCategory,
} from "../domain/questions";
import type {
  BankQuestion,
  InterviewConfig,
  JobFamily,
  QuestionCategory,
} from "../domain/types";
import { categoryBadge, icon, tagChips } from "./common";
import { h } from "./dom";
import { icon as svgIcon } from "./icon";
import type { ViewResult } from "./view-types";

const NEUTRAL_CONFIG: Pick<InterviewConfig, "job" | "competencies"> = {
  job: "",
  competencies: [],
};

export function bankQuestionText(q: BankQuestion): string {
  return questionTextForBank(q, NEUTRAL_CONFIG);
}

export function renderQuestionBank(): ViewResult {
  let search = "";
  let category: QuestionCategory | "all" = "all";
  let family: JobFamily | "all" | "common" = "all";

  const countEl = h("p", { class: "bank-count", role: "status", "aria-live": "polite" });
  const listEl = h("ul", { class: "bank-list" });

  const searchInput = h("input", {
    id: "bank-search",
    type: "search",
    class: "input",
    placeholder: "질문·의도 검색 (예: 갈등, 지원 동기, 안전)",
    "aria-label": "질문 검색",
  });
  const categorySelect = h(
    "select",
    { id: "bank-category", class: "select" },
    h("option", { value: "all" }, "분류 전체"),
    CATEGORY_ORDER.map((c) => h("option", { value: c }, CATEGORY_LABELS[c])),
  );
  const familySelect = h(
    "select",
    { id: "bank-family", class: "select" },
    h("option", { value: "all" }, "직무군 전체"),
    h("option", { value: "common" }, "공통 문항"),
    JOB_FAMILIES.map((f) => h("option", { value: f }, FAMILY_LABELS[f])),
  );

  function filtered(): BankQuestion[] {
    const term = search.trim().toLowerCase();
    return QUESTION_BANK.filter((q) => {
      if (category !== "all" && q.category !== category) return false;
      if (family === "common" && q.scope !== "common") return false;
      if (family !== "all" && family !== "common" && q.scope !== family) return false;
      if (!term) return true;
      return (
        bankQuestionText(q).toLowerCase().includes(term) ||
        q.intent.toLowerCase().includes(term) ||
        q.competencies.some((c) => c.toLowerCase().includes(term))
      );
    });
  }

  function render(): void {
    const items = filtered();
    countEl.textContent = `140문항 중 ${items.length}문항`;
    listEl.replaceChildren();
    if (items.length === 0) {
      listEl.append(
        h("li", { class: "empty-note" }, "조건에 맞는 질문이 없어요. 검색어나 필터를 바꿔 보세요."),
      );
      return;
    }
    for (const q of items) {
      const fitLabels = INTERVIEW_TYPES.filter((t) => q.fitTypes.includes(t)).map(
        (t) => INTERVIEW_TYPE_LABELS[t],
      );
      listEl.append(
        h(
          "li",
          { class: "bank-card", "data-qid": q.id },
          h(
            "div",
            { class: "bank-card-head" },
            categoryBadge(q.category),
            q.scope === "common"
              ? h("span", { class: "badge badge-family" }, "공통")
              : h("span", { class: "badge badge-family" }, FAMILY_LABELS[q.scope]),
            q.conditionCheck ? h("span", { class: "badge badge-optional" }, "업무 조건 확인") : null,
            h("span", { class: "bank-id muted small" }, q.id),
          ),
          h("h3", { class: "bank-card-text" }, bankQuestionText(q)),
          h("p", { class: "bank-card-meta" }, h("span", { class: "meta-label" }, "의도"), q.intent),
          h("p", { class: "bank-card-meta" }, h("span", { class: "meta-label" }, "STAR 힌트"), q.starHint),
          h(
            "div",
            { class: "bank-card-foot" },
            tagChips(q.competencies),
            h("span", { class: "bank-fit muted small" }, `어울리는 유형: ${fitLabels.join(", ")}`),
          ),
        ),
      );
    }
  }

  searchInput.addEventListener("input", () => {
    search = searchInput.value;
    render();
  });
  categorySelect.addEventListener("change", () => {
    const value = categorySelect.value;
    category = isQuestionCategory(value) ? value : "all";
    render();
  });
  familySelect.addEventListener("change", () => {
    const value = familySelect.value;
    if (value === "all" || value === "common") family = value;
    else if (isJobFamily(value)) family = value;
    render();
  });

  const toCardsBtn = h(
    "button",
    { type: "button", class: "btn btn-secondary", onclick: () => {
      const currentFiltered = filtered();
      if (currentFiltered.length === 0) {
        setState({ cardsInitialIds: [] });
      } else {
        setState({ cardsInitialIds: currentFiltered.map((q) => q.id) });
      }
      navigate("/cards");
    } },
    svgIcon("print", 18),
    "이 목록으로 질문 카드 인쇄",
  );

  render();

  const el = h(
    "div",
    { class: "bank-page" },
    h(
      "header",
      { class: "page-head" },
      h("a", { class: "back-link", href: "#/home" }, svgIcon("arrow-left", 18), "홈"),
      h(
        "div",
        { class: "page-head-row" },
        h(
          "div",
          null,
          h("h1", { class: "page-title", tabindex: "-1" }, "질문 은행"),
          h(
            "p",
            { class: "page-sub" },
            "공통 80문항 + 직무군 60문항, 모두 140문항이에요. 일반적인 연습용 질문이며 실제 면접 질문을 예측하지 않아요.",
          ),
        ),
        h("div", { class: "page-head-actions" }, toCardsBtn),
      ),
    ),
    h(
      "section",
      { class: "bank-filters card", "aria-label": "질문 검색과 필터" },
      h(
        "div",
        { class: "filter-grid" },
        h("div", { class: "field field-grow" }, h("label", { class: "label", for: "bank-search" }, "검색"), searchInput),
        h("div", { class: "field" }, h("label", { class: "label", for: "bank-category" }, "분류"), categorySelect),
        h("div", { class: "field" }, h("label", { class: "label", for: "bank-family" }, "직무군"), familySelect),
      ),
      countEl,
    ),
    listEl,
    h(
      "p",
      { class: "hint bank-note" },
      icon("shield", 16),
      " 나이·성별·결혼·종교·가족·출신지·외모·장애·병력처럼 지원자 개인을 평가하는 질문은 넣지 않았어요. 업무 조건 확인 2문항은 정해진 정형 문구만 사용해요.",
    ),
  );

  return { el };
}
