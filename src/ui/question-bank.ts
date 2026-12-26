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
import { QUESTION_PACKS, packQuestionsAsBank } from "../data/packs";
import {
  SAMPLE_CUSTOM_PACK,
  parseCustomPacksFile,
  serializeCustomPacks,
} from "../domain/custom-packs";
import { questionTextForBank } from "../domain/generator";
import {
  ALL_BANK_QUESTIONS,
  QUESTION_BANK,
  isJobFamily,
  isQuestionCategory,
} from "../domain/questions";
import type {
  BankQuestion,
  InterviewConfig,
  JobFamily,
  QuestionCategory,
  QuestionPack,
} from "../domain/types";
import { loadCustomPacks, saveCustomPacks } from "../storage/local";
import { categoryBadge, icon, tagChips } from "./common";
import { h, showToast } from "./dom";
import { icon as svgIcon } from "./icon";
import { openConfirm } from "./modal";
import type { ViewResult } from "./view-types";

const NEUTRAL_CONFIG: Pick<InterviewConfig, "job" | "competencies"> = {
  job: "",
  competencies: [],
};

type ScopeFilter = "all" | "common" | JobFamily | `pack:${string}`;

export function bankQuestionText(q: BankQuestion): string {
  return questionTextForBank(q, NEUTRAL_CONFIG);
}

function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // 무시
    }
  }, 1500);
}

