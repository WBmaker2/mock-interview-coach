import { navigate } from "../app/router";
import { addAiGoals, addManualGoal } from "../app/session-service";
import { getState, setState } from "../app/store";
import { loadApiKey } from "../ai/api-key";
import {
  AI_ERROR_MESSAGES,
  AiError,
  requestSessionSummary,
} from "../ai/gemini";
import {
  buildSummaryPayload,
} from "../ai/prompt";
import { AiFeedbackValidationError } from "../domain/ai-feedback";
import {
  MAX_GOALS,
  buildReport,
  normalizeFocusGoals,
  normalizeGoals,
} from "../domain/report";
import { CRISIS_GUIDANCE_TITLE, detectCrisis } from "../domain/safety";
import type {
  FocusGoal,
  PracticeSession,
  ReportModel,
  ReportQuestion,
  SessionSummary,
} from "../domain/types";
import {
  deleteSession,
  getSession,
  putSession,
} from "../storage/idb";
import { openApiKeyModal } from "./api-key-modal";
import {
  categoryBadge,
  icon,
  starBadges,
} from "./common";
import { clear, h, showToast } from "./dom";
import { openConfirm } from "./modal";
import type { ViewResult } from "./view-types";

function notFoundView(title: string, message: string, actions: HTMLElement[]): HTMLElement {
  return h(
    "div",
    { class: "empty-page" },
    h("h1", { class: "page-title" }, title),
    h("p", { class: "page-sub" }, message),
    h("div", { class: "hero-actions" }, ...actions),
  );
}

const SELF_CHECK_LABEL: Record<NonNullable<FocusGoal["selfCheck"]>, string> = {
  done: "했어요",
  more: "더 연습할래요",
};

