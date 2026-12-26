# 모의 면접 코치 (Mock Interview Coach)

> 면접 연습은 평가가 아니에요. 질문 → 60초 답변 → STAR 점검 → 다음 목표.

관심 직업·면접 유형·공개 공고를 바탕으로 예상 질문 세트를 만들고, 준비·답변 타이머, 답변 메모, STAR 자기점검, 선택적 AI 피드백·세션 요약, A4 연습 리포트까지 한 번의 연습 루프로 정리하는 정적 웹 앱(PWA)입니다. 중·고등학생, 특성화고·취업 준비 학생, 진로·직업·대입 면접을 지도하는 교사를 위한 도구입니다.

- 설계 문서: `docs/design/mock-interview-coach.md`
- v2 구현 계획·결과: `docs/IMPLEMENTATION_PLAN_V2.md`
- 질문 은행·질문 팩 가이드: `docs/QUESTION_GUIDE.md`
- 업데이트 내역: `docs/UPDATELOG.md`

## 핵심 원칙

1. **연습이지 평가가 아닙니다.** 점수·등급·순위·합격 예측을 만들지 않습니다.
2. **답변을 대신 써 주지 않습니다.** AI는 학생이 쓴 메모를 바탕으로 강점·개선점·추가 질문만 제안합니다.
3. **AI 없이도 완전 동작.** 질문 생성은 규칙 기반이며, AI는 선택 기능(문항 피드백·세션 요약·맞춤 질문 제안)에만 씁니다.
4. **부적절한 질문을 만들지 않습니다.** 나이·결혼·종교·가족·출신·외모·장애·병력 등 차별 소지 질문은 패턴 검사로 차단합니다.
5. **개인정보·음성 최소화.** 이름·학교·연락처를 받지 않고, 녹음은 기기 안에만 임시 저장하며 AI·리포트로 보내지 않습니다.

## 주요 기능 (v1.1)

### 질문·면접 연습
- **질문 261문항**: 질문 은행 224문항(공통 80 + 직무군 12×12=144) + 질문 팩 37문항(특성화고 5팩: 용접·조리·미용·전기·자동차 정비, 대입 3팩: 학생부 기반·상황 면접·전공 심층)
- **규칙 기반 질문 세트**: 면접 유형 5종, 직업·직무군·질문 팩 매칭, 역량 태그(최대 3개), 공개 공고 키워드 질문 0~2개, 5/8/10문항 분류 균형, 시드 고정·`다른 질문 조합`
- **질문 세트 편집**: 같은 분류 후보 5개 중 교체, 질문 은행·질문 팩에서 추가, 순서 변경, 삭제(최소 3문항), `이 세트 질문 카드 인쇄` 바로가기
- **면접 진행**: 모의 면접관/혼자 연습 모드, 준비 시간(0/15/30초), 답변 타이머(30~180초), 시간 초과 기록, TTS·종료 차임(선택), 30초·10초 남음 마커, Enter 단축키(준비 건너뛰기/답변 마치기), 종료 진동(지원 시), 화면 켜짐 유지(지원 시)
- **짝 면접관 모드**: 면접관 인계 → 면접관 화면(질문·타이머만, 녹음·메모·평가표 없음) → 지원자 인계 → 답변 정리
- **답변 정리**: 답변 메모(1,000자), STAR 4칸 구조화 메모(선택), STAR 자기점검, 한 줄 자기 리뷰(80자), 규칙 기반 `확인해 볼 점`
- **안전 장치**: 메모 연락처 감지 경고, 위기 표현 1차 로컬 감지 시 AI 요청 차단 + 위기 안내(목표·요약에 반영 금지)

