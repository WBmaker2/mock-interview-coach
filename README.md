# 모의 면접 코치 (Mock Interview Coach)

> 면접 연습은 평가가 아니에요. 질문 → 60초 답변 → STAR 점검 → 다음 목표.

관심 직업·면접 유형·공개 공고를 바탕으로 예상 질문 세트를 만들고, 준비·답변 타이머, 답변 메모, STAR 자기점검, 선택적 AI 피드백, A4 연습 리포트까지 한 번의 연습 루프로 정리하는 정적 웹 앱(PWA)입니다. 중·고등학생, 특성화고·취업 준비 학생, 진로·직업·대입 면접을 지도하는 교사를 위한 도구입니다.

- 설계 문서: `docs/design/mock-interview-coach.md`
- 질문 은행 가이드: `docs/QUESTION_GUIDE.md`
- 업데이트 내역: `docs/UPDATELOG.md`

## 핵심 원칙

1. **연습이지 평가가 아닙니다.** 점수·등급·순위·합격 예측을 만들지 않습니다.
2. **답변을 대신 써 주지 않습니다.** AI는 학생이 쓴 메모를 바탕으로 강점·개선점·추가 질문만 제안합니다.
3. **AI 없이도 완전 동작.** 질문 생성은 규칙 기반이며, AI는 선택적 피드백(BYOK Gemini)에만 씁니다.
4. **부적절한 질문을 만들지 않습니다.** 나이·결혼·종교·가족·출신·외모·장애·병력 등 차별 소지 질문은 패턴 검사로 차단합니다.
5. **개인정보·음성 최소화.** 이름·학교·연락처를 받지 않고, 녹음은 기기 안에만 임시 저장하며 AI·리포트로 보내지 않습니다.

## 주요 기능

- **질문 은행 140문항**: 공통 80문항(분류별 20) + 직무군 60문항(12개 직무군 × 5)
- **규칙 기반 질문 세트**: 면접 유형 5종, 직업·역량·공개 공고 키워드 반영, 5/8/10문항 분류 균형, 시드 고정·`다른 질문 조합`
- **질문 세트 편집**: 같은 분류 후보 5개 중 교체, 질문 은행에서 추가, 순서 변경, 삭제(최소 3문항)
- **면접 진행**: 모의 면접관/혼자 연습 모드, 준비 시간(0/15/30초), 답변 타이머(30~180초), 시간 초과 기록, 질문 읽어주기(TTS)·종료 차임(선택), 화면 켜짐 유지(지원 시)
- **답변 정리**: 답변 메모(1,000자), STAR 4요소 체크, 한 줄 자기 리뷰(80자), 규칙 기반 `확인해 볼 점`
- **선택 녹음(기기 전용)**: 켰을 때만 마이크 권한 요청, 답변 구간만 녹음, 다시 듣기·삭제, 세션 저장 시 기본 삭제, 24시간 자동 정리
- **선택 AI 피드백(BYOK Gemini)**: 동의 모달 후 현재 질문·직업·역량·메모·STAR만 전송, 고정 스키마·금지 표현 검증, 20초 타임아웃·취소, 오류 한국어 안내, 위기 표현 시 안내 후 중단
- **연습 리포트**: A4 1~2장 인쇄(PDF 저장), 흑백 가독성, 메모 120자 발췌, 다음 연습 목표(`AI 제안` 배지)
- **기록**: 최대 20개 보관(초과 시 정리 확인), 최근 10개 홈 표시, 초안 자동 저장·복구, 기록 삭제(2차 확인)
- **수업 도구**: 질문 카드 인쇄(A5 2장/A4·A4 1장/A4, 답변 메모 칸 선택), 30분 수업 가이드
- **설정**: 테마, 글자 크기, 모션 줄이기, 읽기·소리, 녹음, 전체 기록 삭제, 면책·개인정보 안내
- **PWA**: 오프라인에서도 질문 생성·타이머·메모·STAR·리포트·질문 카드 인쇄 동작

## 기술 스택

- Vite + TypeScript, Vanilla TS + CSS (외부 UI 프레임워크·폰트·CDN·분석 도구 없음)
- 타이머: `Date.now()` + `endsAt` 순수 도메인 함수(250ms 틱)
- TTS: Web Speech API(기기 음성, 선택) / 차임: Web Audio API 오실레이터
- 녹음: MediaRecorder + IndexedDB Blob(기기 전용) / 저장: IndexedDB + Web Storage
- AI: Google Gemini `generateContent` 직접 호출(BYOK), 응답 JSON 검증
- PWA: vite-plugin-pwa(Workbox) / 테스트: Vitest + Playwright

