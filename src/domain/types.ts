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
  disclaimer: string;
};
