import { h } from "./dom";
import { openModal } from "./modal";

/** 수업 가이드 모달 — 30분 수업 흐름과 교사 안내 */
export function openClassGuide(): void {
  const steps: { time: string; title: string; body: string }[] = [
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
  ];

  const content = h(
    "div",
    { class: "guide" },
    h(
      "ol",
      { class: "guide-steps" },
      steps.map((s) =>
        h(
          "li",
          { class: "guide-step" },
          h("span", { class: "guide-time" }, s.time),
          h("strong", null, s.title),
          h("p", null, s.body),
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
        h("li", null, "공용 기기에서는 설정에서 '녹음 기능 켜기'를 끄고, 사용 후 '전체 기록 삭제'로 정리하도록 안내해 주세요."),
        h("li", null, "질문 은행은 일반적인 연습용 질문이며 실제 면접 질문을 예측하지 않습니다. 최신 모집 요강은 공식 자료를 확인하세요."),
      ),
    ),
  );

  openModal({ title: "수업 가이드 · 30분 면접 연습", content, size: "md" });
}