export function renderReport(sessionId?: string): ViewResult {
  const root = h("div", { class: "report-page" });
  let destroyed = false;
  let currentSession: PracticeSession | null = null;

  async function persistSession(): Promise<void> {
    if (!currentSession || !currentSession.completed) return;
    const state = getState();
    if (state.activeSession && state.activeSession.id === currentSession.id) {
      setState({ activeSession: { ...currentSession } });
    }
    try {
      await putSession({ ...currentSession });
    } catch {
      showToast("변경 내용을 기기에 저장하지 못했어요.");
    }
  }

  function questionCard(rq: ReportQuestion): HTMLElement {
    const answered = rq.answered;
    const card = h(
      "article",
      { class: `report-card ${answered ? "" : "is-unanswered"}`, "data-qid": rq.questionId },
      h(
        "div",
        { class: "report-card-head" },
        h(
          "div",
          { class: "report-card-meta" },
          h("span", { class: "report-num" }, String(rq.index)),
          categoryBadge(rq.category),
          answered
            ? h(
                "span",
                { class: "report-time" },
                `답변 ${rq.answerElapsedSec}초`,
                rq.overtimeSec > 0 ? ` · 시간 초과 +${rq.overtimeSec}초` : "",
              )
            : h("span", { class: "report-time" }, "답변 시간 0초"),
        ),
        answered ? starBadges(rq.star) : null,
      ),
      h("h3", { class: "report-question" }, rq.text),
    );

    if (!answered) {
      card.append(
        h("p", { class: "report-unanswered" }, "아직 답하지 않음 · 답변 시간 0초 · 메모 없음"),
      );
      return card;
    }

    const memoBlock = h("div", { class: "report-memo" });
    if (rq.memoFull.trim()) {
      memoBlock.append(
        h("span", { class: "report-label" }, "메모"),
        h("p", { class: "report-memo-text only-screen" }, rq.memoFull),
        h(
          "p",
          { class: "report-memo-text only-print" },
          rq.memoExcerpt,
          rq.memoTruncated ? h("span", { class: "report-memo-more" }, " (전체 메모는 앱에서 보기)") : null,
        ),
      );
    } else {
      memoBlock.append(h("p", { class: "report-empty" }, "메모 없음"));
    }
    card.append(memoBlock);

    card.append(
      h(
        "p",
        { class: "report-review" },
        h("span", { class: "report-label" }, "자기 리뷰"),
        rq.selfReview ? ` ${rq.selfReview}` : h("span", { class: "report-empty" }, " 자기 리뷰 없음"),
      ),
    );

    if (rq.aiConcern) {
      card.append(
        h(
          "p",
          { class: "report-ai report-ai-concern" },
          h("span", { class: "report-label" }, "AI 피드백"),
          " 힘든 이야기가 나와 피드백을 멈췄어요. 가까운 어른·선생님과 이야기해 주세요.",
        ),
      );
    } else if (!rq.aiFeedback) {
      card.append(
        h(
          "p",
          { class: "report-ai report-empty" },
          h("span", { class: "report-label" }, "AI 피드백"),
          " AI 피드백을 사용하지 않았어요",
        ),
      );
    } else {
      const fb = rq.aiFeedback;
      card.append(
        h(
          "div",
          { class: "report-ai" },
          h("span", { class: "report-label" }, "AI 제안"),
          h("ul", { class: "report-ai-list" },
            fb.strengths.map((s) => h("li", null, h("span", { class: "report-ai-tag" }, "강점"), " ", s)),
            fb.improvements.map((s) => h("li", null, h("span", { class: "report-ai-tag" }, "더해 볼 점"), " ", s)),
            h("li", null, h("span", { class: "report-ai-tag" }, "질문"), " ", fb.followUpQuestion),
          ),
        ),
      );
    }
    return card;
  }

  function renderSession(session: PracticeSession): void {
    currentSession = session;
    const model: ReportModel = buildReport(session);
    const goalsSlot = h("div", { class: "report-goals" });
    const focusSlot = h("div", { class: "report-focus" });
    const summarySlot = h("section", { class: "report-ai-summary", "aria-labelledby": "report-summary-title" });
    const goalInput = h("input", {
      id: "goal-input",
      type: "text",
      class: "input",
      maxlength: "100",
      placeholder: "다음 연습에서 꼭 해 볼 목표를 적어 보세요 (최대 100자)",
    });
    const goalError = h("p", { class: "field-error", role: "alert", hidden: true });
    const addGoalBtn = h(
      "button",
      { type: "button", class: "btn btn-secondary" },
      icon("plus", 18),
      "목표 추가",
    );

    /* ---------- 이번 연습에서 확인한 목표 + 자기체크 ---------- */
    function renderFocusSection(): void {
      clear(focusSlot);
      const goals = normalizeFocusGoals(currentSession?.focusGoals ?? []);
      // 이어받은 목표가 없으면 인쇄물에서는 이 영역을 숨긴다.
      focusSlot.closest(".report-block")?.classList.toggle("no-print", goals.length === 0);
      if (goals.length === 0) {
        focusSlot.append(
          h(
            "p",
            { class: "report-empty no-print" },
            "지난 연습 목표를 이어받으면 여기에 표시돼요. 설정 화면에서 지난 목표를 고를 수 있어요.",
          ),
        );
        return;
      }
      const setCheck = (idx: number, next: NonNullable<FocusGoal["selfCheck"]>): void => {
        if (!currentSession) return;
        const current = normalizeFocusGoals(currentSession.focusGoals ?? []);
        currentSession.focusGoals = current.map((g, i) =>
          i === idx ? { ...g, selfCheck: g.selfCheck === next ? null : next } : g,
        );
        currentSession.updatedAt = Date.now();
        void persistSession().then(() => {
          if (destroyed) return;
          renderFocusSection();
        });
      };
      focusSlot.append(
        h(
          "ul",
          { class: "focus-check-list" },
          goals.map((goal, idx) => {
            const doneBtn = h(
              "button",
              {
                type: "button",
                class: `btn btn-small btn-check ${goal.selfCheck === "done" ? "is-active" : ""}`,
                "aria-pressed": String(goal.selfCheck === "done"),
                "data-selfcheck": "done",
              },
              icon("check", 16),
              "했어요",
            );
            doneBtn.addEventListener("click", () => setCheck(idx, "done"));
            const moreBtn = h(
              "button",
              {
                type: "button",
                class: `btn btn-small btn-check ${goal.selfCheck === "more" ? "is-active" : ""}`,
                "aria-pressed": String(goal.selfCheck === "more"),
                "data-selfcheck": "more",
              },
              icon("refresh", 16),
              "더 연습할래요",
            );
            moreBtn.addEventListener("click", () => setCheck(idx, "more"));
            return h(
              "li",
              { class: "focus-check-item" },
              h(
                "div",
                { class: "focus-check-main" },
                h("span", { class: "report-goal-text" }, goal.text),
                goal.fromAi ? h("span", { class: "badge badge-ai" }, "AI 제안") : null,
              ),
              h(
                "div",
                { class: "focus-check-controls no-print" },
                doneBtn,
                moreBtn,
              ),
              h(
                "span",
                { class: "focus-check-print only-print" },
                goal.selfCheck ? `스스로 체크: ${SELF_CHECK_LABEL[goal.selfCheck]}` : "스스로 체크: 아직",
              ),
            );
          }),
        ),
        h(
          "p",
          { class: "hint no-print" },
          "점수나 등급이 아니라, 이번 연습에서 스스로 확인한 내용을 체크하는 거예요. 같은 버튼을 다시 누르면 해제돼요.",
        ),
      );
    }

    /* ---------- 다음 연습 목표 ---------- */
    function renderGoals(): void {
      const goals = normalizeGoals(currentSession?.nextGoals ?? []);
      clear(goalsSlot);
      if (goals.length === 0) {
        goalsSlot.append(
          h("p", { class: "report-empty no-print" }, "아직 정한 목표가 없어요. AI 피드백에서 담거나 아래에서 직접 적어 보세요."),
        );
      } else {
        goalsSlot.append(
          h(
            "ol",
            { class: "report-goals-list report-goals-screen no-print" },
            goals.map((goal, idx) =>
              h(
                "li",
                { class: "report-goal" },
                h("span", { class: "report-goal-text" }, goal.text),
                goal.fromAi ? h("span", { class: "badge badge-ai" }, "AI 제안") : null,
                h(
                  "button",
                  {
                    type: "button",
                    class: "icon-btn no-print goal-remove-btn",
                    "aria-label": `${idx + 1}번 목표 삭제: ${goal.text}`,
                    onclick: () => {
                      if (!currentSession) return;
                      currentSession.nextGoals = normalizeGoals(currentSession.nextGoals ?? []).filter(
                        (_, i) => i !== idx,
                      );
                      currentSession.updatedAt = Date.now();
                      void persistSession().then(() => {
                        if (destroyed) return;
                        renderGoals();
                        syncGoalControls();
                        renderSummarySection();
                      });
                      showToast("목표를 삭제했어요.");
                    },
                  },
                  icon("trash", 16),
                ),
              ),
            ),
          ),
        );
      }
      if (goals.length > 0) {
        goalsSlot.append(
          h(
            "ol",
            { class: "report-goals-list only-print" },
            goals.map((goal) =>
              h(
                "li",
                { class: "report-goal" },
                h("span", { class: "report-goal-text" }, goal.text),
                goal.fromAi ? h("span", { class: "badge badge-ai" }, "AI 제안") : null,
              ),
            ),
          ),
        );
      } else {
        goalsSlot.append(h("p", { class: "report-empty only-print" }, "아직 정한 목표가 없어요."));
      }
    }

    function syncGoalControls(): void {
      const goals = normalizeGoals(currentSession?.nextGoals ?? []);
      const full = goals.length >= MAX_GOALS;
      goalInput.disabled = full;
      addGoalBtn.disabled = full || goalInput.value.trim().length === 0;
    }

    function addGoal(): void {
      if (!currentSession) return;
      const text = goalInput.value.trim();
      if (!text) {
        goalError.hidden = false;
        goalError.textContent = "목표를 한 줄 적어 주세요.";
        goalInput.focus();
        return;
      }
      const res = addManualGoal(currentSession.nextGoals ?? [], text);
      if (!res.added) {
        goalError.hidden = false;
        goalError.textContent = res.full ? "목표는 최대 3개까지 담을 수 있어요." : "이미 담긴 목표예요.";
        return;
      }
      goalError.hidden = true;
      currentSession.nextGoals = res.goals;
      currentSession.updatedAt = Date.now();
      goalInput.value = "";
      void persistSession().then(() => {
        if (destroyed) return;
        renderGoals();
        syncGoalControls();
        renderSummarySection();
      });
      showToast("다음 연습 목표에 담았어요.");
      goalInput.focus();
    }

    goalInput.addEventListener("input", syncGoalControls);
    goalInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addGoal();
      }
    });
    addGoalBtn.addEventListener("click", addGoal);

    /* ---------- 세션 전체 AI 요약 (선택) ---------- */
    let summaryLoading = false;
    let summaryError: string | null = null;
    let summaryAbort: AbortController | null = null;

    function summaryItems(): { question: string; memo: string }[] {
      if (!currentSession) return [];
      const rep = buildReport(currentSession);
      return rep.questions
        .filter((rq) => rq.answered && rq.memoFull.trim().length > 0)
        .map((rq) => ({ question: rq.text, memo: rq.memoFull }));
    }

    function hasCrisisMemo(): boolean {
      if (!currentSession) return false;
      return (
        currentSession.runs.some((r) => r.aiFeedback?.safety === "concern" && r.aiFeedback.model !== "local-safety") ||
        summaryItems().some((it) => detectCrisis(it.memo))
      );
    }

    function cancelSummaryRequest(): void {
      try {
        summaryAbort?.abort();
      } catch {
        // 무시
      }
      summaryAbort = null;
      summaryLoading = false;
    }

    async function requestSummary(): Promise<void> {
      if (!currentSession || summaryLoading) return;
      const items = summaryItems();
      if (items.length === 0 || hasCrisisMemo()) return;
      const key = loadApiKey().key;
      if (!key) {
        summaryError = "AI 키를 설정하면 세션 요약을 받을 수 있어요.";
        renderSummarySection();
        return;
      }
      const payload = buildSummaryPayload({
        interviewType: currentSession.config.interviewType,
        job: currentSession.config.job,
        items,
      });
      const ok = await openConfirm({
        title: "이번 연습을 AI로 요약할까요?",
        message: `답변 메모가 있는 문항 ${payload.items.length}개의 질문과 메모(최대 6,000자)가 Google Gemini로 전송돼요. 녹음·공고 원문·다른 연습 기록은 전송하지 않아요. 이름·학교·연락처 같은 개인정보는 메모에 쓰지 마세요.`,
        confirmLabel: "동의하고 요약받기",
        cancelLabel: "취소",
      });
      if (!ok || destroyed || !currentSession) return;
      summaryLoading = true;
      summaryError = null;
      const controller = new AbortController();
      summaryAbort = controller;
      const targetSession = currentSession;
      renderSummarySection();
      try {
        const summary = await requestSessionSummary({
          apiKey: key,
          model: getState().settings.geminiModel,
          payload,
          signal: controller.signal,
        });
        if (destroyed) return;
        summaryLoading = false;
        summaryAbort = null;
        targetSession.aiSummary = summary;
        targetSession.updatedAt = Date.now();
        await persistSession();
        if (destroyed) return;
        renderSummarySection();
        summarySlot.querySelector<HTMLElement>(".report-ai-summary-title")?.focus();
        if (summary.safety !== "concern") showToast("AI 코칭 요약을 받았어요. 참고용으로만 활용해요.");
      } catch (err) {
        if (destroyed) return;
        summaryLoading = false;
        summaryAbort = null;
        if (err instanceof AiError) summaryError = err.message;
        else if (err instanceof AiFeedbackValidationError) {
          summaryError = "AI 요약을 정리하지 못했어요. 잠시 후 다시 시도해 주세요.";
        } else summaryError = AI_ERROR_MESSAGES.unavailable;
        renderSummarySection();
      }
    }

    function renderSummarySection(): void {
      clear(summarySlot);
      const summary: SessionSummary | null | undefined = currentSession?.aiSummary;
      summarySlot.className = "report-ai-summary";
      const header = h(
        "div",
        { class: "report-ai-summary-head" },
        h(
          "h2",
          { id: "report-summary-title", class: "report-section-title report-ai-summary-title", tabindex: "-1" },
          "AI 코칭 요약 ",
          h("span", { class: "badge badge-optional" }, "선택 · 참고용"),
        ),
      );

      if (summary) {
        if (summary.safety === "concern") {
          summarySlot.append(
            header,
            h(
              "div",
              { class: "crisis-box", role: "alert" },
              icon("alert", 20),
              h(
                "div",
                null,
                h("p", null, h("strong", null, CRISIS_GUIDANCE_TITLE)),
                h("p", null, "가까운 어른·선생님과 이야기해 주세요. 이 요약은 연습 계획에 반영하지 않아요."),
              ),
            ),
          );
          return;
        }
        const planBtn = h(
          "button",
          { type: "button", class: "btn btn-small btn-primary ai-summary-plan-btn no-print" },
          "계획 제안을 다음 목표로 담기",
        );
        planBtn.addEventListener("click", () => {
          if (!currentSession) return;
          const res = addAiGoals(currentSession.nextGoals ?? [], summary.nextPlan);
          currentSession.nextGoals = res.goals;
          currentSession.updatedAt = Date.now();
          void persistSession().then(() => {
            if (destroyed) return;
            renderGoals();
            syncGoalControls();
            renderSummarySection();
          });
          if (res.added > 0) showToast(`다음 연습 목표에 ${res.added}개를 담았어요.`);
        });
        const goals = normalizeGoals(currentSession?.nextGoals ?? []);
        const allIn = summary.nextPlan.every((p) => goals.some((g) => g.text === p.trim().slice(0, 100)));
        const full = goals.length >= MAX_GOALS;
        planBtn.disabled = allIn || full;
        let planNote = `현재 목표 ${goals.length}/${MAX_GOALS}`;
        if (allIn) planNote = "이미 다음 연습 목표에 담았어요.";
        else if (full) planNote = "다음 연습 목표가 가득 찼어요 (3/3).";
        summarySlot.append(
          header,
          h("p", { class: "report-ai-summary-text" }, summary.summary),
          h(
            "div",
            { class: "report-ai-summary-cols" },
            h(
              "div",
              null,
              h("h3", { class: "report-ai-summary-sub" }, "반복해서 보인 점"),
              h("ul", { class: "report-ai-list" }, summary.patterns.map((p) => h("li", null, p))),
            ),
            h(
              "div",
              null,
              h("h3", { class: "report-ai-summary-sub" }, "다음 연습 계획 제안"),
              h("ul", { class: "report-ai-list" }, summary.nextPlan.map((p) => h("li", null, p))),
            ),
          ),
          h(
            "div",
            { class: "ai-goals-row no-print" },
            planBtn,
            h("span", { class: "hint" }, planNote),
          ),
          h(
            "p",
            { class: "report-ai-summary-note" },
            "※ AI 요약은 참고용이며 평가·합격 예측이 아닙니다. 녹음과 공고 원문은 전송하지 않았어요.",
          ),
        );
        return;
      }

      // 요약 없음: 화면에서는 요청 UI, 인쇄물에는 표시하지 않는다.
      summarySlot.className = "report-ai-summary no-print";
      summarySlot.append(header);
      if (summaryLoading) {
        summarySlot.append(
          h(
            "div",
            { class: "ai-loading", role: "status", "aria-live": "polite" },
            h("span", { class: "spinner", "aria-hidden": "true" }),
            h("span", null, "AI 코치가 이번 연습을 요약하고 있어요… (최대 20초)"),
          ),
          h(
            "div",
            { class: "ai-actions" },
            h(
              "button",
              { type: "button", class: "btn btn-small btn-ghost", onclick: () => cancelSummaryRequest() },
              "요청 취소",
            ),
          ),
        );
        return;
      }
      const items = summaryItems();
      const crisis = hasCrisisMemo();
      if (crisis) {
        summarySlot.append(
          h(
            "div",
            { class: "crisis-box", role: "alert" },
            icon("alert", 20),
            h(
              "div",
              null,
              h("p", null, h("strong", null, "힘든 이야기가 담긴 메모가 있어 AI 요약을 보내지 않았어요.")),
              h("p", null, "가까운 어른·선생님과 이야기해 주세요. 이 메모는 연습 계획에 반영하지 않아요."),
            ),
          ),
        );
        return;
      }
      if (summaryError) {
        summarySlot.append(
          h("div", { class: "ai-error", role: "alert" }, summaryError),
        );
      }
      summarySlot.append(
        h(
          "p",
          { class: "hint" },
          "답변 메모가 있는 문항(최대 6,000자)을 바탕으로 이번 연습의 반복 패턴과 다음 연습 계획을 제안받아요. 점수·등급은 만들지 않아요.",
        ),
      );
      const key = loadApiKey().key;
      const offline = typeof navigator !== "undefined" && navigator.onLine === false;
      let reason: string | null = null;
      if (items.length === 0) reason = "메모가 있는 문항이 있어야 AI 요약을 받을 수 있어요.";
      else if (!key) reason = "AI 키를 설정하면 세션 요약을 받을 수 있어요.";
      else if (offline) reason = "오프라인 상태예요. 연결되면 세션 요약을 받을 수 있어요.";
      const askBtn = h(
        "button",
        {
          type: "button",
          class: "btn btn-secondary",
          id: "ai-summary-btn",
          disabled: reason !== null,
        },
        icon("sparkle", 18),
        "이번 연습 AI 요약 받기 (선택)",
      );
      askBtn.addEventListener("click", () => void requestSummary());
      summarySlot.append(askBtn);
      if (reason) {
        summarySlot.append(
          h(
            "p",
            { class: "hint ai-summary-reason" },
            reason,
            reason.startsWith("AI 키")
              ? [
                  " ",
                  (() => {
                    const btn = h(
                      "button",
                      { type: "button", class: "link-btn inline-link-btn", id: "summary-open-key-btn" },
                      "AI 키 설정",
                    );
                    btn.addEventListener("click", () =>
                      openApiKeyModal({
                        onClose: () => {
                          if (!destroyed) renderSummarySection();
                        },
                      }),
                    );
                    return btn;
                  })(),
                ]
              : null,
          ),
        );
      }
      summarySlot.append(
        h(
          "p",
          { class: "report-ai-summary-note" },
          "※ 동의하면 질문과 답변 메모만 Google Gemini로 전송하고, 녹음·공고 원문은 전송하지 않아요.",
        ),
      );
    }

    const printBtn = h(
      "button",
      { type: "button", class: "btn btn-primary", onclick: () => window.print() },
      icon("print", 18),
      "인쇄 / PDF 저장",
    );
    const deleteBtn = h(
      "button",
      { type: "button", class: "btn btn-ghost btn-danger-text", onclick: () => void removeSession() },
      icon("trash", 18),
      "기록 삭제",
    );

    async function removeSession(): Promise<void> {
      if (!currentSession) return;
      const ok = await openConfirm({
        title: "이 연습 기록을 삭제할까요?",
        message: "질문·답변 메모·피드백·목표와 연결된 녹음이 모두 삭제돼요. 되돌릴 수 없어요.",
        confirmLabel: "기록 삭제",
        cancelLabel: "취소",
        danger: true,
      });
      if (!ok || destroyed) return;
      const id = currentSession.id;
      try {
        await deleteSession(id);
      } catch {
        showToast("기록을 삭제하지 못했어요.");
        return;
      }
      const state = getState();
      if (state.activeSession && state.activeSession.id === id) {
        setState({ activeSession: null });
      }
      showToast("연습 기록을 삭제했어요.");
      navigate("/home");
    }

    const actions = h("div", { class: "page-head-actions no-print" }, printBtn, deleteBtn);

    const totals = h(
      "div",
      { class: "report-totals" },
      h("span", null, h("strong", null, "총 답변 시간"), ` 약 ${model.totalAnswerLabel}`),
      h("span", { "aria-hidden": "true" }, "·"),
      h("span", null, model.overtimeCount > 0 ? `시간 초과 ${model.overtimeCount}문항` : "시간 초과 없음"),
      h("span", { "aria-hidden": "true" }, "·"),
      h("span", null, `답한 문항 ${model.answeredCount}/${model.questionCount}`),
    );

    const paper = h(
      "article",
      { class: "report-paper print-area", "aria-labelledby": "report-title" },
      h(
        "header",
        { class: "report-header" },
        h("p", { class: "report-kicker" }, "MOCK INTERVIEW COACH · PRACTICE RECORD"),
        h("h2", { id: "report-title", class: "report-title" }, "모의 면접 연습 리포트"),
        h(
          "p",
          { class: "report-meta" },
          `${model.dateLabel} · ${model.interviewTypeLabel} · ${model.jobLabel} · ${model.questionCount}문항`,
        ),
        totals,
      ),
      h("h2", { class: "sr-only" }, "문항별 기록"),
      h("div", { class: "report-cards" }, model.questions.map((rq) => questionCard(rq))),
      h(
        "section",
        { class: "report-block", "aria-labelledby": "focus-title" },
        h("h2", { id: "focus-title", class: "report-section-title" }, "이번 연습에서 확인한 목표"),
        focusSlot,
      ),
      summarySlot,
      h(
        "section",
        { class: "report-goals-section", "aria-labelledby": "goals-title" },
        h("h2", { id: "goals-title", class: "report-section-title" }, "다음 연습 목표"),
        goalsSlot,
        h(
          "div",
          { class: "goal-add no-print" },
          h("label", { class: "label", for: "goal-input" }, "목표 직접 적기 (최대 3개)"),
          h("div", { class: "goal-add-row" }, goalInput, addGoalBtn),
          h("p", { class: "hint" }, "답변 메모 화면에서 AI 개선점을 담거나, AI 요약의 계획 제안을 담으면 'AI 제안' 배지가 붙어요."),
          goalError,
        ),
      ),
      h("p", { class: "report-disclaimer" }, `※ ${model.disclaimer}`),
    );

    root.replaceChildren(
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
            h("h1", { class: "page-title", tabindex: "-1" }, "연습 리포트"),
            h("p", { class: "page-sub" }, "질문·답변 메모·STAR 점검·다음 목표를 한 장으로 정리했어요. 인쇄하거나 PDF로 저장할 수 있어요."),
          ),
          actions,
        ),
      ),
      paper,
    );

    renderFocusSection();
    renderSummarySection();
    renderGoals();
    syncGoalControls();
  }

  async function load(): Promise<void> {
    const active = getState().activeSession;
    if (!sessionId && active && !active.completed) {
      root.replaceChildren(
        notFoundView("아직 연습이 끝나지 않았어요", "연습을 마치면 리포트가 만들어져요.", [
          h("a", { class: "btn btn-primary btn-pulse", href: "#/interview" }, "연습 이어서 하기"),
        ]),
      );
      return;
    }
    let session: PracticeSession | undefined;
    if (!sessionId || (active && active.id === sessionId)) {
      session = active ?? undefined;
    }
    if (!session && sessionId) {
      try {
        session = await getSession(sessionId);
      } catch {
        session = undefined;
      }
    }
    if (destroyed) return;
    if (!session || !session.completed) {
      root.replaceChildren(
        notFoundView("연습 기록을 찾을 수 없어요", "삭제되었거나 이 기기에 없는 기록이에요.", [
          h("a", { class: "btn btn-primary btn-pulse", href: "#/home" }, "홈으로 가기"),
          h("a", { class: "btn btn-secondary", href: "#/setup" }, "새 면접 연습"),
        ]),
      );
      return;
    }
    renderSession(session);
  }

  void load();

  return {
    el: root,
    destroy: () => {
      destroyed = true;
      currentSession = null;
    },
  };
}
