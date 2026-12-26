import { navigate } from "../app/router";
import { createSession } from "../app/session-service";
import { getState, setState } from "../app/store";
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  FAMILY_LABELS,
  INTERVIEW_TYPE_LABELS,
} from "../data/keywords";
import { QUESTION_PACKS } from "../data/packs";
import {
  buildPool,
  countByCategory,
  createSessionQuestionFromBank,
  extractPostingKeywords,
  generateQuestionSet,
  getReplacementCandidates,
  questionTextForBank,
} from "../domain/generator";
import {
  QUESTION_BANK,
  getQuestionScopeLabel,
  hasKeywordPlaceholder,
} from "../domain/questions";
import { normalizeForDedupe } from "../domain/text";
import type {
  BankQuestion,
  InterviewConfig,
  QuestionCategory,
  QuestionPack,
  SessionQuestion,
} from "../domain/types";
import { saveDraft } from "../storage/idb";
import { loadCustomPacks } from "../storage/local";
import {
  aiSuggestedBadge,
  categoryBadge,
  icon,
  packBadge,
  sourceBadge,
  tagChips,
} from "./common";
import { clear, h, showToast } from "./dom";
import { openModal } from "./modal";
import type { ViewResult } from "./view-types";

export function renderQuestionSet(): ViewResult {
  const initial = getState();
  if (
    !initial.questionSet ||
    initial.questionSet.length === 0 ||
    !initial.questionSetConfig
  ) {
    const el = h(
      "div",
      { class: "empty-page" },
      h("h1", { class: "page-title" }, "질문 세트가 없어요"),
      h("p", { class: "page-sub" }, "면접 설정에서 질문 세트를 먼저 만들어 주세요."),
      h("a", { class: "btn btn-primary btn-pulse", href: "#/setup" }, "면접 설정으로 가기"),
    );
    return { el };
  }

  let config: InterviewConfig = { ...initial.questionSetConfig };
  let questions: SessionQuestion[] = initial.questionSet.map((q) => ({ ...q, tags: [...q.tags] }));
  const postingKeywords = config.postingPublicConfirmed
    ? extractPostingKeywords(config.postingText, 2)
    : [];
  const postingKeyword = postingKeywords[0];
  const allPacks = (): QuestionPack[] => [...QUESTION_PACKS, ...loadCustomPacks()];

  const summarySlot = h("div", { class: "qset-summary" });
  const balanceSlot = h("div", { class: "qset-balance", "aria-label": "분류별 문항 수" });
  const announceRegion = h("p", { class: "sr-only", role: "status", "aria-live": "polite" });
  const listContainer = h("ol", { class: "qset-list" });

  function announce(message: string): void {
    announceRegion.textContent = "";
    window.setTimeout(() => {
      announceRegion.textContent = message;
    }, 30);
  }

  function refreshSummary(): void {
    clear(summarySlot);
    const counts = countByCategory(questions);
    const postingCount = questions.filter((q) => q.source === "posting").length;
    const packLabels = [...new Set(questions.map((q) => q.packLabel).filter((x): x is string => Boolean(x)))];
    const aiCount = questions.filter((q) => q.aiSuggested).length;
    summarySlot.append(
      h("p", { class: "qset-line" },
        h("strong", null, `${questions.length}문항`),
        " · ",
        INTERVIEW_TYPE_LABELS[config.interviewType],
        " · ",
        config.job.trim() || "지원 분야",
        " · ",
        config.competencies.length > 0 ? config.competencies.join("·") : "역량 선택 없음",
        config.job.trim() ? h("span", { class: "badge badge-family" }, FAMILY_LABELS[questions[0]?.jobFamily ?? "other"]) : null,
        config.pairMode ? h("span", { class: "badge badge-optional" }, "짝 면접관 모드") : null,
      ),
      h("p", { class: "qset-line muted small" },
        `답변 ${config.answerSec}초 · 준비 ${config.prepSec}초 · ${counts.motivation}/${counts.experience}/${counts.collaboration}/${counts.growth} 균형`,
        postingCount > 0 ? ` · 공고 키워드 질문 ${postingCount}개` : "",
        packLabels.length > 0 ? ` · 적용 팩: ${packLabels.join(", ")}` : "",
        aiCount > 0 ? ` · AI 제안 ${aiCount}개(직접 확인 후 추가)` : "",
      ),
    );
    clear(balanceSlot);
    for (const cat of CATEGORY_ORDER) {
      balanceSlot.append(
        h("span", { class: `balance-pill balance-${cat}` },
          h("span", null, CATEGORY_LABELS[cat]),
          h("strong", null, ` ${counts[cat]}`),
        ),
      );
    }
  }

  function makeIconBtn(
    action: "up" | "down",
    label: string,
    index: number,
    disabled: boolean,
    onClick: () => void,
  ): HTMLButtonElement {
    return h(
      "button",
      {
        type: "button",
        class: "icon-btn qset-move",
        "data-action": action,
        "aria-label": `${index + 1}번 질문 ${label}`,
        title: label,
        disabled,
        onclick: onClick,
      },
      icon(action === "up" ? "up" : "down", 18),
    );
  }

  function move(index: number, dir: -1 | 1): void {
    const target = index + dir;
    if (target < 0 || target >= questions.length) return;
    const next = [...questions];
    [next[index], next[target]] = [next[target], next[index]];
    questions = next;
    renderList({ index: target, action: dir < 0 ? "up" : "down" });
    refreshSummary();
    announce(`${index + 1}번 질문을 ${target + 1}번 자리로 옮겼어요.`);
  }

  function removeQuestion(index: number): void {
    if (questions.length <= 3) {
      showToast("질문은 최소 3문항은 남겨야 해요.");
      return;
    }
    questions = questions.filter((_, i) => i !== index);
    renderList();
    refreshSummary();
    announce("질문을 삭제했어요.");
    showToast(`질문을 삭제했어요. (${questions.length}문항)`);
  }

  function openReplace(q: SessionQuestion): void {
    const candidates = getReplacementCandidates(
      config,
      QUESTION_BANK,
      q,
      questions.map((x) => x.text),
      0,
      5,
      allPacks(),
    );
    if (candidates.length === 0) {
      showToast("바꿀 수 있는 다른 질문이 없어요.");
      return;
    }
    let chosen = 0;
    const radioList = h(
      "div",
      { class: "radio-list", role: "radiogroup", "aria-label": "교체할 질문 후보" },
      candidates.map((cand, idx) => {
        const id = `replacement-${idx}`;
        const input = h("input", {
          type: "radio",
          name: "replacement",
          id,
          value: String(idx),
          checked: idx === 0,
        });
        input.addEventListener("change", () => {
          if (input.checked) chosen = idx;
        });
        return h(
          "label",
          { class: "radio-card", for: id },
          input,
          h(
            "span",
            { class: "radio-body" },
            h("strong", null, cand.text),
            h("small", null, `의도: ${cand.intent}`),
          ),
        );
      }),
    );
    const cancelBtn = h("button", { type: "button", class: "btn btn-ghost" }, "취소");
    const applyBtn = h("button", { type: "button", class: "btn btn-primary" }, "이 질문으로 교체");
    const content = h(
      "div",
      null,
      h("p", { class: "muted" }, "같은 분류에서 고를 수 있는 다른 질문이에요. 고른 질문은 지금 자리에 들어가요."),
      radioList,
      h("div", { class: "modal-actions" }, cancelBtn, applyBtn),
    );
    const modal = openModal({
      title: "질문 교체",
      content,
      size: "md",
      initialFocus: radioList.querySelector("input") as HTMLElement | null,
    });
    cancelBtn.addEventListener("click", () => modal.close());
    applyBtn.addEventListener("click", () => {
      const cand = candidates[chosen];
      const idx = questions.findIndex((x) => x.id === q.id);
      if (idx >= 0 && cand) {
        const replaced: SessionQuestion = {
          ...cand,
          id: `${cand.bankQuestionId ?? "q"}--r${Math.random().toString(36).slice(2, 8).padEnd(4, "0")}`,
        };
        questions = questions.map((x, i) => (i === idx ? replaced : x));
      }
      modal.close();
      renderList();
      refreshSummary();
      announce("질문을 교체했어요.");
      showToast("질문을 교체했어요.");
    });
  }

  const addBtn = h(
    "button",
    { type: "button", class: "btn btn-secondary add-question-btn" },
    icon("plus", 18),
    "질문 은행에서 추가",
  );

  function openAddModal(): void {
    let catFilter: QuestionCategory | "all" = "all";
    let search = "";
    const usedBankIds = new Set(
      questions.map((q) => q.bankQuestionId).filter((v): v is string => Boolean(v)),
    );
    const usedTexts = new Set(questions.map((q) => normalizeForDedupe(q.text)));

    const catSelect = h(
      "select",
      { id: "add-category", class: "select", "aria-label": "분류 필터" },
      h("option", { value: "all" }, "분류 전체"),
      CATEGORY_ORDER.map((c) => h("option", { value: c }, CATEGORY_LABELS[c])),
    );
    const searchInput = h("input", {
      id: "add-search",
      type: "search",
      class: "input",
      placeholder: "질문 검색 (예: 지원 동기, 갈등)",
      "aria-label": "질문 검색",
    });
    const countEl = h("p", { class: "muted small", "aria-live": "polite" });
    const resultsEl = h("div", { class: "bank-results" });

    function textFor(q: BankQuestion): string {
      const kwTemplate = hasKeywordPlaceholder(q.template);
      return questionTextForBank(q, config, kwTemplate ? postingKeyword : undefined);
    }

    function addQuestion(q: BankQuestion): void {
      const kwTemplate = hasKeywordPlaceholder(q.template);
      const sq = createSessionQuestionFromBank(q, config, {
        keyword: kwTemplate ? postingKeyword : undefined,
        source: kwTemplate && postingKeyword ? "posting" : "bank",
      });
      questions = [...questions, sq];
      modal.close();
      renderList();
      refreshSummary();
      announce("질문을 추가했어요.");
      showToast("질문을 추가했어요.");
      addBtn.focus();
    }

    function renderResults(): void {
      clear(resultsEl);
      const term = search.trim().toLowerCase();
      const pool: BankQuestion[] = buildPool(config, QUESTION_BANK, allPacks());
      const matched = pool.filter((q) => {
        if (catFilter !== "all" && q.category !== catFilter) return false;
        const kwTemplate = hasKeywordPlaceholder(q.template);
        if (kwTemplate && !postingKeyword) return false;
        if (!term) return true;
        const text = textFor(q);
        return text.toLowerCase().includes(term) || q.intent.toLowerCase().includes(term);
      });
      countEl.textContent = `${matched.length}문항`;
      if (matched.length === 0) {
        resultsEl.append(h("p", { class: "empty-note" }, "조건에 맞는 질문이 없어요. 검색어나 분류를 바꿔 보세요."));
        return;
      }
      for (const q of matched.slice(0, 40)) {
        const text = textFor(q);
        const already = usedBankIds.has(q.id) || usedTexts.has(normalizeForDedupe(text));
        const btn = h(
          "button",
          {
            type: "button",
            class: "btn btn-small btn-secondary",
            disabled: already,
            "aria-label": already ? `이미 세트에 있음: ${text}` : `세트에 추가: ${text}`,
          },
          already ? "이미 있음" : "추가",
        );
        btn.addEventListener("click", () => addQuestion(q));
        resultsEl.append(
          h(
            "div",
            { class: "bank-row" },
            h(
              "div",
              { class: "bank-row-main" },
              h("div", { class: "bank-row-badges" }, categoryBadge(q.category)),
              h("p", { class: "bank-row-text" }, text),
              h("p", { class: "bank-row-meta muted small" }, `의도: ${q.intent} · ${getQuestionScopeLabel(q)}`),
            ),
            btn,
          ),
        );
      }
      if (matched.length > 40) {
        resultsEl.append(h("p", { class: "hint" }, "상위 40문항만 보여요. 검색어나 분류로 좁혀 보세요."));
      }
    }

    catSelect.addEventListener("change", () => {
      catFilter = catSelect.value as QuestionCategory | "all";
      renderResults();
    });
    searchInput.addEventListener("input", () => {
      search = searchInput.value;
      renderResults();
    });

    const content = h(
      "div",
      { class: "add-modal" },
      h(
        "div",
        { class: "add-filters" },
        h("div", { class: "field" }, h("label", { class: "label", for: "add-category" }, "분류"), catSelect),
        h("div", { class: "field field-grow" }, h("label", { class: "label", for: "add-search" }, "검색"), searchInput),
      ),
      countEl,
      resultsEl,
    );
    const modal = openModal({
      title: "질문 은행에서 추가",
      content,
      size: "lg",
      initialFocus: searchInput,
    });
    renderResults();
  }

  addBtn.addEventListener("click", openAddModal);

  function renderList(focus?: { index: number; action: "up" | "down" }): void {
    clear(listContainer);
    questions.forEach((q, i) => {
      const item = h(
        "li",
        { class: "qset-card", "data-qid": q.id },
        h(
          "div",
          { class: "qset-card-head" },
          h("span", { class: "qset-num", "aria-hidden": "true" }, String(i + 1)),
          h(
            "div",
            { class: "qset-badges" },
            categoryBadge(q.category),
            sourceBadge(q.source),
            packBadge(q),
            aiSuggestedBadge(q),
            tagChips(q.tags),
          ),
          h(
            "div",
            { class: "qset-actions" },
            makeIconBtn("up", "위로 이동", i, i === 0, () => move(i, -1)),
            makeIconBtn("down", "아래로 이동", i, i === questions.length - 1, () => move(i, 1)),
            h(
              "button",
              { type: "button", class: "btn btn-small btn-ghost", onclick: () => openReplace(q) },
              "교체",
            ),
            h(
              "button",
              {
                type: "button",
                class: "btn btn-small btn-ghost btn-danger-text",
                disabled: questions.length <= 3,
                title: questions.length <= 3 ? "최소 3문항은 남겨야 해요" : "질문 삭제",
                onclick: () => removeQuestion(i),
              },
              "삭제",
            ),
          ),
        ),
        h("h3", { class: "qset-text" }, q.text),
        h("p", { class: "qset-intent" }, h("span", { class: "meta-label" }, "의도"), q.intent),
        h("p", { class: "qset-starhint" }, h("span", { class: "meta-label" }, "STAR 힌트"), q.starHint),
      );
      listContainer.append(item);
    });
    if (focus) {
      const card = listContainer.querySelectorAll<HTMLElement>(".qset-card")[focus.index];
      card?.querySelector<HTMLButtonElement>(`[data-action="${focus.action}"]`)?.focus();
    }
  }

  function regenerate(): void {
    const signature = (qs: SessionQuestion[]) => qs.map((q) => q.text).join("|");
    const currentSig = signature(questions);
    let variant = config.variant;
    let next = questions;
    for (let attempt = 0; attempt < 8; attempt++) {
      variant += 1;
      const candidate = generateQuestionSet({ ...config, variant }, QUESTION_BANK, 0, allPacks());
      next = candidate;
      if (signature(candidate) !== currentSig) break;
    }
    config = { ...config, variant };
    questions = next;
    setState({ questionSet: next, questionSetConfig: config });
    refreshSummary();
    renderList();
    announce(`질문 조합을 바꿨어요. ${next.length}문항이에요.`);
    showToast("다른 질문 조합으로 바꿨어요.");
  }

  async function startPractice(): Promise<void> {
    if (questions.length < 3) {
      showToast("연습을 시작하려면 질문이 최소 3문항 필요해요.");
      return;
    }
    const sessionConfig: InterviewConfig = {
      ...config,
      postingText: "",
      postingPublicConfirmed: false,
      variant: 0,
    };
    const focusGoals = getState().pendingFocusGoals ?? [];
    const session = createSession(sessionConfig, questions, focusGoals);
    setState({
      activeSession: session,
      config: { ...sessionConfig },
      questionSet: null,
      questionSetConfig: null,
      pendingFocusGoals: [],
      pendingAiQuestions: null,
    });
    try {
      await saveDraft(session);
    } catch {
      // 저장소를 못 써도 연습은 진행한다.
    }
    navigate("/interview");
  }

  const regenerateBtn = h(
    "button",
    { type: "button", class: "btn btn-secondary", onclick: regenerate },
    icon("refresh", 18),
    "다른 질문 조합",
  );
  const printCardsBtn = h(
    "button",
    {
      type: "button",
      class: "btn btn-secondary",
      id: "qset-print-cards-btn",
      onclick: () => {
        // 현재 편집 중인 세트를 질문 카드 인쇄 화면에서 바로 불러오도록 표시한다.
        setState({ cardsAutoLoadSet: true });
        navigate("/cards");
      },
    },
    icon("print", 18),
    "이 세트 질문 카드 인쇄",
  );
  const startBtn = h(
    "button",
    { type: "button", class: "btn btn-primary btn-large btn-pulse", onclick: () => void startPractice() },
    "이 세트로 연습 시작",
    icon("arrow-right", 18),
  );

  refreshSummary();
  renderList();

  const el = h(
    "div",
    { class: "qset-page" },
    h(
      "header",
      { class: "page-head" },
      h("a", { class: "back-link", href: "#/setup" }, icon("arrow-left", 18), "설정"),
      h(
        "div",
        { class: "page-head-row" },
        h(
          "div",
          null,
          h("h1", { class: "page-title", tabindex: "-1" }, `질문 세트 (${questions.length}문항)`),
          h("p", { class: "page-sub" }, "마음에 들지 않는 질문은 같은 분류에서 교체하거나, 은행에서 더하거나, 순서를 바꿀 수 있어요."),
        ),
        h("div", { class: "page-head-actions" }, printCardsBtn, regenerateBtn),
      ),
    ),
    announceRegion,
    h("section", { class: "qset-overview card" }, summarySlot, balanceSlot),
    h("h2", { class: "sr-only" }, "질문 목록"),
    listContainer,
    h("div", { class: "qset-add-row" }, addBtn),
    h(
      "div",
      { class: "qset-footer" },
      h("p", { class: "hint qset-footer-note" }, "연습을 시작하면 준비 시간 뒤 타이머가 흐르고, 답한 뒤 답변 메모·STAR 점검을 작성해요."),
      startBtn,
    ),
  );

  return { el };
}