export function renderQuestionBank(): ViewResult {
  let search = "";
  let category: QuestionCategory | "all" = "all";
  let scopeFilter: ScopeFilter = "all";
  let customPacks: QuestionPack[] = loadCustomPacks();

  const countEl = h("p", { class: "bank-count", role: "status", "aria-live": "polite" });
  const listEl = h("ul", { class: "bank-list" });
  const packNote = h("p", {
    class: "hint",
    id: "pack-import-note",
    role: "status",
    "aria-live": "polite",
  });
  const packListEl = h("div", { class: "custom-pack-list" });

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
  const familySelect = h("select", { id: "bank-family", class: "select" });

  function allItems(): BankQuestion[] {
    return [...ALL_BANK_QUESTIONS, ...packQuestionsAsBank(customPacks)];
  }

  function allPacks(): QuestionPack[] {
    return [...QUESTION_PACKS, ...customPacks];
  }

  function rebuildFamilyOptions(): void {
    familySelect.replaceChildren();
    familySelect.append(h("option", { value: "all" }, "범위 전체"));
    familySelect.append(h("option", { value: "common" }, "공통 문항"));
    for (const f of JOB_FAMILIES) {
      familySelect.append(h("option", { value: f }, FAMILY_LABELS[f]));
    }
    const packGroup = h("optgroup", { label: "질문 팩" });
    for (const pack of allPacks()) {
      packGroup.append(
        h("option", { value: `pack:${pack.id}` }, `${pack.label}${pack.custom ? " (가져온 팩)" : ""}`),
      );
    }
    familySelect.append(packGroup);
    // 현재 선택이 사라졌으면 전체로 되돌린다
    const values = [...familySelect.querySelectorAll("option")].map((o) => (o as HTMLOptionElement).value);
    familySelect.value = values.includes(scopeFilter) ? scopeFilter : "all";
    scopeFilter = familySelect.value as ScopeFilter;
  }

  function filtered(): BankQuestion[] {
    const term = search.trim().toLowerCase();
    return allItems().filter((q) => {
      if (category !== "all" && q.category !== category) return false;
      if (scopeFilter === "common" && (q.scope !== "common" || q.packId)) return false;
      if (scopeFilter.startsWith("pack:")) {
        if (q.packId !== scopeFilter.slice(5)) return false;
      } else if (scopeFilter !== "all" && scopeFilter !== "common" && q.scope !== scopeFilter) {
        return false;
      }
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
    const total = allItems().length;
    countEl.textContent = `전체 ${total}문항 중 ${items.length}문항`;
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
            q.packId
              ? h("span", { class: "badge badge-pack" }, `팩 · ${q.packLabel ?? q.packId}`)
              : h("span", { class: "badge badge-family" }, q.scope === "common" ? "공통" : FAMILY_LABELS[q.scope]),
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

  /* ---------- 사용자 질문 팩 (교사 제작 JSON) ---------- */
  const packFileInput = h("input", {
    type: "file",
    id: "pack-import-input",
    accept: ".json,application/json",
    class: "sr-only",
    tabindex: "-1",
    "aria-hidden": "true",
  });
  const importPackBtn = h(
    "button",
    { type: "button", class: "btn btn-secondary btn-small", id: "pack-import-btn" },
    icon("upload", 16),
    "질문 팩 가져오기(JSON)",
  );
  const templatePackBtn = h(
    "button",
    { type: "button", class: "btn btn-ghost btn-small", id: "pack-template-btn" },
    icon("download", 16),
    "질문 팩 양식 내려받기",
  );

  function renderPackList(): void {
    packListEl.replaceChildren();
    if (customPacks.length === 0) {
      packListEl.append(
        h(
          "p",
          { class: "hint" },
          "가져온 사용자 질문 팩이 없어요. 양식을 내려받아 내용을 고친 뒤 가져오면 질문 은행·세트 추가·질문 카드 인쇄에 바로 쓸 수 있어요.",
        ),
      );
      return;
    }
    for (const pack of customPacks) {
      const exportBtn = h(
        "button",
        { type: "button", class: "btn btn-small btn-ghost" },
        icon("download", 14),
        "내보내기",
      );
      exportBtn.addEventListener("click", () => {
        downloadJson(`mock-interview-coach-pack-${pack.id}.json`, JSON.parse(serializeCustomPacks([pack])));
        packNote.textContent = `'${pack.label}' 질문 팩을 JSON 파일로 내보냈어요.`;
      });
      const delBtn = h(
        "button",
        { type: "button", class: "btn btn-small btn-ghost btn-danger-text" },
        icon("trash", 14),
        "삭제",
      );
      delBtn.addEventListener("click", async () => {
        const ok = await openConfirm({
          title: "가져온 질문 팩을 삭제할까요?",
          message: `'${pack.label}' 팩(${pack.questions.length}문항)을 이 기기에서 삭제해요. 이미 만든 질문 세트에는 영향이 없어요.`,
          confirmLabel: "팩 삭제",
          cancelLabel: "취소",
          danger: true,
        });
        if (!ok) return;
        customPacks = customPacks.filter((p) => p.id !== pack.id);
        saveCustomPacks(customPacks);
        rebuildFamilyOptions();
        renderPackList();
        render();
        packNote.textContent = `'${pack.label}' 질문 팩을 삭제했어요.`;
        showToast("질문 팩을 삭제했어요.");
      });
      packListEl.append(
        h(
          "div",
          { class: "custom-pack-row", "data-pack-id": pack.id },
          h(
            "div",
            { class: "custom-pack-main" },
            h("strong", null, pack.label),
            h("span", { class: "badge badge-optional" }, pack.kind === "vocational" ? "직무형" : "대입형"),
            h("span", { class: "muted small" }, `${pack.questions.length}문항 · ${pack.keywords.join(", ") || "면접 유형으로 적용"}`),
          ),
          h("div", { class: "custom-pack-actions" }, exportBtn, delBtn),
        ),
      );
    }
  }

  importPackBtn.addEventListener("click", () => packFileInput.click());
  templatePackBtn.addEventListener("click", () => {
    downloadJson("mock-interview-coach-pack-template.json", SAMPLE_CUSTOM_PACK);
    packNote.textContent = "질문 팩 양식(JSON)을 내려받았어요. 예시 내용을 고쳐서 다시 가져와 보세요.";
  });

  packFileInput.addEventListener("change", async () => {
    const file = packFileInput.files?.[0];
    packFileInput.value = "";
    if (!file) return;
    if (file.size > 1024 * 1024) {
      packNote.textContent = "파일이 너무 커요. 1MB 이하의 질문 팩 JSON 파일을 골라 주세요.";
      showToast("가져올 수 없는 파일이에요.");
      return;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(await file.text());
    } catch {
      packNote.textContent = "JSON 파일을 읽지 못했어요. 올바른 JSON 파일인지 확인해 주세요.";
      showToast("JSON 파일을 읽지 못했어요.");
      return;
    }
    const existingPackIds = new Set(allPacks().map((p) => p.id));
    const existingQuestionIds = new Set(allItems().map((q) => q.id));
    const result = parseCustomPacksFile(raw, existingPackIds, existingQuestionIds);
    if (result.errors.length > 0) {
      packNote.textContent = `질문 팩을 가져오지 못했어요: ${result.errors.join(" ")}`;
      showToast("질문 팩 검증을 통과하지 못했어요. 안내를 확인해 주세요.");
      return;
    }
    const addedQuestions = result.packs.reduce((n, p) => n + p.questions.length, 0);
    customPacks = [...customPacks, ...result.packs];
    saveCustomPacks(customPacks);
    rebuildFamilyOptions();
    renderPackList();
    render();
    packNote.textContent = `질문 팩 ${result.packs.length}개(문항 ${addedQuestions}개)를 가져왔어요. 질문 은행·세트 추가·질문 카드 인쇄에서 쓸 수 있어요.`;
    showToast(`질문 팩 ${result.packs.length}개를 가져왔어요.`);
  });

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
    if (value === "all" || value === "common" || value.startsWith("pack:")) {
      scopeFilter = value as ScopeFilter;
    } else if (isJobFamily(value)) {
      scopeFilter = value;
    }
    render();
  });

  const toCardsBtn = h(
    "button",
    {
      type: "button",
      class: "btn btn-secondary",
      onclick: () => {
        const currentFiltered = filtered();
        setState({
          cardsInitialIds: currentFiltered.length > 0 ? currentFiltered.map((q) => q.id) : [],
          cardsAutoLoadSet: false,
        });
        navigate("/cards");
      },
    },
    svgIcon("print", 18),
    "이 목록으로 질문 카드 인쇄",
  );

  rebuildFamilyOptions();
  renderPackList();
  render();

  const coreCount = QUESTION_BANK.length;
  const builtinPackCount = packQuestionsAsBank(QUESTION_PACKS).length;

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
            `공통 80 + 직무군 144 + 질문 팩 ${builtinPackCount} (특성화고 5팩·대입 3팩) = ${coreCount + builtinPackCount}문항이에요. 가져온 사용자 질문 팩도 함께 보여요. 일반적인 연습용 질문이며 실제 면접 질문을 예측하지 않아요.`,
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
        h("div", { class: "field" }, h("label", { class: "label", for: "bank-family" }, "범위·질문 팩"), familySelect),
      ),
      countEl,
    ),
    h(
      "section",
      { class: "bank-packs card", "aria-labelledby": "bank-packs-title" },
      h(
        "div",
        { class: "bank-packs-head" },
        h(
          "div",
          null,
          h("h2", { id: "bank-packs-title", class: "bank-packs-title" }, "질문 팩 (교사·학생용)"),
          h(
            "p",
            { class: "hint" },
            "특성화고 직무(용접·조리·미용·전기·자동차 정비)와 대입 전형(학생부 기반·상황 면접·전공 심층) 질문 팩이 들어 있어요. 교사가 만든 질문 팩 JSON도 검증을 통과하면 추가할 수 있어요(최대 30문항, 금지 질문 패턴 차단).",
          ),
        ),
        h("div", { class: "bank-packs-actions" }, importPackBtn, templatePackBtn),
      ),
      packFileInput,
      packListEl,
      packNote,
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
