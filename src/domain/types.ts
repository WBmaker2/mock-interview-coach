export type QuestionCategory = "motivation" | "experience" | "collaboration" | "growth";

export type InterviewType = "career" | "club" | "college" | "parttime" | "custom";

export type JobFamily =
  | "education"
  | "healthcare"
  | "it"
  | "engineering"
  | "business"
  | "service"
  | "media"
  | "art"
  | "public"
  | "environment"
  | "research"
  | "other";

export type CompetencyTag =
  | "소통"
  | "협업"
  | "문제해결"
  | "책임감"
  | "창의성"
  | "리더십"
  | "성실성"
  | "전문성"
  | "도전정신"
  | "배려";

export type BankQuestion = {
  id: string;
  scope: "common" | JobFamily;
  category: QuestionCategory;
  template: string;
  intent: string;
  starHint: string;
  competencies: CompetencyTag[];
  fitTypes: InterviewType[];
  conditionCheck?: boolean;
  /** 질문 팩(특성화고·대입·사용자 팩)에서 온 문항이면 팩 ID */
  packId?: string;
  packKind?: "vocational" | "college";
  packLabel?: string;
  packCustom?: boolean;
};

/** 질문 팩 정의 (특성화고 직무 팩·대입 전형 팩·교사 제작 팩) */
export type PackQuestion = {
  id: string;
  category: QuestionCategory;
  template: string;
  intent: string;
  starHint: string;
  competencies?: CompetencyTag[];
  fitTypes?: InterviewType[];
};

export type QuestionPack = {
  id: string;
  kind: "vocational" | "college";
  label: string;
  description: string;
  keywords: string[];
  questions: PackQuestion[];
  /** 교사가 가져온 사용자 질문 팩이면 true */
  custom?: boolean;
};

export type AnswerSec = 30 | 45 | 60 | 90 | 120 | 180;
export type PrepSec = 0 | 15 | 30;
export type QuestionCount = 5 | 8 | 10;

export type InterviewConfig = {
  interviewType: InterviewType;
  job: string; // 0~30자
  postingText: string; // 0~3,000자, 공개 정보 체크 시에만 사용
  postingPublicConfirmed: boolean;
  competencies: CompetencyTag[]; // 0~3개
  answerSec: AnswerSec;
  prepSec: PrepSec;
  questionCount: QuestionCount;
  mockInterviewer: boolean;
  tts: boolean;
  chime: boolean;
  variant: number;
  /** 짝 면접관 모드: 면접관 화면(질문·타이머만)과 지원자 화면을 한 기기에서 번갈아 사용 */
  pairMode?: boolean;
};

export type SessionQuestion = {
  id: string;
  source: "bank" | "posting" | "custom";
  bankQuestionId: string | null;
  category: QuestionCategory;
  text: string; // ≤ 120자
  intent: string; // ≤ 60자
  starHint: string; // ≤ 60자
  tags: CompetencyTag[]; // 0~3개
  jobFamily: JobFamily;
  /** 질문 팩에서 온 문항 표시 */
  packId?: string | null;
  packLabel?: string | null;
  /** AI 맞춤 질문 제안으로 추가된 문항 표시 */
  aiSuggested?: boolean;
};

export type StarChecks = { s: boolean; t: boolean; a: boolean; r: boolean };

export type AiFeedback = {
  strengths: string[]; // 1~2개, 각 1~80자
  improvements: string[]; // 1~3개, 각 1~100자
  starGaps: ("S" | "T" | "A" | "R")[]; // 0~3개, 중복 제거
  followUpQuestion: string; // 1~100자
  safety: null | "concern";
  model: string;
  promptVersion: 1;
  createdAt: number;
};

export type QuestionRun = {
  questionId: string;
  prepUsedSec: number;
  answerElapsedSec: number; // 0이면 미답변
  overtimeSec: number;
  answerMemo: string; // 0~1,000자
  star: StarChecks;
  selfReview: string; // 0~80자
  aiFeedback: AiFeedback | null;
  answered: boolean;
};

export type NextGoal = { text: string; fromAi: boolean };

/** 지난 연습에서 이어받은 목표 + 학생의 자기체크(했어요/더 연습할래요) */
export type FocusGoal = {
  text: string;
  fromAi: boolean;
  selfCheck: "done" | "more" | null;
};

/** 세션 전체 AI 코칭 요약 (점수·등급 없음) */
export type SessionSummary = {
  summary: string; // ≤ 300자
  patterns: string[]; // 1~3개, 각 ≤ 100자
  nextPlan: string[]; // 1~3개, 각 ≤ 100자
  safety: null | "concern";
  model: string;
  promptVersion: 1;
  createdAt: number;
};

export type PracticeSession = {
  id: string;
  createdAt: number;
  updatedAt: number;
  config: InterviewConfig;
  questions: SessionQuestion[];
  runs: QuestionRun[];
  nextGoals: NextGoal[]; // 최대 3개, 각 ≤ 100자
  completed: boolean;
  contentVersion: 1;
  /** 진행 중 초안에서 마지막으로 보고 있던 질문 인덱스(복구용, 선택) */
  currentIndex?: number;
  /** 지난 연습에서 이어받아 이번 연습에서 확인할 목표 (선택) */
  focusGoals?: FocusGoal[];
  /** 세션 전체 AI 요약 (선택) */
  aiSummary?: SessionSummary | null;
};

export type AnswerTimerPhase = "prep" | "answering" | "done";

export type AnswerTimer = {
  phase: AnswerTimerPhase;
  prepEndsAt: number | null;
  answerStartedAt: number | null;
  answerEndsAt: number | null;
  finishedAt: number | null;
  limitSec: number;
};

export type Settings = {
  ttsEnabled: boolean;
  ttsAutoRead: boolean;
  chimeEnabled: boolean;
  fontSize: "md" | "lg";
  theme: "light" | "dark";
  reducedMotion: boolean;
  recordingEnabled: boolean;
  deleteRecordingOnSave: boolean;
  geminiModel: string;
};

export type RecordingMeta = {
  key: string; // "sessionId:questionId"
  blob: Blob;
  mime: string;
  durationSec: number;
  createdAt: number;
};

export type ReportQuestion = {
  index: number;
  questionId: string;
  category: QuestionCategory;
  categoryLabel: string;
  text: string;
  intent: string;
  starHint: string;
  answered: boolean;
  answerElapsedSec: number;
  overtimeSec: number;
  star: StarChecks;
  starCount: number;
  memoFull: string;
  memoExcerpt: string;
  memoTruncated: boolean;
  selfReview: string;
  aiFeedback: AiFeedback | null;
  aiConcern: boolean;
  source: SessionQuestion["source"];
};

export type ReportModel = {
  id: string;
  createdAt: number;
  dateLabel: string;
  interviewTypeLabel: string;
  jobLabel: string;
  questionCount: number;
  answeredCount: number;
  totalAnswerSec: number;
  totalAnswerLabel: string;
  overtimeCount: number;
  completed: boolean;
  questions: ReportQuestion[];
  nextGoals: NextGoal[];
  focusGoals: FocusGoal[];
  aiSummary: SessionSummary | null;
  disclaimer: string;
};
