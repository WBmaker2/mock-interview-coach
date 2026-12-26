import { h } from "./dom";
import { openModal } from "./modal";

type GuideStep = { time: string; title: string; body: string };
type LessonMode = { id: string; label: string; total: string; steps: GuideStep[] };

const LESSON_MODES: LessonMode[] = [
  {
    id: "30",
    label: "30분 수업",
    total: "30분",
    steps: [
      {
        time: "0~5분",
        title: "질문 만들기",
        body: "각자 면접 유형·관심 직업·역량을 고르고 5문항 세트를 만듭니다. 종이로 진행할 때는 교사가 질문 카드를 인쇄해 나눠 주거나 프로젝터에 모의 면접관 모드를 띄웁니다.",
      },
      {
        time: "5~20분",
        title: "모의 면접",
        body: "짝과 면접관·지원자 역할을 번갈아 하며 답변 시간(기본 60초)에 맞춰 말합니다. 모의 면접관 모드의 질문 읽어주기(TTS)와 종료 차임은 선택이며, 소리 없이 화면 표시만으로도 진행할 수 있습니다.",
      },
      {
        time: "20~25분",
        title: "STAR 점검",
        body: "답변 메모를 쓰고 상황(S)·과제(T)·행동(A)·결과(R) 중 말한 항목을 스스로 체크합니다. 화면의 '확인해 볼 점'은 점수가 아닌 참고 문장입니다.",
      },
      {
        time: "25~30분",
        title: "짝 피드백",
        body: "짝에게 잘한 점 1가지와 더해 볼 점 1가지를 말로 나눕니다. 점수·등급·순위는 매기지 않습니다. 원하면 '다음 연습 목표'를 한 줄 적고 마무리합니다.",
      },
    ],
  },
  {
    id: "50",
    label: "50분 블록",
    total: "50분",
    steps: [
      {
        time: "0~7분",
        title: "질문 만들기",
        body: "면접 유형·직업·역량을 고르고 질문 세트(5~8문항)를 만듭니다. 공개 공고를 붙여넣거나, 원하면 AI 맞춤 질문 후보를 확인·편집해 더합니다.",
      },
      {
        time: "7~12분",
        title: "면접관 준비",
        body: "짝 면접관 모드나 질문 카드로 역할을 나눕니다. 면접관은 질문을 소리 내어 읽고 시간을 재며, 지원자는 답변을 연습합니다.",
      },
      {
        time: "12~30분",
        title: "모의 면접 (2라운드)",
        body: "1라운드 8분, 역할을 바꿔 2라운드 8분을 진행합니다. 답변 시간은 60초, 시간이 끝나도 계속 말해도 괜찮다는 점을 안내합니다.",
      },
      {
        time: "30~40분",
        title: "STAR 점검·자기 리뷰",
        body: "답변 메모를 쓰거나 STAR 4칸으로 나눠 정리하고, 해당하는 STAR 요소를 직접 체크합니다. 다음엔 이렇게 말해 볼래요를 한 줄 적습니다.",
      },
      {
        time: "40~50분",
        title: "리포트·관찰 포인트 나눔",
        body: "리포트를 인쇄하거나 화면으로 보며 짝과 관찰 포인트(구조·구체성·경청)를 말로 나눕니다. 점수·등급은 매기지 않습니다.",
      },
    ],
  },
  {
    id: "double",
    label: "2차시 연속 수업",
    total: "2차시(100분)",
    steps: [
      {
        time: "1차시 0~10분",
        title: "질문 세트 만들기",
        body: "면접 유형·관심 직업·역량을 고르고 질문 세트를 만듭니다. 필요하면 질문 카드 인쇄나 AI 맞춤 질문 후보를 활용합니다.",
      },
      {
        time: "1차시 10~45분",
        title: "모의 면접 라운드",
        body: "짝과 면접관·지원자 역할을 번갈아 하며 60초 타이머로 답합니다. 시간 초과 기록과 STAR 힌트를 확인합니다.",
      },
      {
        time: "1차시 45~50분",
        title: "1차 연습 저장",
        body: "답변 메모·STAR 자기점검을 남기고 리포트를 저장합니다. 다음 연습 목표를 1~2개 정해 둡니다.",
      },
      {
        time: "2차시 0~10분",
        title: "지난 목표 이어받기",
        body: "설정 화면에서 지난 연습 목표를 이어받아 이번 연습에서 확인할 목표를 고릅니다. AI 세션 요약이 있으면 반복 패턴을 함께 봅니다.",
      },
      {
        time: "2차시 10~40분",
        title: "두 번째 모의 면접",
        body: "같은 직업·유형으로 새 질문 조합을 만들어 다시 연습합니다. 지난번보다 결과·수치를 한 문장 더 넣어 말해 봅니다.",
      },
      {
        time: "2차시 40~50분",
        title: "성장 돌아보기·공유",
        body: "두 리포트를 나란히 보며 목표를 스스로 '했어요 / 더 연습할래요'로 점검하고, 짝에게 달라진 점을 말해 줍니다.",
      },
    ],
  },
];

