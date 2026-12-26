# 모의 면접 코치 v2 구현 계획 (2026-12-26)

v1 배포 이후 제안한 개선·발전 방향을 모두 구현하기 위한 계획입니다. 평가·점수·합격 예측·대필 금지, AI 없이도 전체 동작, 개인정보·음성 최소화 원칙은 그대로 유지합니다.

## 0. 범위 요약

| 구분 | 항목 | 구현 방식 |
| --- | --- | --- |
| 상단 UI | API 키 버튼 + 오버레이 팝업 | 헤더에 `AI 키` 버튼, 팝업에서 키 발급 링크·입력·연결 테스트·공용 PC(저장 안 함) 체크·기기 저장 체크 |
| 단기 | 지난 연습 목표 이어받기 + 목표 자기체크 | 설정 화면에서 지난 목표 선택 → 세션 `focusGoals` → 리포트에서 `했어요/더 연습할래요` 자기체크 |
| 단기 | PWA 업데이트 알림 배너 | `registerType: "prompt"`, `skipWaiting: false`, 하단 배너 `새로고침/나중에` |
| 단기 | 연습 기록 JSON 내보내기/가져오기 | `export-import.ts`, 설정 데이터 섹션, 키·녹음·초안 제외, 20개 상한·중복 id 처리 |
| 단기 | 메모 개인정보 소프트 경고 | 이메일·전화번호 감지 시 메모 아래 경고 + AI 전송 동의 모달에 추가 안내 |
| 단기 | 위기 표현 1차 로컬 감지 | `safety.ts` 키워드 감지 → AI 요청 차단 + 위기 안내 + `concern` 기록(목표 반영 금지) |
| 단기 | 타이머 접근성·모바일 보강 | Enter 단축키(준비 건너뛰기/답변 마치기), 30초·10초 남음 표시·낭독, 차임과 함께 진동(지원 시) |
| 단기 | 질문 세트 → 카드 인쇄 바로가기 | 미리보기에서 `이 세트 질문 카드 인쇄` → 카드 인쇄 화면이 현재 세트를 자동 로드 |
| 중기 | STAR 구조화 메모 | `star-memo.ts` 4칸 입력·자동 결합·단일 메모와 상호 변환 |
| 중기 | 세션 전체 AI 요약 | 별도 시스템 프롬프트·스키마(`summary/patterns/nextPlan/safety`), 리포트 카드, 계획 제안을 목표로 담기 |
| 중기 | AI 맞춤 질문 제안 | 공고 기반 후보 2개 제안 → 금지 패턴·길이 검증 → 학생 체크·편집 후에만 세트에 추가(`source: "custom"`, `aiSuggested`) |
| 중기 | 직무 팩 확장 | 직무군별 5→12문항(144문항), 특성화고 5팩(용접·조리·미용·전기·자동차 정비) 25문항, 대입 전형 3팩(학생부 기반·상황 면접·전공 심층) 12문항 → 질문 총 261문항 |
| 중기 | 짝 면접관 모드 | 설정 옵션, 면접관/지원자 인계 화면, 면접관 화면은 질문·타이머만(녹음·메모·평가표 없음) |
| 중기 | 질문 뽑기 카드 상자 인쇄 | 카드 크기 `상자` 옵션(A4에 8장, 접는 선 표시, 8장마다 페이지 나눔) |
| 교사 | 질문 팩 가져오기/내보내기(JSON) | 형식·길이·플레이스홀더·금지 패턴 검증 후 로컬 팩 저장, 질문 은행·세트 추가·카드 인쇄·생성 매칭에 반영, 양식 내려받기·내보내기·삭제 |
| 교사 | 수업 코스 확장·관찰 포인트 | 수업 가이드에 30분/50분/2차시 전환 + 점수 없는 관찰 포인트 루브릭 |
| 교사 | 공용 기기 프리셋 | 설정에서 원클릭: 녹음 끄기·저장 시 즉시 삭제·기기 저장 키 제거 |
| 기술 | 서비스 워커 업데이트 제어 | 사용자 확인 후 새 버전 활성화(연습 중 자동 새로고침 방지) |
| 기술 | IndexedDB 마이그레이션 | `migrations.ts` 정규화 계층을 읽기 경로에 적용, 새 선택 필드 기본값 보장 |
| 기술 | AI 모델·오류 세분화 | 설정에 모델 프리셋(Flash/Flash-Lite/Pro/직접 입력), 404 모델 오류 별도 안내 |
| 기술 | E2E CI 편성 | 배포 워크플로에 Playwright 설치·실행 추가, base 경로(`/mock-interview-coach/`) 대응 |

