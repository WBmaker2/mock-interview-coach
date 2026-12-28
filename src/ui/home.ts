import { INTERVIEW_TYPE_LABELS } from "../data/keywords";
import { setState } from "../app/store";
import { totalAnswerSec } from "../domain/report";
import { formatDuration, formatShortDate } from "../domain/text";
import type { PracticeSession } from "../domain/types";
import {
  deleteSession,
  listCompletedSessions,
  listDrafts,
} from "../storage/idb";
import { h, showToast } from "./dom";
import { icon } from "./icon";
import { openConfirm } from "./modal";
import { openClassGuide } from "./guide";
import { navigate } from "../app/router";
import type { ViewResult } from "./view-types";

const STEPS = [
  { n: "01", title: "질문 고르기", body: "면접 유형·관심 직업·역량을 고르면 규칙 기반으로 질문 세트를 만들어요." },
  { n: "02", title: "실전처럼 답하기", body: "준비 시간 뒤 타이머가 흐르면 실제 면접처럼 답해요. 60초가 지나도 계속 말해도 괜찮아요." },
  { n: "03", title: "STAR로 돌아보기", body: "답변 메모를 쓰고 상황·과제·행동·결과를 스스로 점검해요. 점수는 매기지 않아요." },
  { n: "04", title: "목표 정하고 리포트", body: "다음 연습 목표를 정하고 A4 리포트로 정리해요. 인쇄하거나 PDF로 저장할 수 있어요." },
];

function recentItem(session: PracticeSession): HTMLElement {
  const total = totalAnswerSec(session.runs);
  const job = session.config.job.trim() || "지원 분야";
  return h(
    "li",
    { class: "recent-item" },
    h(
      "div",
      { class: "recent-main" },
      h("span", { class: "recent-date" }, formatShortDate(session.createdAt)),
      h("span", { class: "recent-type" }, INTERVIEW_TYPE_LABELS[session.config.interviewType] ?? "면접 연습"),
      h("span", { class: "recent-dot", "aria-hidden": "true" }, "·"),
      h("span", { class: "recent-job" }, job),
      h("span", { class: "recent-dot", "aria-hidden": "true" }, "·"),
      h("span", null, `${session.questions.length}문항`),
      h("span", { class: "recent-total muted" }, `총 ${formatDuration(total)}`),
    ),
    h(
      "a",
      { class: "btn btn-small btn-ghost", href: `#/report/${encodeURIComponent(session.id)}`, "aria-label": `${formatShortDate(session.createdAt)} ${job} 연습 기록 보기` },
      "보기",
    ),
  );
}