### 선택 기능 (BYOK Gemini)
- **상단 `AI 키` 버튼 → 오버레이 팝업**: Google AI Studio 발급 링크(새 탭), 키 입력·저장·삭제, 연결 테스트(입력한 키 또는 저장된 키로 바로 확인), `이 기기에 키 저장`, `공용 PC예요 — 키를 저장하지 않아요`(저장소에 쓰지 않고 메모리에서만 사용)
- **문항별 AI 피드백**: 동의 모달 후 현재 질문·직업·역량·메모·STAR만 전송, 고정 스키마·금지 표현 검증, JSON 오류 1회 재요청, 20초 타임아웃·취소, 오류 한국어 안내, `safety: concern` 위기 안내, 개선점을 다음 목표로 담기
- **세션 전체 AI 요약**: 메모가 있는 문항(최대 6,000자)만 동의 후 전송, 요약·반복 패턴·다음 연습 계획 제안(점수 없음), 계획을 다음 목표로 담기
- **AI 맞춤 질문 제안**: 공개 공고에서 질문 후보 1~2개 제안 → 금지 패턴·평가 표현 후보 제외 → 학생이 체크·편집해 추가한 문항만 세트에 반영
- **AI 모델 선택**: Flash(기본)·Flash-Lite·Pro 프리셋 또는 직접 입력, 404는 모델 오류로 별도 안내

### 리포트·기록·교실 도구
- **연습 리포트**: 질문·답변 시간·STAR·메모(인쇄 시 120자 발췌)·자기 리뷰·AI 피드백, `이번 연습에서 확인한 목표` 자기체크(`했어요`/`더 연습할래요`), `다음 연습 목표`, `AI 코칭 요약`, A4 1~2장 인쇄(PDF 저장), 흑백 가독성
- **지난 목표 이어받기**: 설정 화면에서 지난 연습 목표를 골라 이번 연습의 확인 목표로 사용
- **기록 관리**: 최대 20개 보관(초과 시 정리 확인), 최근 10개 홈 표시, 초안 자동 저장·복구, JSON 내보내기/가져오기(키·녹음·초안·공고 원문 제외, 형식·버전 검증·중복 id 건너뜀·20개 상한)
- **선택 녹음(기기 전용)**: 켰을 때만 마이크 권한 요청, 답변 구간만 녹음, 다시 듣기·삭제, 세션 저장 시 기본 삭제, 24시간 자동 정리
- **질문 은행**: 261문항 검색·분류·직무군·질문 팩 필터, 교사 제작 질문 팩 JSON 양식 내려받기·가져오기(검증)·내보내기·삭제
- **질문 카드 인쇄**: A5 카드(A4 2장)·A4 카드(A4 1장)·`질문 뽑기 카드 상자`(A4 8장 접이식), 답변 메모 칸 선택
- **수업 가이드**: 30분·50분·2차시 연속 수업 흐름, 점수 없는 관찰 포인트(구조·구체성·경청)
- **공용 기기 프리셋**: 녹음 끄기·저장 시 즉시 삭제·기기에 저장된 AI 키 삭제
- **PWA**: 오프라인 동작, 새 버전은 하단 배너에서 `새로고침`을 눌러야 활성화(연습 중 자동 새로고침 방지)

## 기술 스택

- Vite + TypeScript, Vanilla TS + CSS (외부 UI 프레임워크·폰트·CDN·분석 도구 없음)
- 타이머: `Date.now()` + `endsAt` 순수 도메인 함수(250ms 틱)
- TTS: Web Speech API(기기 음성, 선택) / 차임: Web Audio API 오실레이터 / 진동: Vibration API(지원 시)
- 녹음: MediaRecorder + IndexedDB Blob(기기 전용) / 저장: IndexedDB + Web Storage
- AI: Google Gemini `generateContent` 직접 호출(BYOK), 응답 JSON 검증
- PWA: vite-plugin-pwa(Workbox, prompt 업데이트) / 테스트: Vitest + Playwright / 첫 화면 gzip 약 95KB(한도 150KB)

## 실행 방법

```bash
npm install
npm run dev            # 개발 서버 (http://localhost:5173)
npm run build          # 타입 검사 + 프로덕션 빌드
npm run preview        # 빌드 결과 미리보기 (http://127.0.0.1:4325)
npm run validate:questions   # 질문 은행 224 + 질문 팩 37 = 261문항 검증
npm test               # 단위 테스트 (Vitest, 190개)
npm run test:e2e       # 빌드 + E2E 테스트 (Playwright Chromium, 30개)
npm run check:budget   # 첫 화면 gzip 예산·CSP 점검
npm run verify         # 질문 검증 + 단위 테스트 + 빌드 + 예산 점검
```

