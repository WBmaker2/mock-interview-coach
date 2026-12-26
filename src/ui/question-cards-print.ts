import { getState, setState } from "../app/store";
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  FAMILY_LABELS,
  JOB_FAMILIES,
} from "../data/keywords";
import { QUESTION_PACKS, packQuestionsAsBank } from "../data/packs";
import { questionTextForBank } from "../domain/generator";
import {
  QUESTION_BANK,
  isJobFamily,
  isQuestionCategory,
} from "../domain/questions";
import { formatShortDate } from "../domain/text";
import type {
  BankQuestion,
  CompetencyTag,
  JobFamily,
  QuestionCategory,
  SessionQuestion,
} from "../domain/types";
import { listCompletedSessions } from "../storage/idb";
import { loadCustomPacks } from "../storage/local";
import { categoryBadge, icon } from "./common";
import { h, showToast } from "./dom";
import type { ViewResult } from "./view-types";

type CardSize = "a5" | "a4" | "box";

type CardItem = {
  key: string;
  text: string;
  intent: string;
  starHint: string;
  category: QuestionCategory;
  tags: CompetencyTag[];
  scope: BankQuestion["scope"];
  packId: string | null;
  packLabel: string | null;
};

function neutralText(q: BankQuestion): string {
  return questionTextForBank(q, { job: "", competencies: [] });
}

function buildBankItems(): CardItem[] {
  const packs = [...QUESTION_PACKS, ...loadCustomPacks()];
  const all: BankQuestion[] = [...QUESTION_BANK, ...packQuestionsAsBank(packs)];
  return all.map((q) => ({
    key: q.id,
    text: neutralText(q),
    intent: q.intent,
    starHint: q.starHint,
    category: q.category,
    tags: q.competencies,
    scope: q.scope,
    packId: q.packId ?? null,
    packLabel: q.packLabel ?? null,
  }));
}