### 사람이 해야 하는 항목(코드로 대체 불가)
- 질문 은행(261문항) 교사·진로 전문가 2인 검수: `docs/QUESTION_GUIDE.md`의 검수 기록에 실제 검수 결과 기입
- 실제 기기(iOS Safari·Android Chrome) 수동 QA, 실제 Gemini 키 품질 QA
- vibehong.shop 아카이브 등록

## 1. 데이터 모델 변경

```ts
// InterviewConfig (선택 필드 추가)
pairMode?: boolean; // 짝 면접관 모드

// SessionQuestion (선택 필드 추가)
packId?: string | null;     // 질문 팩 ID (특성화고·대입·사용자 팩)
packLabel?: string | null;  // 화면 표시용 팩 이름
aiSuggested?: boolean;      // AI 맞춤 질문 제안으로 추가된 문항

// PracticeSession (선택 필드 추가)
focusGoals?: FocusGoal[];   // 지난 연습에서 이어받은 목표 + 자기체크(done | more | null)
aiSummary?: SessionSummary | null; // 세션 전체 AI 요약

type FocusGoal = { text: string; fromAi: boolean; selfCheck: "done" | "more" | null };
type SessionSummary = {
  summary: string; patterns: string[]; nextPlan: string[];
  safety: null | "concern"; model: string; promptVersion: 1; createdAt: number;
};
```

- `SessionQuestion.source`의 `"custom"`을 AI 제안·직접 추가 문항에 사용하고 `aiSuggested`로 구분합니다.
- 새 필드는 모두 선택 사항이며 `src/domain/migrations.ts`가 읽기 시 기본값을 채웁니다.

## 2. API 키 팝업 설계 (`src/ui/api-key-modal.ts`)

- **진입**: 헤더 오른쪽 `AI 키` 버튼(설정 여부 배지: `설정됨`/`없음`). 설정 화면의 `AI 키 설정·테스트` 버튼도 같은 팝업을 엽니다.
- **팝업 내용**
  1. 안내 문구(키가 없어도 연습·리포트 전체 동작)
  2. `API 키 발급받기 (Google AI Studio) ↗` 링크(`https://aistudio.google.com/apikey`, 새 탭)
  3. 비밀번호 입력 + `연결 테스트`(입력한 키 또는 저장된 키로 짧은 요청)
  4. 체크박스 2개
     - `이 기기에 키 저장` (기본 꺼짐 → 체크 안 하면 이 탭에만 저장)
     - `공용 PC예요 — 키를 저장하지 않아요` (체크 시 기기·탭 저장소에 아무것도 쓰지 않고 메모리에서만 사용, `이 기기에 키 저장` 비활성)
  5. `키 저장`, `키 삭제`, 상태 표시(마스킹), 테스트 결과(`role="status"`)
- **저장 우선순위**: 메모리(공용 PC 모드) > localStorage(기기 저장) > sessionStorage(탭 저장)
- 키 원문은 화면·로그·리포트·내보내기에 남기지 않습니다.

## 3. 도메인 변경

- `src/data/questions.json`: 공통 80 유지, 직무군별 12문항(지원동기 2 / 경험 5 / 협업 2 / 성장 3)으로 확장(+84).
- `src/data/packs.json`: 특성화고 5팩 × 5문항, 대입 3팩 × 4문항(+37). `src/data/packs.ts`에서 타입·검증·매칭 유틸 제공.
- `src/domain/questions.ts`: `validateQuestionBank`(새 직무군 구성), `validateQuestionPacks`, `ALL_BANK_QUESTIONS`(은행 UI·카드 인쇄용).
- `src/domain/generator.ts`: `buildPool(config, bank, packs)`로 직무군·직업 매칭 특성화고 팩·대입 유형 팩·사용자 팩을 후보에 포함. `generateQuestionSet(config, bank, seedVariant, packs?)`, `getReplacementCandidates(..., packs?)`.
- `src/domain/safety.ts`: `detectCrisis(text)` 위기 단서 감지, `CRISIS_GUIDANCE`.
- `src/domain/star-memo.ts`: `parseStructuredMemo`, `composeStructuredMemo`.
- `src/domain/ai-feedback.ts`: `parseSessionSummary`, `parseAiQuestionSuggestions`(금지 패턴·길이·카테고리 검증, 부적절 후보 제외).
- `src/ai/prompt.ts`: `SYSTEM_PROMPT`(v1 유지), `SYSTEM_PROMPT_SUMMARY`, `SYSTEM_PROMPT_QUESTIONS`, payload 빌더.
- `src/ai/gemini.ts`: `requestSessionSummary`, `requestQuestionSuggestions`, 공통 오류 매핑(404 모델 오류 `model` 코드 추가).
- `src/domain/export-import.ts`: 내보내기 데이터 생성(키·녹음·초안·공고 원문 제외), 가져오기 검증·병합·20개 상한.
- `src/domain/migrations.ts`: `normalizeSession`(v1 기준 기본값·정규화).
- `src/storage/local.ts`: 사용자 질문 팩 저장(`mock-interview-coach:v1:customPacks`), 설정 기본값 유지.
- `src/ai/api-key.ts`: 메모리 전용 키(공용 PC 모드) 지원.