E2E 테스트를 처음 실행할 때 Playwright Chromium이 없다면 `npx playwright install chromium`을 실행하세요.
GitHub Actions처럼 `/mock-interview-coach/` base로 빌드한 경우에는 `GITHUB_ACTIONS=true E2E_BASE_PATH=/mock-interview-coach npx playwright test`로 실행합니다.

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
│   │               feedback-heuristics.ts, ai-feedback.ts, report.ts, text.ts,
│   │               safety.ts, star-memo.ts, export-import.ts, migrations.ts, custom-packs.ts
│   ├── data/       questions.json(224문항), packs.json(질문 팩 37문항), packs.ts,
│   │               keywords.ts, forbidden-questions.ts
│   ├── ai/         gemini.ts, prompt.ts, api-key.ts
│   ├── media/      speech.ts, chime.ts, recorder.ts
│   ├── storage/    idb.ts, local.ts
│   ├── ui/         home, setup-form, question-set, interview-view, report,
│   │               question-bank, question-cards-print, settings, guide,
│   │               updatelog, api-key-modal, modal, dom, icon, common
│   └── styles/     main.css, print.css, v2.css
├── scripts/        validate-questions.mjs, check-budget.mjs, generate-icons.mjs
├── tests/
│   ├── unit/       12개 테스트 파일 (190개)
│   └── e2e/        mock-interview.spec.ts, advanced.spec.ts, quality.spec.ts, v2.spec.ts, helpers.ts (30개)
└── docs/
    ├── design/mock-interview-coach.md
    ├── IMPLEMENTATION_PLAN_V2.md
    ├── QUESTION_GUIDE.md
    └── UPDATELOG.md
```

## 개인정보·AI 안내

- 연습 기록·설정은 브라우저 기기(IndexedDB·Web Storage)에만 저장되며 서버로 전송되지 않습니다.
- 공고 붙여넣기는 공개 정보만 사용하도록 안내하며, 이메일·전화번호가 감지되면 질문에 반영하지 않습니다. 공고 원문은 질문 생성에만 로컬 사용하고 세션·리포트·AI 요청(맞춤 질문 제안 제외)에 담지 않습니다.
- AI 기능은 사용자가 직접 입력한 Gemini API 키로만 동작합니다. 전송 전 확인 모달에서 동의해야 하며, 문항 피드백은 현재 질문·직업·역량·메모·STAR, 세션 요약은 답변 메모만, 맞춤 질문 제안은 공개 공고만 전송합니다. 녹음은 전송하지 않습니다.
- 공용 PC에서는 `공용 PC예요 — 키를 저장하지 않아요`를 체크하거나 설정의 `공용 기기 프리셋`을 적용하세요.
- 위기(자해·폭력·학대 등) 표현이 감지되면 AI 요청을 멈추고 가까운 어른·선생님과 이야기하도록 안내합니다. 이 앱은 상담·치료를 대신하지 않습니다.

## 배포

- 정적 빌드를 GitHub Pages에 배포합니다(`.github/workflows/deploy.yml`). `main` 브랜치에 푸시하면 질문 검증 → 단위 테스트 → 빌드 → 예산 점검 → E2E → Pages 배포가 자동으로 실행됩니다.
- 저장소: https://github.com/WBmaker2/mock-interview-coach
- 배포 주소: https://wbmaker2.github.io/mock-interview-coach/

## 알려진 한계 및 출시 전 확인

- 질문 261문항의 **교사·진로 전문가 2인 검수는 아직 완료되지 않았습니다.** `docs/QUESTION_GUIDE.md`의 검수 기록을 실제 검수 결과로 채워 주세요.
- 직무군별 문항은 12개까지 확장했으며 24개까지의 추가 확장과 특성화고 직무 팩 추가는 후속 콘텐츠 과제입니다.
- 실제 기기(iOS Safari·Android Chrome)에서 마이크 권한·녹음·삭제, 한국어 TTS 음성, 진동, PWA 오프라인 동작을 확인해 주세요.
- 실제 Gemini 키로 문항 피드백·세션 요약·맞춤 질문 제안의 품질·JSON 준수·응답 시간을 확인해 주세요.