export function renderQuestionCardsPrint(): ViewResult {
  const initial = getState();
  const initialIds = initial.cardsInitialIds;
  const autoLoadSet = initial.cardsAutoLoadSet;
  if (initialIds !== null || autoLoadSet) {
    setState({ cardsInitialIds: null, cardsAutoLoadSet: false });
  }

  const bankItems = buildBankItems();
  const bankById = new Map(bankItems.map((item) => [item.key, item]));

  let mode: "bank" | "set" = "bank";
  const selected = new Set<string>((initialIds ?? []).filter((id) => bankById.has(id)));
  let setItems: CardItem[] | null = null;
  let setLabel = "";

  let category: QuestionCategory | "all" = "all";
  let family: JobFamily | "all" | "common" | "packs" = "all";
  let search = "";
  let size: CardSize = "a5";
  let includeMemo = false;

  const previewWrap = h("div", { class: "cards-preview print-area" });
  const previewTitle = h("h2", { class: "preview-title no-print" });
  const pickCount = h("p", { class: "pick-count", role: "status", "aria-live": "polite" });
  const pickList = h("div", { class: "pick-list", role: "group", "aria-label": "질문 카드로 인쇄할 질문 선택" });
  const setInfo = h("p", { class: "muted set-info" });
  const liveMsg = h("p", { class: "sr-only", role: "status", "aria-live": "polite" });

  const searchInput = h("input", {
    id: "card-search",
    type: "search",
    class: "input",
    placeholder: "질문 검색",
    "aria-label": "질문 검색",
  });
  const categorySelect = h(
    "select",
    { id: "card-category", class: "select", "aria-label": "분류 필터" },
    h("option", { value: "all" }, "분류 전체"),
    CATEGORY_ORDER.map((c) => h("option", { value: c }, CATEGORY_LABELS[c])),
  );
  const familySelect = h(
    "select",
    { id: "card-family", class: "select", "aria-label": "직무군 필터" },
    h("option", { value: "all" }, "직무군 전체"),
    h("option", { value: "common" }, "공통 문항"),
    JOB_FAMILIES.map((f) => h("option", { value: f }, FAMILY_LABELS[f])),
    h("option", { value: "packs" }, "질문 팩 (특성화고·대입·사용자)"),
  );
  const sizeSelect = h(
    "select",
    { id: "card-size", class: "select" },
    h("option", { value: "a5" }, "A5 카드 · A4에 2장"),
    h("option", { value: "a4" }, "A4 카드 · A4에 1장"),
    h("option", { value: "box" }, "질문 뽑기 카드 상자 · A4에 8장"),
  );
  const memoCheckbox = h("input", { type: "checkbox", id: "card-memo" });

  const printBtn = h(
    "button",
    { type: "button", class: "btn btn-primary", onclick: () => window.print() },
    icon("print", 18),
    "인쇄",
  );
  const printBtnBottom = h(
    "button",
    { type: "button", class: "btn btn-primary btn-large", onclick: () => window.print() },
    icon("print", 18),
    "인쇄하기",
  );

  const bankPanel = h("div", { class: "bank-panel" });
  const setPanel = h("div", { class: "set-panel", hidden: true });
  const tabBank = h("button", { type: "button", class: "seg-btn" }, "질문 은행에서 고르기");
  const tabSet = h("button", { type: "button", class: "seg-btn" }, "질문 세트 불러오기");

  function announce(message: string): void {
    liveMsg.textContent = "";
    window.setTimeout(() => {
      liveMsg.textContent = message;
    }, 30);
  }

  function filteredBank(): CardItem[] {
    const term = search.trim().toLowerCase();
    return bankItems.filter((item) => {
      if (category !== "all" && item.category !== category) return false;
      if (family === "common" && (item.scope !== "common" || item.packId)) return false;
      if (family === "packs" && !item.packId) return false;
      if (family !== "all" && family !== "common" && family !== "packs" && item.scope !== family) return false;
      if (!term) return true;
      return item.text.toLowerCase().includes(term) || item.intent.toLowerCase().includes(term);
    });
  }

  function selectedItems(): CardItem[] {
    if (mode === "set") return setItems ?? [];
    return bankItems.filter((item) => selected.has(item.key));
  }

  function buildCard(item: CardItem, num: number): HTMLElement {
    const isBox = size === "box";
    return h(
      "article",
      { class: `print-card card-${size}` },
      h(
        "div",
        { class: "print-card-head" },
        h("span", { class: "print-card-brand" }, "모의 면접 코치"),
        h("span", { class: "print-card-cat" }, CATEGORY_LABELS[item.category]),
      ),
      h("p", { class: "print-card-num" }, `Q${num}`),
      h("h3", { class: "print-card-q" }, item.text),
      h("p", { class: "print-card-meta" }, h("strong", null, "의도 "), item.intent),
      isBox
        ? null
        : h("p", { class: "print-card-meta" }, h("strong", null, "STAR 힌트 "), item.starHint),
      !isBox && item.tags.length > 0
        ? h("p", { class: "print-card-tags" }, item.tags.join(" · "))
        : null,
      isBox
        ? h("p", { class: "print-card-fold" }, "반으로 접어 뽑기 상자에 넣으세요")
        : null,
      includeMemo && !isBox
        ? h(
            "div",
            { class: "print-card-memo" },
            h("p", { class: "print-card-memo-label" }, "답변 메모"),
            h(
              "div",
              { class: "memo-lines", "aria-hidden": "true" },
              Array.from({ length: 5 }, () => h("span", { class: "memo-line" })),
            ),
          )
        : null,
    );
  }

  function sizeLabel(): string {
    if (size === "a5") return "A5 카드 2장/A4";
    if (size === "a4") return "A4 카드 1장/A4";
    return "질문 뽑기 카드 상자 · A4에 8장";
  }

  function renderPreview(): void {
    const items = selectedItems();
    previewWrap.replaceChildren();
    previewWrap.dataset.size = size;
    previewTitle.textContent =
      mode === "set" && setLabel
        ? `미리보기 · ${setLabel} ${items.length}장 (${sizeLabel()})`
        : `미리보기 · ${items.length}장 (${sizeLabel()})`;
    if (items.length === 0) {
      previewWrap.append(
        h(
          "p",
          { class: "empty-note no-print" },
          mode === "set"
            ? "불러온 질문 세트가 없어요. '질문 세트 불러오기'를 눌러 최근 질문 세트를 가져와 보세요."
            : "인쇄할 질문을 아래 목록에서 골라 주세요. 질문·의도·STAR 힌트가 카드에 담겨요.",
        ),
      );
    } else {
      items.forEach((item, idx) => previewWrap.append(buildCard(item, idx + 1)));
    }
    const empty = items.length === 0;
    printBtn.disabled = empty;
    printBtnBottom.disabled = empty;
  }

  function renderPickList(): void {
    const items = filteredBank();
    pickList.replaceChildren();
    for (const item of items) {
      const id = `pick-${item.key}`;
      const checkbox = h("input", { type: "checkbox", id, value: item.key, checked: selected.has(item.key) });
      checkbox.addEventListener("change", () => {
        if (checkbox.checked) selected.add(item.key);
        else selected.delete(item.key);
        updatePickToolbar();
        renderPreview();
      });
      const scopeLabel = item.packLabel ?? (item.scope === "common" ? "공통" : FAMILY_LABELS[item.scope]);
      pickList.append(
        h(
          "label",
          { class: "pick-item", for: id },
          checkbox,
          h(
            "span",
            { class: "pick-item-body" },
            categoryBadge(item.category),
            item.packLabel ? h("span", { class: "badge badge-pack" }, "팩") : null,
            h("span", { class: "pick-item-text" }, item.text),
          ),
          h("span", { class: "pick-item-scope muted small" }, scopeLabel),
        ),
      );
    }
    if (items.length === 0) {
      pickList.append(h("p", { class: "empty-note" }, "조건에 맞는 질문이 없어요."));
    }
    updatePickToolbar();
  }

  function updatePickToolbar(): void {
    pickCount.textContent = `${selected.size}장 선택됨 · 목록 ${filteredBank().length}문항`;
  }

  function renderTabs(): void {
    tabBank.classList.toggle("is-active", mode === "bank");
    tabSet.classList.toggle("is-active", mode === "set");
    tabBank.setAttribute("aria-pressed", String(mode === "bank"));
    tabSet.setAttribute("aria-pressed", String(mode === "set"));
    bankPanel.hidden = mode !== "bank";
    setPanel.hidden = mode !== "set";
  }

  function renderAll(): void {
    renderTabs();
    renderPickList();
    renderSetInfo();
    renderPreview();
  }

  function renderSetInfo(): void {
    if (setItems && setItems.length > 0) {
      setInfo.textContent = `${setLabel || "불러온 질문 세트"} · ${setItems.length}문항을 불러왔어요.`;
    } else {
      setInfo.textContent =
        "미리보기 중인 질문 세트, 진행 중인 연습, 최근 연습 기록에서 질문을 가져와 카드로 인쇄할 수 있어요.";
    }
  }

  async function loadFromSet(): Promise<void> {
    const state = getState();
    let questions: SessionQuestion[] | null = null;
    let label = "";
    if (state.questionSet && state.questionSet.length > 0) {
      questions = state.questionSet;
      label = "질문 세트 미리보기";
    } else if (state.activeSession && state.activeSession.questions.length > 0) {
      questions = state.activeSession.questions;
      label = state.activeSession.completed ? "최근 연습" : "진행 중인 연습";
    } else {
      try {
        const sessions = await listCompletedSessions();
        if (sessions[0]) {
          questions = sessions[0].questions;
          label = `최근 연습 (${formatShortDate(sessions[0].createdAt)})`;
        }
      } catch {
        questions = null;
      }
    }
    if (!questions || questions.length === 0) {
      showToast(
        "불러올 질문 세트가 없어요. 먼저 면접 설정에서 질문 세트를 만들거나 연습을 저장해 주세요.",
      );
      return;
    }
    setItems = questions.map((q, i) => ({
      key: `set-${i}-${q.id}`,
      text: q.text,
      intent: q.intent,
      starHint: q.starHint,
      category: q.category,
      tags: q.tags,
      scope: "common",
      packId: q.packId ?? null,
      packLabel: q.packLabel ?? null,
    }));
    setLabel = label;
    mode = "set";
    renderAll();
    announce(`질문 세트 ${setItems.length}문항을 불러왔어요.`);
    showToast(`질문 세트 ${setItems.length}문항을 불러왔어요.`);
  }

  /* 필터 이벤트 */
  searchInput.addEventListener("input", () => {
    search = searchInput.value;
    renderPickList();
  });
  categorySelect.addEventListener("change", () => {
    const v = categorySelect.value;
    category = isQuestionCategory(v) ? v : "all";
    renderPickList();
  });
  familySelect.addEventListener("change", () => {
    const v = familySelect.value;
    if (v === "all" || v === "common" || v === "packs") family = v;
    else if (isJobFamily(v)) family = v;
    renderPickList();
  });
  sizeSelect.addEventListener("change", () => {
    size = sizeSelect.value === "a4" ? "a4" : sizeSelect.value === "box" ? "box" : "a5";
    renderPreview();
  });
  memoCheckbox.addEventListener("change", () => {
    includeMemo = memoCheckbox.checked;
    renderPreview();
  });
  tabBank.addEventListener("click", () => {
    mode = "bank";
    renderAll();
  });
  tabSet.addEventListener("click", () => {
    if (setItems && setItems.length > 0) {
      mode = "set";
      renderAll();
    } else {
      void loadFromSet();
    }
  });

  const selectFilteredBtn = h(
    "button",
    { type: "button", class: "btn btn-small btn-ghost" },
    "보이는 질문 전체 선택",
  );
  selectFilteredBtn.addEventListener("click", () => {
    for (const item of filteredBank()) selected.add(item.key);
    renderPickList();
    renderPreview();
    announce(`${selected.size}장을 선택했어요.`);
  });
  const clearFilteredBtn = h(
    "button",
    { type: "button", class: "btn btn-small btn-ghost" },
    "보이는 질문 선택 해제",
  );
  clearFilteredBtn.addEventListener("click", () => {
    for (const item of filteredBank()) selected.delete(item.key);
    renderPickList();
    renderPreview();
    announce(`${selected.size}장을 선택했어요.`);
  });

  bankPanel.append(
    h(
      "div",
      { class: "filter-grid" },
      h("div", { class: "field field-grow" }, h("label", { class: "label", for: "card-search" }, "검색"), searchInput),
      h("div", { class: "field" }, h("label", { class: "label", for: "card-category" }, "분류"), categorySelect),
      h("div", { class: "field" }, h("label", { class: "label", for: "card-family" }, "직무군·팩"), familySelect),
    ),
    h(
      "div",
      { class: "pick-toolbar" },
      pickCount,
      h("div", { class: "pick-toolbar-actions" }, selectFilteredBtn, clearFilteredBtn),
    ),
    pickList,
  );

  const loadSetBtn = h(
    "button",
    { type: "button", class: "btn btn-secondary" },
    icon("book", 18),
    "질문 세트 다시 불러오기",
  );
  loadSetBtn.addEventListener("click", () => void loadFromSet());
  setPanel.append(setInfo, loadSetBtn);

  const el = h(
    "div",
    { class: "cards-page" },
    h(
      "header",
      { class: "page-head no-print" },
      h("a", { class: "back-link", href: "#/home" }, icon("arrow-left", 18), "홈"),
      h(
        "div",
        { class: "page-head-row" },
        h(
          "div",
          null,
          h("h1", { class: "page-title", tabindex: "-1" }, "질문 카드 인쇄"),
          h(
            "p",
            { class: "page-sub" },
            "질문·면접관 의도·STAR 힌트가 담긴 카드를 인쇄해 짝 면접이나 프로젝터 수업에 써 보세요. '질문 뽑기 카드 상자'를 고르면 A4 한 장에 8장 접이식 카드가 놓여요.",
          ),
        ),
        h("div", { class: "page-head-actions" }, printBtn),
      ),
    ),
    liveMsg,
    h(
      "section",
      { class: "cards-controls card no-print", "aria-label": "질문 카드 선택과 인쇄 설정" },
      h("div", { class: "seg-tabs", role: "group", "aria-label": "질문 가져오기 방법" }, tabBank, tabSet),
      bankPanel,
      setPanel,
      h(
        "div",
        { class: "card-options" },
        h(
          "div",
          { class: "field" },
          h("label", { class: "label", for: "card-size" }, "카드 크기"),
          sizeSelect,
        ),
        h(
          "label",
          { class: "check-label", for: "card-memo" },
          memoCheckbox,
          h("span", null, "답변 메모 칸 포함 ", h("small", { class: "muted" }, "(기본 끔 · 상자 카드에는 들어가지 않아요)")),
        ),
      ),
    ),
    previewTitle,
    previewWrap,
    h(
      "div",
      { class: "cards-footer no-print" },
      h(
        "p",
        { class: "hint" },
        "인쇄 대화 상자에서 용지를 A4로, 여백은 '기본'으로 두면 카드가 A4 한 장에 2장(A5)·1장(A4)·8장(질문 뽑기 카드 상자)씩 놓여요.",
      ),
      printBtnBottom,
    ),
  );

  renderAll();
  if (autoLoadSet) {
    void loadFromSet();
  }

  return { el };
}