const OBSERVATION_POINTS: { title: string; body: string }[] = [
  {
    title: "구조",
    body: "질문에 맞는 첫 문장으로 시작하고, 상황·과제·행동·결과가 순서대로 드러나는가?",
  },
  {
    title: "구체성",
    body: "내가 직접 한 행동과 결과(숫자·변화)가 구체적으로 담겨 있는가?",
  },
  {
    title: "경청",
    body: "질문을 끝까지 듣고, 확인하거나 되묻는 태도가 보이는가?",
  },
];

/** 수업 가이드 모달 — 30분·50분·2차시 흐름, 관찰 포인트, 교사 안내 */
export function openClassGuide(): void {
  let modeId = "30";
  const stepsSlot = h("div", { class: "guide-steps-slot", id: "guide-steps-slot", "aria-live": "polite" });
  const tabs = h("div", { class: "seg-tabs guide-tabs", role: "group", "aria-label": "수업 시간 구성" });

  function renderSteps(): void {
    const mode = LESSON_MODES.find((m) => m.id === modeId) ?? LESSON_MODES[0];
    tabs.replaceChildren(
      ...LESSON_MODES.map((m) => {
        const btn = h(
          "button",
          {
            type: "button",
            class: `seg-btn guide-tab ${m.id === modeId ? "is-active" : ""}`,
            "aria-pressed": String(m.id === modeId),
            "data-mode": m.id,
          },
          m.label,
        );
        btn.addEventListener("click", () => {
          modeId = m.id;
          renderSteps();
          tabs.querySelector<HTMLButtonElement>(`[data-mode="${m.id}"]`)?.focus();
        });
        return btn;
      }),
    );
    stepsSlot.replaceChildren(
      h("p", { class: "guide-total muted small" }, `${mode.label} · 총 ${mode.total} 흐름`),
      h(
        "ol",
        { class: "guide-steps" },
        mode.steps.map((s) =>
          h(
            "li",
            { class: "guide-step" },
            h("span", { class: "guide-time" }, s.time),
            h("strong", null, s.title),
            h("p", null, s.body),
          ),
        ),
      ),
    );
  }

  const content = h(
    "div",
    { class: "guide" },
    tabs,
    stepsSlot,
    h(
      "section",
      { class: "guide-notes guide-rubric", "aria-labelledby": "guide-rubric-title" },
      h("h3", { id: "guide-rubric-title" }, "관찰 포인트 (점수 아님)"),
      h(
        "p",
        { class: "hint" },
        "짝 피드백 시간에 아래 관찰 포인트를 말로 나눠 보세요. 점수·등급·순위는 매기지 않고, 잘한 점 1가지와 더해 볼 점 1가지만 이야기합니다.",
      ),
      h(
        "ul",
        { class: "rubric-list" },
        OBSERVATION_POINTS.map((p) =>
          h("li", null, h("strong", null, `${p.title}: `), p.body),
        ),
      ),
    ),
    h(
      "section",
      { class: "guide-notes" },
      h("h3", null, "선생님께"),
      h(
        "ul",
        null,
        h("li", null, "학생의 연습 기록과 녹음은 서버로 전송되지 않고 학생 기기에만 저장됩니다. 교사는 학생 기록·녹음을 원격에서 볼 수 없습니다."),
        h("li", null, "연습 기록은 평가 자료가 아닙니다. 학생이 원할 때만 리포트를 인쇄해 진로 포트폴리오나 제출 자료로 활용합니다."),
        h("li", null, "공고를 붙여넣을 때는 공개된 채용 공고·모집 요강만 사용하고 이름·연락처 등 개인정보는 지우도록 안내해 주세요."),
        h("li", null, "공용 기기에서는 설정의 '수업용 공용 기기 프리셋'을 적용하거나, 사용 후 '전체 기록 삭제'로 정리하도록 안내해 주세요."),
        h("li", null, "질문 은행은 일반적인 연습용 질문이며 실제 면접 질문을 예측하지 않습니다. 최신 모집 요강은 공식 자료를 확인하세요."),
      ),
    ),
  );

  renderSteps();
  openModal({ title: "수업 가이드 · 면접 연습 진행", content, size: "md" });
}