## 4. UI 변경 요약

| 화면 | 변경 |
| --- | --- |
| 헤더 | `AI 키` 버튼 + 상태 배지, 업데이트 배너 영역 |
| 설정 | 지난 연습 목표 이어받기 카드(비동기 로드), STAR 구조화 메모 토글, AI 맞춤 질문 후보 확인·편집 UI, API 키 섹션을 팝업 진입으로 정리, 모델 프리셋, 공용 기기 프리셋, JSON 내보내기/가져오기 |
| 질문 세트 | `이 세트 질문 카드 인쇄` 버튼, AI 제안 배지, 팩 배지, 적용된 직업 팩 표시 |
| 면접 진행 | Enter 단축키 힌트, 30초/10초 마커, 진동, 짝 면접관 모드 인계 화면(면접관/지원자), 면접관 화면에서 녹음·메모·평가표 숨김 |
| 답변 정리 | 개인정보 경고, 위기 안내, STAR 4칸 메모, 이번 연습 목표 표시 |
| 리포트 | 이번 연습에서 확인한 목표 + 자기체크, 세션 AI 요약 카드, AI 요약 계획을 목표로 담기 |
| 질문 은행 | 261문항 표시, 질문 팩 필터, 사용자 질문 팩 가져오기·양식 내려받기·내보내기·삭제 |
| 질문 카드 인쇄 | `질문 뽑기 카드 상자` 크기 옵션(2×4 접이식), 세트에서 바로 진입 시 자동 로드 |
| 수업 가이드 | 30분/50분/2차시 전환, 관찰 포인트(점수 없음) |

## 5. 테스트 계획

- 단위 테스트 추가: 질문 팩 검증·261문항 구성, 생성기의 팩 매칭, 위기 감지, STAR 메모 변환, 세션 요약·질문 제안 파싱, 내보내기/가져오기 검증·병합, 세션 마이그레이션, API 키 메모리 모드, 사용자 질문 팩 검증, Gemini 404 매핑·새 요청.
- E2E 추가/갱신: AI 키 팝업(링크·테스트·공용 PC 모드·기기 저장), 위기 메모 차단, STAR 구조화 메모, 목표 이어받기·자기체크, 세션 AI 요약, AI 맞춤 질문 제안, JSON 내보내기/가져오기, 짝 면접관 모드, 카드 상자 인쇄, 수업 가이드 모드, 공용 기기 프리셋, 질문 팩 가져오기, 키보드 단축키, 기존 140→261문항 수치 갱신.
- CI: `.github/workflows/deploy.yml`에 Playwright 설치·E2E 실행 추가(`E2E_BASE_PATH=/mock-interview-coach`).

## 6. 작업 순서 및 상태

- [x] 0. 구현 계획 문서 작성
- [x] 1. API 키 메모리(공용 PC) 모드 + 상단 팝업 + 설정 정리
- [x] 2. PWA 업데이트 배너(prompt 모드)
- [x] 3. 위기 표현 로컬 감지 + 메모 개인정보 경고
- [x] 4. 타이머 단축키·진동·30초/10초 마커
- [x] 5. 질문 세트 → 카드 인쇄 바로가기
- [x] 6. 질문 은행 확장(직무군 12문항) + 질문 팩(특성화고·대입) + 검증 스크립트
- [x] 7. 생성기 팩 매칭·사용자 질문 팩 가져오기/내보내기
- [x] 8. STAR 구조화 메모
- [x] 9. 지난 목표 이어받기 + 자기체크
- [x] 10. 세션 전체 AI 요약
- [x] 11. AI 맞춤 질문 제안(검증·학생 확인 후 반영)
- [x] 12. 연습 기록 JSON 내보내기/가져오기 + 세션 마이그레이션
- [x] 13. 짝 면접관 모드
- [x] 14. 질문 뽑기 카드 상자 인쇄
- [x] 15. 수업 가이드(30/50분/2차시·관찰 포인트) + 공용 기기 프리셋
- [x] 16. AI 모델 프리셋·404 오류 세분화
- [x] 17. 테스트(단위·E2E) 갱신·추가, CI E2E 편성
- [x] 18. 문서(UPDATELOG·CHANGELOG·README·QUESTION_GUIDE) 갱신, 빌드·검증·배포
- [ ] 사람 검수(교사·전문가 2인), 실기기·실키 QA, vibehong.shop 등록 — 코드로 대체 불가

