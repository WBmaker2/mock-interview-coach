import { navigate } from "../app/router";
import { addManualGoal } from "../app/session-service";
import { getState, setState } from "../app/store";
import {
  MAX_GOALS,
  buildReport,
  normalizeGoals,
} from "../domain/report";
import type { PracticeSession, ReportModel, ReportQuestion } from "../domain/types";
import {
  deleteSession,
  getSession,
  putSession,
} from "../storage/idb";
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
        goalsSlot.append(
          h("p", { class: "report-empty only-print" }, "아직 정한 목표가 없어요."),
        );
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
        goalError.textContent = res.full
          ? "목표는 최대 3개까지 담을 수 있어요."
          : "이미 담긴 목표예요.";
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

    const actions = h(
      "div",
      { class: "page-head-actions no-print" },
      printBtn,
      deleteBtn,
    );

    const totals = h(
      "div",
      { class: "report-totals" },
      h("span", null, h("strong", null, "총 답변 시간"), ` 약 ${model.totalAnswerLabel}`),
      h("span", { "aria-hidden": "true" }, "·"),
      h(
        "span",
        null,
        model.overtimeCount > 0 ? `시간 초과 ${model.overtimeCount}문항` : "시간 초과 없음",
      ),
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
        { class: "report-goals-section", "aria-labelledby": "goals-title" },
        h("h2", { id: "goals-title", class: "report-section-title" }, "다음 연습 목표"),
        goalsSlot,
        h(
          "div",
          { class: "goal-add no-print" },
          h("label", { class: "label", for: "goal-input" }, "목표 직접 적기 (최대 3개)"),
          h("div", { class: "goal-add-row" }, goalInput, addGoalBtn),
          h("p", { class: "hint" }, "답변 메모 화면에서 AI 개선점을 담으면 'AI 제안' 배지가 붙어요."),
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
    },
  };
}