export function renderHome(): ViewResult {
  let destroyed = false;
  const recentList = h("ul", { class: "recent-list" });
  const recentEmpty = h(
    "p",
    { class: "empty-note", hidden: true },
    "아직 연습 기록이 없어요. 첫 면접 연습을 시작해 보세요.",
  );
  const draftSlot = h("div", { class: "draft-slot" });
  const recentError = h("p", { class: "notice notice-warn", hidden: true });

  const hero = h(
    "section",
    { class: "hero", "aria-labelledby": "home-title" },
    h(
      "div",
      { class: "hero-copy" },
      h("p", { class: "eyebrow" }, "진로·직업 면접 연습"),
      h("h1", { id: "home-title", class: "hero-title" }, "모의 면접 코치"),
      h("p", { class: "hero-lead" }, "면접 연습은 평가가 아니에요."),
      h(
        "p",
        { class: "hero-sub" },
        "질문 → 60초 답변 → STAR 점검 → 다음 목표. 관심 직업과 면접 유형에 맞는 예상 질문으로 혼자서도, 짝과 함께서도 연습해요.",
      ),
      h(
        "div",
        { class: "hero-actions" },
        h(
          "a",
          { class: "btn btn-primary btn-large btn-pulse", href: "#/setup" },
          "새 면접 연습 시작",
          icon("arrow-right", 18),
        ),
        h("a", { class: "btn btn-secondary", href: "#/bank" }, "질문 은행 둘러보기"),
      ),
    ),
    h(
      "div",
      { class: "hero-card", "aria-hidden": "true" },
      h(
        "div",
        { class: "hero-card-top" },
        h("span", { class: "badge badge-cat badge-motivation" }, "지원 동기·직무"),
        h("span", { class: "hero-card-num" }, "Q 1 / 8"),
      ),
      h("p", { class: "hero-q" }, "간호사에 지원한 이유는 무엇인가요?"),
      h("div", { class: "hero-timer" }, h("span", { class: "hero-timer-num" }, "00:43"), h("span", null, "답변 시간")),
      h("div", { class: "hero-meter" }, h("span", { class: "hero-meter-fill" })),
      h(
        "div",
        { class: "hero-stars" },
        h("span", { class: "star-badge is-on" }, "S 상황 ☑"),
        h("span", { class: "star-badge is-on" }, "T 과제 ☑"),
        h("span", { class: "star-badge is-on" }, "A 행동 ☑"),
        h("span", { class: "star-badge is-off" }, "R 결과 ☐"),
      ),
    ),
  );

  const facts = h(
    "ul",
    { class: "fact-row", "aria-label": "앱 주요 특징" },
    h("li", null, icon("book", 18), h("span", null, h("strong", null, "261문항"), " 질문 은행")),
    h("li", null, icon("shield", 18), h("span", null, h("strong", null, "오프라인"), "에서도 전체 동작")),
    h("li", null, icon("lock", 18), h("span", null, h("strong", null, "기기에만"), " 저장")),
    h("li", null, icon("sparkle", 18), h("span", null, h("strong", null, "AI 피드백"), "은 선택")),
  );

  const quickLinks = h(
    "div",
    { class: "quick-links" },
    h("a", { class: "quick-link", href: "#/cards" }, icon("print", 20), h("span", null, "질문 카드 인쇄")),
    h(
      "button",
      { type: "button", class: "quick-link", onclick: () => openClassGuide() },
      icon("users", 20),
      h("span", null, "수업 가이드 (30분)"),
    ),
    h("a", { class: "quick-link", href: "#/settings" }, icon("settings", 20), h("span", null, "설정·API 키")),
  );

  const el = h(
    "div",
    { class: "home" },
    hero,
    facts,
    draftSlot,
    h(
      "section",
      { class: "section recent-section", "aria-labelledby": "recent-title" },
      h("div", { class: "section-head" }, h("h2", { id: "recent-title" }, "최근 연습"), h("span", { class: "muted small" }, "최대 10개 표시")),
      recentError,
      recentList,
      recentEmpty,
      h("p", { class: "hint" }, "※ 기록은 이 기기에만 저장돼요. 서버로 보내지 않아요."),
    ),
    quickLinks,
    h(
      "section",
      { class: "section how-section", "aria-labelledby": "how-title" },
      h("h2", { id: "how-title" }, "이렇게 연습해요"),
      h(
        "ol",
        { class: "how-grid" },
        STEPS.map((s) =>
          h(
            "li",
            { class: "how-card" },
            h("span", { class: "how-num" }, s.n),
            h("h3", null, s.title),
            h("p", null, s.body),
          ),
        ),
      ),
    ),
  );

  async function loadData(): Promise<void> {
    let completed: PracticeSession[] = [];
    let drafts: PracticeSession[] = [];
    try {
      [completed, drafts] = await Promise.all([listCompletedSessions(), listDrafts()]);
    } catch {
      recentError.hidden = false;
      recentError.textContent = "최근 기록을 불러오지 못했어요. 이 브라우저에서는 기록 저장소를 쓸 수 없어요.";
      return;
    }
    if (destroyed) return;

    // 최근 완료 연습 (최대 10개)
    completed.slice(0, 10).forEach((s) => recentList.appendChild(recentItem(s)));
    recentEmpty.hidden = completed.length > 0;

    // 이어서 할 초안 배너
    const draft = drafts[0];
    if (draft) {
      const answered = draft.runs.filter((r) => r.answered).length;
      const job = draft.config.job.trim() || "지원 분야";
      const resumeBtn = h(
        "button",
        { type: "button", class: "btn btn-primary btn-pulse" },
        "이어서 하기",
      );
      resumeBtn.addEventListener("click", () => {
        setState({ activeSession: draft });
        navigate("/interview");
      });
      const discardBtn = h("button", { type: "button", class: "btn btn-ghost btn-small" }, "지우기");
      discardBtn.addEventListener("click", async () => {
        const ok = await openConfirm({
          title: "작성 중이던 연습을 지울까요?",
          message: "이 연습에서 답한 내용과 녹음이 모두 삭제돼요. 되돌릴 수 없어요.",
          confirmLabel: "연습 지우기",
          cancelLabel: "취소",
          danger: true,
        });
        if (!ok) return;
        try {
          await deleteSession(draft.id);
        } catch {
          // 무시
        }
        draftSlot.replaceChildren();
        showToast("작성 중이던 연습을 지웠어요.");
      });
      draftSlot.replaceChildren(
        h(
          "div",
          { class: "resume-banner", role: "region", "aria-label": "작성 중이던 연습" },
          h(
            "div",
            { class: "resume-text" },
            h("strong", null, "작성 중이던 연습이 있어요"),
            h("span", null, `${INTERVIEW_TYPE_LABELS[draft.config.interviewType] ?? "면접 연습"} · ${job} · ${answered}/${draft.runs.length}문항 진행`),
          ),
          h("div", { class: "resume-actions" }, resumeBtn, discardBtn),
        ),
      );
    }
  }

  void loadData();

  // draftSlot은 실제 배너 자리로 사용한다.
  return {
    el,
    destroy: () => {
      destroyed = true;
    },
  };
}