## 7. 구현 결과 (2026-12-26)

| 항목 | 결과 |
| --- | --- |
| 질문 데이터 | 질문 은행 224문항(공통 80 + 직무군 12×12) + 질문 팩 37문항(특성화고 5팩 25 + 대입 3팩 12) = **261문항**, `npm run validate:questions` 통과(금지 패턴 0건) |
| 직무 팩 확장 범위 | 로드맵의 '직무군별 12→24문항'은 v1이 직무군별 5문항이었으므로 **5→12문항 확장(+84문항)** 과 특성화고 5팩·대입 3팩(+37문항)으로 구현했습니다. 직무군별 24문항까지의 추가 확장은 콘텐츠 검수 부담이 커서 후속 과제로 `docs/QUESTION_GUIDE.md`에 남겼습니다. |
| 상단 AI 키 팝업 | 헤더 `AI 키` 버튼(배지: 없음/설정됨/공용 PC) → 오버레이 팝업: Google AI Studio 발급 링크(새 탭), 키 입력·저장·삭제, 연결 테스트, `이 기기에 키 저장`, `공용 PC예요 — 키를 저장하지 않아요`(저장소에 쓰지 않고 메모리에서만 사용) |
| PWA 업데이트 배너 | `registerType: "prompt"`·`skipWaiting: false`로 바꾸고 `onNeedRefresh`에서 하단 배너(`새로고침`/`나중에`) 표시 |
| 안전 | 위기 표현 로컬 감지 시 AI로 보내지 않고 위기 안내·`concern` 기록(목표 반영 금지), 메모 연락처 감지 경고 + AI 동의 모달 추가 안내 |
| STAR 구조화 메모 | 4칸 입력 → `[상황]/[과제]/[행동]/[결과]` 형식으로 자동 결합, 한 칸 메모와 상호 변환 |
| 목표 이어받기 | 설정에서 지난 목표 선택 → 리뷰 화면 표시 → 리포트에서 `했어요/더 연습할래요` 자기체크(저장·인쇄 반영) |
| 세션 AI 요약 | 메모 있는 문항(최대 6,000자)만 동의 후 전송, 요약·반복 패턴·계획 제안 표시, 계획을 목표로 담기, 인쇄 반영 |
| AI 맞춤 질문 제안 | 공고 기반 후보 1~2개 → 금지 패턴·평가 표현 후보 제외 → 학생 체크·편집 후에만 세트에 추가(최대 8→9문항 등) |
| 짝 면접관 모드 | 면접관 인계 → 면접관 화면(질문·타이머만, 녹음·메모·화면 유지 토글 없음) → 지원자 인계 → 답변 정리 |
| 질문 뽑기 카드 상자 | A4 2열×4행=8장, 8장마다 페이지 나눔, 접는 안내 문구, 상자 카드에는 STAR 힌트·메모 칸 제외 |
| 수업 가이드 | 30분/50분/2차시 전환, 점수 없는 관찰 포인트(구조·구체성·경청) |
| 공용 기기 프리셋 | 녹음 끄기·저장 시 즉시 삭제·기기에 저장된 AI 키 삭제 |
| JSON 내보내기/가져오기 | 완료 세션만(키·녹음·초안·공고 원문 제외), 형식·버전·스키마 검증, 중복 id 건너뜀, 20개 상한 정리 |
| 세션 마이그레이션 | `migrations.ts`가 IndexedDB 읽기·가져오기 경로에서 새 선택 필드 기본값을 채움 |
| AI 모델·오류 | 모델 프리셋(Flash/Flash-Lite/Pro/직접 입력), 404는 모델 오류로 별도 안내 |
| 사용자 질문 팩 | 양식 내려받기 → 가져오기(검증) → 질문 은행 필터·세트 추가·카드 인쇄·세트 생성 반영 → 내보내기·삭제 |
| 테스트 | 단위 **190개(12개 파일)**, E2E **30개(4개 파일)**, E2E는 일반 빌드와 `/mock-interview-coach/` base 빌드에서 모두 통과 |
| 빌드 예산 | 첫 화면 gzip **약 95KB** (일반 빌드 94.9KB·base 빌드 93.5KB, 한도 150KB), CSP 포함, 외부 CDN 없음 |
| CI | 배포 워크플로에 Playwright Chromium 설치·E2E 실행 추가(`E2E_BASE_PATH=/mock-interview-coach`) |

### 사람이 해야 할 일 (변경 없음)
- 질문 261문항 교사·진로 전문가 2인 검수 → `docs/QUESTION_GUIDE.md` 검수 기록에 실제 결과 기입
- 실제 기기(iOS Safari·Android Chrome) 마이크·TTS·오프라인·진동 QA, 실제 Gemini 키 품질 QA
- vibehong.shop 아카이브 등록