## 실행 방법

```bash
npm install
npm run dev            # 개발 서버 (http://localhost:5173)
npm run build          # 타입 검사 + 프로덕션 빌드
npm run preview        # 빌드 결과 미리보기 (http://127.0.0.1:4325)
npm run validate:questions   # 질문 은행 검증
npm test               # 단위 테스트 (Vitest)
npm run test:e2e       # 빌드 + E2E 테스트 (Playwright, Chromium)
npm run check:budget   # 첫 화면 gzip 예산·CSP 점검
npm run verify         # 질문 검증 + 단위 테스트 + 빌드 + 예산 점검
```

E2E 테스트를 처음 실행할 때 Playwright Chromium이 없다면 `npx playwright install chromium`을 실행하세요.

## 폴더 구조

```
mock-interview-coach/
├── index.html
├── public/
│   ├── icons/ (icon.svg, icon-192.png, icon-512.png)
│   └── manifest.webmanifest
├── src/
│   ├── main.ts
│   ├── app/        store.ts, router.ts, session-service.ts
│   ├── domain/     types.ts, questions.ts, generator.ts, timer.ts,
│   │               feedback-heuristics.ts, ai-feedback.ts, report.ts, text.ts
│   ├── data/       questions.json(140문항), keywords.ts, forbidden-questions.ts
│   ├── ai/         gemini.ts, prompt.ts, api-key.ts
│   ├── media/      speech.ts, chime.ts, recorder.ts
│   ├── storage/    idb.ts, local.ts
│   ├── ui/         home, setup-form, question-set, interview-view, report,
│   │               question-bank, question-cards-print, settings, guide,
│   │               updatelog, modal, dom, icon, common
│   └── styles/     main.css, print.css
├── scripts/        validate-questions.mjs, check-budget.mjs, generate-icons.mjs
├── tests/
│   ├── unit/       9개 테스트 파일 (132개)
│   └── e2e/        mock-interview.spec.ts, advanced.spec.ts, quality.spec.ts, helpers.ts (19개)
└── docs/
    ├── design/mock-interview-coach.md
    ├── QUESTION_GUIDE.md
    └── UPDATELOG.md
```

## 개인정보·AI 안내

- 연습 기록·설정은 브라우저 기기(IndexedDB·Web Storage)에만 저장되며 서버로 전송되지 않습니다.
- 공고 붙여넣기는 공개 정보만 사용하도록 안내하며, 이메일·전화번호가 감지되면 질문에 반영하지 않습니다. 공고 원문은 질문 생성에만 로컬 사용하고 세션·리포트·AI 요청에 담지 않습니다.
- AI 피드백은 사용자가 직접 입력한 Gemini API 키로만 동작합니다. 전송 전 확인 모달에서 동의해야 하며, 보내는 내용은 현재 질문·면접 유형·직업·역량·답변 메모·STAR 체크뿐입니다. 녹음과 공고 원문은 전송하지 않습니다.
- 위기(자해·폭력·학대 등) 표현이 감지되면 AI 피드백을 멈추고 가까운 어른·선생님과 이야기하도록 안내합니다. 이 앱은 상담·치료를 대신하지 않습니다.

## 배포

- 정적 빌드를 GitHub Pages에 배포합니다(`.github/workflows/deploy.yml`). `main` 브랜치에 푸시하면 질문 검증 → 단위 테스트 → 빌드 → Pages 배포가 자동으로 실행됩니다.
- 저장소: https://github.com/WBmaker2/mock-interview-coach
- 배포 주소: https://wbmaker2.github.io/mock-interview-coach/

## 알려진 한계 및 출시 전 확인

- 질문 은행 140문항의 **교사·진로 전문가 2인 검수는 아직 완료되지 않았습니다.** `docs/QUESTION_GUIDE.md`의 검수 기록을 실제 검수 결과로 채워 주세요.
- 실제 기기(iOS Safari·Android Chrome)에서 마이크 권한·녹음·삭제, 한국어 TTS 음성 유무, PWA 오프라인 동작을 확인해 주세요.
- 실제 Gemini 키로 짧은 테스트 메모의 피드백 품질·JSON 준수·응답 시간을 확인해 주세요.
- Phase 5 확장(AI 맞춤 질문 제안, 세션 전체 AI 요약, STAR 구조화 메모, 직무 팩 확장, 영어 면접 팩, 짝 면접관 모드, JSON 내보내기/가져오기 등)은 구현 범위에 포함되지 않았습니다.
