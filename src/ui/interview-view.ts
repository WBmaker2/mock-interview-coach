import { navigate } from "../app/router";
import {
  MAX_GOALS,
  normalizeGoals,
} from "../domain/report";
import {
  addAiGoals,
  saveCompletedSession,
} from "../app/session-service";
import { getState, persistDraft, setState } from "../app/store";
import {
  AI_ERROR_MESSAGES,
  AiError,
  requestAiFeedback,
} from "../ai/gemini";
import { loadApiKey } from "../ai/api-key";
import { buildAiPayload } from "../ai/prompt";
import { INTERVIEW_TYPE_LABELS } from "../data/keywords";
import {
  AiFeedbackValidationError,
} from "../domain/ai-feedback";
import { heuristicChecks } from "../domain/feedback-heuristics";
import {
  CRISIS_LOCAL_NOTE,
  createConcernFeedback,
  detectCrisis,
} from "../domain/safety";
import {
  STAR_MEMO_ITEMS,
  STAR_MEMO_MAX,
  composeStructuredMemo,
  emptyStarMemo,
  parseStructuredMemo,
  type StarMemoFields,
  type StarMemoKey,
} from "../domain/star-memo";
import {
  advanceTimer,
  finishAnswer,
  prepUsedSec,
  skipPrep,
  startAnswerTimer,
  tickTimer,
} from "../domain/timer";
import { formatClock, formatShortDate, hasContactInfo } from "../domain/text";
import type {
  AiFeedback,
  AnswerTimer,
  PracticeSession,
  QuestionRun,
  SessionQuestion,
  StarChecks,
} from "../domain/types";
import { playChime } from "../media/chime";
import {
  RecorderError,
  VoiceRecorder,
  isRecordingSupported,
  recordingKey,
  type RecordedAudio,
} from "../media/recorder";
import {
  cancelSpeech,
  isSpeechSupported,
  speakText,
} from "../media/speech";
import {
  deleteRecording,
  deleteRecordingsBySession,
  getRecording,
  putRecording,
} from "../storage/idb";
import {
  categoryBadge,
  icon,
} from "./common";
import { clear, h, showToast } from "./dom";
import { openConfirm } from "./modal";
import type { ViewResult } from "./view-types";

const STAR_ITEMS: [
  { key: keyof StarChecks; letter: string; label: string; desc: string },
  { key: keyof StarChecks; letter: string; label: string; desc: string },
  { key: keyof StarChecks; letter: string; label: string; desc: string },
  { key: keyof StarChecks; letter: string; label: string; desc: string },
] = [
  { key: "s", letter: "S", label: "상황", desc: "어떤 상황이었나요?" },
  { key: "t", letter: "T", label: "과제", desc: "무엇을 해결해야 했나요?" },
  { key: "a", letter: "A", label: "행동", desc: "내가 직접 한 행동은?" },
  { key: "r", letter: "R", label: "결과", desc: "결과는 어땠나요?" },
];

type LiveRefs = {
  timerPanel: HTMLElement;
  digits: HTMLElement;
  clockLabel: HTMLElement;
  bar: HTMLElement;
  barFill: HTMLElement;
  banner: HTMLElement;
  marker: HTMLElement;
  overtime: HTMLElement;
  answerBtn: HTMLButtonElement;
  skipBtn: HTMLButtonElement;
  recStatus: HTMLElement;
  recToggle: HTMLInputElement | null;
  recNote: HTMLElement;
  wakeToggle: HTMLInputElement | null;
};

type InterviewPhase = "live" | "review" | "handoff-interviewer" | "handoff-candidate";

type WakeLockLike = {
  release?: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
};

export function renderInterview(): ViewResult {
  const initial = getState();
  const incoming = initial.activeSession;
  const root = h("div", { class: "interview-page" });

  if (!incoming || incoming.questions.length === 0) {
    root.append(
      h(
        "div",
        { class: "empty-page" },
        h("h1", { class: "page-title" }, "진행 중인 연습이 없어요"),
        h("p", { class: "page-sub" }, "면접 설정에서 새 연습을 시작해 주세요."),
        h("a", { class: "btn btn-primary btn-pulse", href: "#/setup" }, "새 면접 연습 시작"),
      ),
    );
    return { el: root };
  }

  const session: PracticeSession = incoming;

  // 세션 문항과 runs 길이를 맞춘다 (불러온 초안이 오래된 경우 대비)
  while (session.runs.length < session.questions.length) {
    const q = session.questions[session.runs.length];
    session.runs.push({
      questionId: q.id,
      prepUsedSec: 0,
      answerElapsedSec: 0,
      overtimeSec: 0,
      answerMemo: "",
      star: { s: false, t: false, a: false, r: false },
      selfReview: "",
      aiFeedback: null,
      answered: false,
    });
  }

  let destroyed = false;
  const pairMode = session.config.pairMode === true;
  let index = Math.min(
    Math.max(0, session.currentIndex ?? 0),
    session.questions.length - 1,
  );
  let phase: InterviewPhase = session.runs[index]?.answered
    ? "review"
    : pairMode
      ? "handoff-interviewer"
      : "live";

  let viewToken = 0;
  let tickInterval: number | null = null;
  let timer: AnswerTimer | null = null;
  let liveRefs: LiveRefs | null = null;
  let prepStartedAt = 0;
  let prepUsed = 0;
  let expiredHandled = false;
  let overtime10Announced = false;
  let announced30 = false;
  let announced10 = false;
  let finishing = false;
  let lastDigitsText = "";
  let lastLabelText = "";
  let lastBarPct = -1;
  let autoReadDoneFor: string | null = null;

  let recordingOn = false;
  let recorder: VoiceRecorder | null = null;
  let recording: RecordedAudio | null = null;
  let recordingUrl: string | null = null;
  let wakeLockOn = false;
  let wakeLock: WakeLockLike | null = null;

  let aiLoading = false;
  let aiError: { code: string; message: string } | null = null;
  let aiCollapsed = false;
  let aiAbort: AbortController | null = null;
  let reviewCleanup: (() => void) | null = null;

  const currentQuestion = (): SessionQuestion => session.questions[index];
  const currentRun = (): QuestionRun => session.runs[index];

  function focusSoon(target: HTMLElement | null | undefined): void {
    if (!target) return;
    window.setTimeout(() => {
      if (!destroyed && document.contains(target)) target.focus();
    }, 0);
  }

  function touch(immediate = false): void {
    session.updatedAt = Date.now();
    session.currentIndex = index;
    setState({ activeSession: session });
    persistDraft(session, immediate);
  }

  /* ---------- 설정·기능 지원 여부 ---------- */

  function shouldSpeak(): boolean {
    return session!.config.tts && getState().settings.ttsEnabled && isSpeechSupported();
  }
  function shouldAutoRead(): boolean {
    return shouldSpeak() && getState().settings.ttsAutoRead;
  }
  function recordingEnabled(): boolean {
    // 짝 면접관 모드의 면접관 화면에는 질문·타이머만 보여 준다 (녹음·메모 없음).
    if (pairMode) return false;
    return getState().settings.recordingEnabled && isRecordingSupported();
  }

  function vibrate(pattern: number | number[]): void {
    try {
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(pattern);
      }
    } catch {
      // 진동을 지원하지 않으면 조용히 무시한다.
    }
  }

  function shouldChime(): boolean {
    return session.config.chime && getState().settings.chimeEnabled;
  }
  function readQuestion(): void {
    if (!shouldSpeak()) {
      showToast("이 브라우저에서는 질문 읽어주기를 쓸 수 없어요.");
      return;
    }
    speakText(currentQuestion().text);
  }

  /* ---------- 녹음 (기기 전용 임시 저장) ---------- */

  function revokeRecordingUrl(): void {
    if (recordingUrl) {
      try {
        URL.revokeObjectURL(recordingUrl);
      } catch {
        // 무시
      }
      recordingUrl = null;
    }
  }

  function setRecording(audio: RecordedAudio | null): void {
    revokeRecordingUrl();
    recording = audio;
    if (audio) {
      try {
        recordingUrl = URL.createObjectURL(audio.blob);
      } catch {
        recordingUrl = null;
      }
    }
  }

  function setLiveNote(message: string): void {
    if (!liveRefs) return;
    liveRefs.recNote.hidden = message.length === 0;
    liveRefs.recNote.textContent = message;
  }

  function updateRecordingStatus(kind: "idle" | "recording" | "saved"): void {
    const refs = liveRefs;
    if (!refs) return;
    if (kind === "recording") {
      refs.recStatus.hidden = false;
      refs.recStatus.textContent = "● 녹음 중 — 이 기기에만 임시 저장돼요";
      refs.recStatus.dataset.state = "recording";
    } else if (kind === "saved") {
      refs.recStatus.hidden = false;
      refs.recStatus.textContent = "녹음 저장됨 — 답변을 마치면 다시 들을 수 있어요";
      refs.recStatus.dataset.state = "saved";
    } else {
      refs.recStatus.hidden = true;
      refs.recStatus.textContent = "";
      delete refs.recStatus.dataset.state;
    }
  }

  async function startRecording(): Promise<void> {
    if (!recordingOn || recorder || !recordingEnabled()) return;
    if (!timer || timer.phase !== "answering") return;
    const token = viewToken;
    const rec = new VoiceRecorder();
    try {
      await rec.start();
    } catch (err) {
      if (destroyed || token !== viewToken) return;
      const message =
        err instanceof RecorderError
          ? err.message
          : "녹음을 시작하지 못해 녹음 없이 진행할게요.";
      recordingOn = false;
      if (liveRefs?.recToggle) liveRefs.recToggle.checked = false;
      setLiveNote(message);
      showToast(message);
      updateRecordingStatus("idle");
      return;
    }
    if (
      destroyed ||
      token !== viewToken ||
      !recordingOn ||
      !timer ||
      timer.phase !== "answering" ||
      timer.finishedAt != null
    ) {
      rec.cancel();
      return;
    }
    recorder = rec;
    setLiveNote("");
    updateRecordingStatus("recording");
  }

  async function stopAndSaveRecording(): Promise<void> {
    const rec = recorder;
    recorder = null;
    if (!rec) return;
    try {
      const audio = await rec.stop();
      if (!audio || destroyed) {
        updateRecordingStatus("idle");
        return;
      }
      const q = currentQuestion();
      try {
        await putRecording({
          key: recordingKey(session!.id, q.id),
          blob: audio.blob,
          mime: audio.mime,
          durationSec: audio.durationSec,
          createdAt: Date.now(),
        });
      } catch {
        showToast("저장 공간이 부족해 녹음을 저장하지 못했어요. 녹음 없이 계속할게요.");
        updateRecordingStatus("idle");
        return;
      }
      setRecording(audio);
      if (liveRefs) updateRecordingStatus("saved");
    } catch {
      showToast("녹음을 저장하지 못했어요. 녹음 없이 계속할게요.");
      updateRecordingStatus("idle");
    }
  }

  /* ---------- 화면 켜짐 유지 (Wake Lock) ---------- */

  function supportsWakeLock(): boolean {
    return typeof navigator !== "undefined" && "wakeLock" in navigator;
  }

  async function acquireWakeLock(): Promise<void> {
    if (!wakeLockOn || !supportsWakeLock() || wakeLock) return;
    try {
      const wl = navigator as Navigator & {
        wakeLock: { request: (type: "screen") => Promise<WakeLockLike> };
      };
      wakeLock = await wl.wakeLock.request("screen");
      wakeLock.addEventListener?.("release", () => {
        wakeLock = null;
      });
    } catch {
      wakeLock = null;
      wakeLockOn = false;
      if (liveRefs?.wakeToggle) liveRefs.wakeToggle.checked = false;
      showToast("화면 켜짐 유지를 사용할 수 없어요.");
    }
  }

  function releaseWakeLock(): void {
    try {
      void wakeLock?.release?.();
    } catch {
      // 무시
    }
    wakeLock = null;
  }

  /* ---------- 진행 화면 (준비 → 답변 타이머) ---------- */

  function setDisplay(digitsText: string, labelText: string, pct: number): void {
    const refs = liveRefs;
    if (!refs) return;
    if (digitsText !== lastDigitsText) {
      refs.digits.textContent = digitsText;
      lastDigitsText = digitsText;
    }
    if (labelText !== lastLabelText) {
      refs.clockLabel.textContent = labelText;
      lastLabelText = labelText;
    }
    const rounded = Math.round(Math.min(100, Math.max(0, pct)));
    if (rounded !== lastBarPct) {
      refs.barFill.style.width = `${rounded}%`;
      refs.bar.setAttribute("aria-valuenow", String(rounded));
      lastBarPct = rounded;
    }
  }

  function beginAnswering(auto: boolean): void {
    const refs = liveRefs;
    if (!refs || !timer) return;
    refs.timerPanel.dataset.phase = "answering";
    refs.banner.textContent = "답변을 시작하세요!";
    refs.skipBtn.hidden = true;
    refs.answerBtn.hidden = false;
    if (recordingOn) void startRecording();
    if (wakeLockOn) void acquireWakeLock();
    refs.marker.hidden = true;
    tick();
    if (auto) {
      if (shouldChime()) vibrate(50);
      refs.answerBtn.focus();
    }
  }

  function onExpired(): void {
    const refs = liveRefs;
    if (!refs) return;
    refs.banner.textContent = "시간이 끝났어요. 계속 말해도 괜찮아요.";
    if (shouldChime()) {
      playChime();
      vibrate([120, 80, 120]);
    }
    if (shouldSpeak()) speakText("시간이 끝났습니다");
  }

  function tick(): void {
    if (destroyed || !timer || !liveRefs || phase !== "live" || timer.phase === "done") return;
    const now = Date.now();
    if (timer.phase === "prep") {
      const adv = advanceTimer(timer, now);
      if (adv.transitioned) {
        timer = adv.timer;
        prepUsed = session.config.prepSec;
        beginAnswering(true);
        return;
      }
      const t = tickTimer(timer, now);
      const prepSec = session.config.prepSec || 1;
      setDisplay(
        formatClock(Math.ceil(t.remainingMs / 1000)),
        "준비 시간",
        (t.remainingMs / (prepSec * 1000)) * 100,
      );
      return;
    }
    const t = tickTimer(timer, now);
    setDisplay(
      formatClock(Math.ceil(t.remainingMs / 1000)),
      "답변 시간",
      (t.remainingMs / (timer.limitSec * 1000)) * 100,
    );
    const refs = liveRefs;
    if (!t.expired) {
      // 30초·10초 남음 표시(한 번만, aria-live로 읽어 줌)
      if (!announced30 && timer.limitSec > 30 && t.remainingMs <= 30_000) {
        announced30 = true;
        refs.marker.textContent = "30초 남았어요";
        refs.marker.hidden = false;
      }
      if (!announced10 && timer.limitSec > 10 && t.remainingMs <= 10_000) {
        announced10 = true;
        refs.marker.textContent = "10초 남았어요";
        refs.marker.hidden = false;
      }
    }
    if (t.expired) {
      refs.timerPanel.dataset.phase = "overtime";
      if (!refs.marker.hidden) refs.marker.hidden = true;
      if (!expiredHandled) {
        expiredHandled = true;
        onExpired();
      }
      const overtimeSec = Math.floor(t.overtimeMs / 1000);
      const text = `시간 초과 +${overtimeSec}초`;
      if (refs.overtime.textContent !== text) refs.overtime.textContent = text;
      if (refs.overtime.hidden) refs.overtime.hidden = false;
      if (t.overtimeMs >= 10_000 && !overtime10Announced) {
        overtime10Announced = true;
        refs.banner.textContent =
          "시간이 끝났어요. 계속 말해도 괜찮아요. 10초 넘었어요. 핵심부터 정리해 볼까요?";
      }
      if (recorder && t.overtimeMs >= 10_000) {
        void stopAndSaveRecording();
      }
    } else if (!refs.overtime.hidden) {
      refs.overtime.hidden = true;
    }
  }

  function skipPreparation(): void {
    if (!timer || timer.phase !== "prep") return;
    const now = Date.now();
    prepUsed = prepUsedSec(session.config.prepSec, prepStartedAt, now);
    timer = skipPrep(timer, now);
    beginAnswering(false);
    liveRefs?.answerBtn.focus();
  }

  function buildLiveScreen(): { el: HTMLElement; refs: LiveRefs } {
    const q = currentQuestion();
    // 짝 면접관 모드의 면접관 화면은 질문·타이머만 크게 보여 준다.
    const mock = pairMode || session.config.mockInterviewer;
    const recSupported = recordingEnabled();

    const ttsBtn = shouldSpeak()
      ? h(
          "button",
          { type: "button", class: "btn btn-small btn-ghost iv-tts-btn", "aria-label": "질문 읽어주기", onclick: () => readQuestion() },
          icon("speaker", 18),
          "질문 읽기",
        )
      : null;

    const banner = h("p", {
      class: "phase-banner",
      role: "status",
      "aria-live": "polite",
      "aria-atomic": "true",
    });
    const digits = h("span", { class: "timer-digits" });
    const clockLabel = h("span", { class: "timer-label" });
    const barFill = h("div", { class: "timer-bar-fill" });
    const bar = h(
      "div",
      {
        class: "timer-bar",
        role: "progressbar",
        "aria-label": "답변 남은 시간",
        "aria-valuemin": "0",
        "aria-valuemax": "100",
        "aria-valuenow": "100",
      },
      barFill,
    );
    const marker = h("p", {
      class: "timer-marker",
      role: "status",
      "aria-live": "polite",
      hidden: true,
    });
    const overtime = h("p", { class: "overtime-text", hidden: true });
    const timerPanel = h(
      "section",
      { class: "timer-panel", "data-phase": "prep", "aria-label": "타이머" },
      banner,
      h(
        "div",
        { class: "timer-display", role: "timer", "aria-label": "남은 시간" },
        digits,
        clockLabel,
      ),
      bar,
      marker,
      overtime,
    );

    const answerBtn = h(
      "button",
      {
        type: "button",
        class: "btn btn-primary btn-large btn-pulse answer-finish-btn",
        hidden: true,
        onclick: () => void finishCurrentAnswer(),
      },
      icon("check", 20),
      "답변 마치기",
    );
    const skipBtn = h(
      "button",
      {
        type: "button",
        class: "btn btn-secondary btn-large skip-prep-btn",
        onclick: () => skipPreparation(),
      },
      "준비 건너뛰기",
    );

    let recToggle: HTMLInputElement | null = null;
    let wakeToggle: HTMLInputElement | null = null;
    const recNote = h("p", { class: "hint rec-note", role: "status", "aria-live": "polite", hidden: true });
    const recStatus = h("p", { class: "rec-status", "aria-live": "polite", hidden: true });

    if (recSupported) {
      recToggle = h("input", { type: "checkbox", id: "record-toggle", checked: recordingOn });
      recToggle.addEventListener("change", () => {
        recordingOn = Boolean(recToggle?.checked);
        if (recordingOn) {
          if (timer && timer.phase === "answering") void startRecording();
        } else if (recorder) {
          recorder.cancel();
          recorder = null;
          updateRecordingStatus("idle");
          setLiveNote("녹음을 취소했어요.");
        }
      });
    }
    if (!pairMode && supportsWakeLock()) {
      wakeToggle = h("input", { type: "checkbox", id: "wake-toggle", checked: wakeLockOn });
      wakeToggle.addEventListener("change", () => {
        wakeLockOn = Boolean(wakeToggle?.checked);
        if (wakeLockOn) void acquireWakeLock();
        else releaseWakeLock();
      });
    }

    const stage = h(
      "article",
      { class: `question-stage ${mock ? "stage-mock" : "stage-solo"}` },
      h(
        "div",
        { class: "q-meta" },
        categoryBadge(q.category),
        h("span", { class: "q-count" }, `질문 ${index + 1} / ${session.questions.length}`),
      ),
      h("h1", { class: "q-big", tabindex: "-1" }, q.text),
      h("p", { class: "q-intent" }, h("span", { class: "meta-label" }, "의도"), q.intent),
      h("p", { class: "q-starhint" }, h("span", { class: "meta-label" }, "STAR 힌트"), q.starHint),
    );

    const showOptions = !pairMode && Boolean(recToggle || wakeToggle);
    const el = h(
      "section",
      {
        class: `interview-screen mode-${mock ? "mock" : "solo"}${pairMode ? " pair-interviewer" : ""}`,
        "aria-label": pairMode
          ? "짝 면접관 모드 면접관 화면"
          : mock
            ? "모의 면접관 모드"
            : "혼자 연습 모드",
      },
      h(
        "header",
        { class: "iv-top" },
        h(
          "p",
          { class: "iv-progress" },
          h("strong", null, pairMode ? "짝 면접관" : mock ? "모의 면접관" : "혼자 연습"),
          pairMode ? " · 면접관 화면 · " : " · ",
          INTERVIEW_TYPE_LABELS[session.config.interviewType],
          " · ",
          h("span", null, `${index + 1} / ${session.questions.length}`),
        ),
        ttsBtn,
      ),
      stage,
      timerPanel,
      h("div", { class: "iv-controls" }, skipBtn, answerBtn),
      h(
        "p",
        { class: "iv-shortcut-hint" },
        "키보드: Enter — 준비 건너뛰기 / 답변 마치기",
      ),
      showOptions
        ? h(
            "div",
            { class: "iv-options" },
            recToggle
              ? h(
                  "label",
                  { class: "check-label", for: "record-toggle" },
                  recToggle,
                  h("span", null, "녹음하며 연습 ", h("small", { class: "muted" }, "(기기에만 임시 저장)")),
                )
              : null,
            wakeToggle
              ? h(
                  "label",
                  { class: "check-label", for: "wake-toggle" },
                  wakeToggle,
                  h("span", null, "화면 켜짐 유지 ", h("small", { class: "muted" }, "(지원 시)")),
                )
              : null,
          )
        : null,
      recNote,
      recStatus,
    );

    const refs: LiveRefs = {
      timerPanel,
      digits,
      clockLabel,
      bar,
      barFill,
      banner,
      marker,
      overtime,
      answerBtn,
      skipBtn,
      recStatus,
      recToggle,
      recNote,
      wakeToggle,
    };
    return { el, refs };
  }

  function mount(screenEl: HTMLElement): void {
    clear(root);
    delete root.dataset.handoff;
    root.append(screenEl);
  }

  /** 짝 면접관 모드: 면접관/지원자에게 기기를 건네는 인계 화면 */
  function renderHandoff(kind: "interviewer" | "candidate"): void {
    phase = kind === "interviewer" ? "handoff-interviewer" : "handoff-candidate";
    viewToken += 1;
    reviewCleanup?.();
    reviewCleanup = null;
    releaseAi();
    liveRefs = null;
    timer = null;
    root.dataset.handoff = kind;
    const isInterviewer = kind === "interviewer";
    const titleId = "handoff-title";
    const actionBtn = h(
      "button",
      {
        type: "button",
        id: isInterviewer ? "pair-start-btn" : "pair-review-start-btn",
        class: "btn btn-primary btn-large btn-pulse",
      },
      isInterviewer ? "질문 시작" : "지원자 작성 시작",
      icon("arrow-right", 18),
    );
    actionBtn.addEventListener("click", () => {
      if (isInterviewer) startLive();
      else renderReview();
    });
    const screen = h(
      "section",
      {
        class: `handoff-screen handoff-${kind}`,
        "aria-labelledby": titleId,
        "data-handoff": kind,
      },
      h(
        "header",
        { class: "iv-top" },
        h(
          "p",
          { class: "iv-progress" },
          h("strong", null, "짝 면접관 모드"),
          " · ",
          h("span", null, `${index + 1} / ${session.questions.length}`),
        ),
      ),
      h(
        "article",
        { class: "handoff-card card" },
        h(
          "div",
          { class: "q-meta" },
          h("span", { class: "badge badge-optional" }, isInterviewer ? "면접관 화면" : "지원자 화면"),
          h("span", { class: "q-count" }, `질문 ${index + 1} / ${session.questions.length}`),
        ),
        h(
          "h1",
          { id: titleId, class: "handoff-title", tabindex: "-1" },
          isInterviewer ? "면접관에게 기기를 건네주세요" : "지원자에게 기기를 건네주세요",
        ),
        h(
          "p",
          { class: "handoff-desc" },
          isInterviewer
            ? "질문을 소리 내어 읽어 주고, 준비 시간 뒤 타이머가 흐르면 답변이 끝날 때 '답변 마치기'를 눌러 주세요. 면접관 화면에는 질문·타이머만 있고 평가표는 없어요."
            : "이제 답변 메모·STAR 자기점검·자기 리뷰는 지원자가 직접 작성해요. 면접관은 잠시 자리를 비켜 주세요.",
        ),
        h(
          "p",
          { class: "hint" },
          isInterviewer
            ? "지원자에게 화면을 보여 주지 않도록 해 주세요. 답변 정리는 다음 화면에서 지원자가 직접 해요."
            : "질문·답변 시간은 이미 기록돼 있어요. 작성이 끝나면 '다음 질문'으로 넘어가요.",
        ),
        h("div", { class: "handoff-actions" }, actionBtn),
      ),
    );
    mount(screen);
    focusSoon(screen.querySelector<HTMLElement>(".handoff-title"));
  }

  function startLive(): void {
    phase = "live";
    viewToken += 1;
    reviewCleanup?.();
    reviewCleanup = null;
    releaseAi();
    liveRefs = null;
    lastDigitsText = "";
    lastLabelText = "";
    lastBarPct = -1;
    finishing = false;
    expiredHandled = false;
    overtime10Announced = false;
    announced30 = false;
    announced10 = false;
    setRecording(null);

    const now = Date.now();
    prepStartedAt = now;
    prepUsed = 0;
    session.currentIndex = index;
    timer = startAnswerTimer(session.config.answerSec, now, session.config.prepSec);
    const { el: screenEl, refs } = buildLiveScreen();
    liveRefs = refs;
    if (timer.phase === "prep") {
      refs.banner.textContent = "준비 시간이에요. 질문을 읽고 답변을 정리해 보세요.";
    }
    mount(screenEl);

    if (timer.phase === "answering") {
      // 준비 시간 0초: 곧바로 답변 시작
      refs.banner.textContent = "답변을 시작하세요!";
      refs.skipBtn.hidden = true;
      refs.answerBtn.hidden = false;
      if (recordingOn) void startRecording();
      if (wakeLockOn) void acquireWakeLock();
    }
    tick();
    tickInterval = window.setInterval(tick, 250);

    if (shouldAutoRead() && autoReadDoneFor !== currentQuestion().id) {
      autoReadDoneFor = currentQuestion().id;
      readQuestion();
    }
    focusSoon(screenEl.querySelector<HTMLElement>(".q-big"));
  }

  async function finishCurrentAnswer(): Promise<void> {
    if (finishing || !timer || timer.phase !== "answering" || phase !== "live") return;
    finishing = true;
    if (tickInterval != null) {
      clearInterval(tickInterval);
      tickInterval = null;
    }
    const finished = finishAnswer(timer, Date.now());
    timer = finished.timer;
    await stopAndSaveRecording();
    if (destroyed) return;
    const run = currentRun();
    run.prepUsedSec = prepUsed;
    run.answerElapsedSec = finished.elapsedSec;
    run.overtimeSec = finished.overtimeSec;
    run.answered = true;
    session.currentIndex = index;
    session.updatedAt = Date.now();
    persistDraft(session, true);
    releaseWakeLock();
    cancelSpeech();
    finishing = false;
    liveRefs = null;
    if (pairMode) {
      // 면접관이 답변을 마치면 지원자에게 기기를 건넨다.
      renderHandoff("candidate");
      return;
    }
    phase = "review";
    renderReview();
    focusSoon(root.querySelector<HTMLElement>(".question-recap h1"));
  }

  function cleanupLive(): void {
    if (tickInterval != null) {
      clearInterval(tickInterval);
      tickInterval = null;
    }
    if (recorder) {
      recorder.cancel();
      recorder = null;
    }
    liveRefs = null;
    timer = null;
  }

  /* ---------- AI 피드백 ---------- */

  function releaseAi(): void {
    if (aiAbort) {
      try {
        aiAbort.abort();
      } catch {
        // 무시
      }
      aiAbort = null;
    }
    aiLoading = false;
  }

  /* ---------- 답변 메모·STAR·리뷰 화면 ---------- */

  function renderReview(): void {
    phase = "review";
    viewToken += 1;
    const token = viewToken;
    reviewCleanup?.();
    reviewCleanup = null;
    releaseAi();
    aiError = null;
    aiCollapsed = false;
    setRecording(recording); // URL 유지 (녹음이 있으면 그대로 재생)

    const q = currentQuestion();
    const run = currentRun();
    const total = session.questions.length;
    let deletedLocally = false;

    /* 답변 메모 */
    const memoInput = h("textarea", {
      id: "answer-memo",
      class: "textarea memo-input",
      rows: "7",
      maxlength: "1000",
      placeholder: "실제로 말한 답변의 핵심을 적어 보세요. 상황·행동·결과가 드러나면 좋아요.",
      "aria-describedby": "memo-count memo-hint",
    });
    memoInput.value = run.answerMemo;
    const memoCount = h("span", { id: "memo-count", class: "counter" });
    const updateMemoCount = () => {
      memoCount.textContent = `${memoInput.value.length} / 1,000자`;
    };

    /* 개인정보·위기 단어 안내 (메모 입력 중 실시간, 소프트 경고) */
    const memoPiiWarn = h(
      "p",
      { class: "memo-warning", id: "memo-pii-warning", role: "status", "aria-live": "polite", hidden: true },
      "메모에 연락처(이메일·전화번호)로 보이는 내용이 있어요. AI로 보내기 전에 지워 보는 게 좋아요.",
    );
    const memoCrisisWarn = h(
      "p",
      { class: "memo-warning memo-crisis", id: "memo-crisis-warning", role: "status", "aria-live": "polite", hidden: true },
      CRISIS_LOCAL_NOTE,
    );
    /**
     * 위기 단서가 메모에 있으면 AI 요청을 보내지 않고 로컬에서 'concern'으로 기록한다.
     * (학생이 메모를 고쳐 위기 표현이 사라지면 로컬 concern 표시도 함께 해제한다.)
     */
    function syncLocalCrisisFeedback(): void {
      const crisis = detectCrisis(run.answerMemo);
      if (crisis) {
        // 이전에 받은 일반 AI 피드백이 있어도 위기 표현이 보이면 concern으로 덮어쓴다.
        if (run.aiFeedback?.safety !== "concern") {
          run.aiFeedback = createConcernFeedback("local-safety");
        }
      } else if (run.aiFeedback?.model === "local-safety") {
        run.aiFeedback = null;
      }
    }
    function refreshMemoWarnings(): void {
      memoPiiWarn.hidden = !hasContactInfo(run.answerMemo);
      memoCrisisWarn.hidden = !detectCrisis(run.answerMemo);
    }

    /* STAR 구조화 메모 (선택): 4칸으로 나눠 쓰면 하나의 답변 메모로 자동 결합된다. */
    let starFields: StarMemoFields = emptyStarMemo();
    const starMemoFieldEls: Partial<Record<StarMemoKey, HTMLTextAreaElement>> = {};
    const starMemoPanel = h("div", { class: "star-memo-panel", id: "star-memo-panel", hidden: true });
    const starModeToggle = h("input", { type: "checkbox", id: "memo-star-mode" });
    const starModeLabel = h(
      "label",
      { class: "check-label memo-star-toggle", for: "memo-star-mode" },
      starModeToggle,
      h("span", null, "STAR 4칸으로 나눠 쓰기", h("span", { class: "legend-extra" }, " (선택)")),
    );
    function syncStarFieldEls(): void {
      for (const item of STAR_MEMO_ITEMS) {
        const el = starMemoFieldEls[item.key];
        if (el) el.value = starFields[item.key];
      }
    }
    function applyStarFieldsToMemo(): void {
      const combined = composeStructuredMemo(starFields, STAR_MEMO_MAX);
      run.answerMemo = combined;
      memoInput.value = combined;
      updateMemoCount();
      refreshHeuristics();
      refreshMemoWarnings();
      syncLocalCrisisFeedback();
      renderAiSection();
      touch();
    }
    function setStarMode(on: boolean): void {
      starModeToggle.checked = on;
      memoInput.hidden = on;
      starMemoPanel.hidden = !on;
      if (on) {
        starFields = parseStructuredMemo(run.answerMemo);
        syncStarFieldEls();
        // 기존 메모가 있으면 4칸으로 나눈 결과를 반영한다(내용은 유지).
        if (run.answerMemo.trim()) applyStarFieldsToMemo();
      } else {
        memoInput.value = run.answerMemo;
        memoInput.focus();
      }
    }
    starModeToggle.addEventListener("change", () => setStarMode(starModeToggle.checked));
    const toSingleMemoBtn = h(
      "button",
      { type: "button", class: "btn btn-small btn-secondary", id: "star-memo-to-single" },
      "한 칸 메모로 합치기",
    );
    toSingleMemoBtn.addEventListener("click", () => setStarMode(false));
    starMemoPanel.append(
      h(
        "fieldset",
        { class: "star-memo-fieldset" },
        h(
          "legend",
          null,
          "STAR 4칸 메모 ",
          h("span", { class: "legend-extra" }, "(칸에 쓰면 자동으로 하나의 답변 메모로 합쳐져요 · 합쳐서 1,000자까지)"),
        ),
        h(
          "div",
          { class: "star-memo-grid" },
          STAR_MEMO_ITEMS.map((item) => {
            const id = `star-memo-${item.key}`;
            const field = h("textarea", {
              id,
              class: "textarea star-memo-input",
              rows: "2",
              placeholder: item.placeholder,
              "aria-label": `${item.label}(${item.key.toUpperCase()}) 메모`,
            });
            starMemoFieldEls[item.key] = field;
            field.addEventListener("input", () => {
              starFields[item.key] = field.value;
              applyStarFieldsToMemo();
            });
            return h(
              "div",
              { class: "star-memo-field" },
              h(
                "label",
                { class: "label", for: id },
                h("span", { class: "star-item-key", "aria-hidden": "true" }, item.key.toUpperCase()),
                " ",
                item.label,
                " ",
                h("small", { class: "muted" }, `· ${item.desc}`),
              ),
              field,
            );
          }),
        ),
      ),
      h("div", { class: "star-memo-actions" }, toSingleMemoBtn),
    );

    const heuristicList = h("ul", { class: "heuristic-list" });
    const heuristicEmpty = h(
      "p",
      { class: "heuristic-empty muted" },
      "답변 메모를 쓰면 확인해 볼 점을 안내해 드려요.",
    );
    function refreshHeuristics(): void {
      clear(heuristicList);
      if (!run.answerMemo.trim()) {
        heuristicEmpty.hidden = false;
        return;
      }
      heuristicEmpty.hidden = true;
      const checks = heuristicChecks(run.answerMemo, q, run.overtimeSec);
      if (checks.length === 0) {
        heuristicList.append(
          h(
            "li",
            { class: "heuristic-item heuristic-ok", "data-check": "none" },
            icon("check", 16),
            h("span", null, "지금 메모에서 크게 부족한 점은 보이지 않아요. 스스로 점검한 내용을 함께 남겨 보세요."),
          ),
        );
        return;
      }
      for (const check of checks) {
        heuristicList.append(
          h(
            "li",
            { class: "heuristic-item", "data-check": check.id },
            icon("bulb", 16),
            h("span", null, check.message),
          ),
        );
      }
    }

    /* STAR */
    const starFieldset = h("fieldset", { class: "star-fieldset" });
    starFieldset.append(
      h("legend", null, "STAR 자기점검 ", h("span", { class: "legend-extra" }, "(해당하는 것을 직접 체크해요)")),
    );
    const starGrid = h("div", { class: "star-grid" });
    for (const item of STAR_ITEMS) {
      const id = `star-${item.key}`;
      const input = h("input", {
        type: "checkbox",
        id,
        name: id,
        checked: run.star[item.key],
      });
      input.addEventListener("change", () => {
        run.star[item.key] = input.checked;
        touch();
      });
      starGrid.append(
        h(
          "label",
          { class: "star-item", for: id },
          input,
          h(
            "span",
            { class: "star-item-body" },
            h("span", { class: "star-item-key", "aria-hidden": "true" }, item.letter),
            h("strong", null, item.label),
            h("small", null, item.desc),
          ),
        ),
      );
    }
    starFieldset.append(starGrid);

    /* 한 줄 자기 리뷰 */
    const selfInput = h("input", {
      id: "self-review",
      type: "text",
      class: "input",
      maxlength: "80",
      placeholder: "다음엔 이렇게 말해 볼래요",
      "aria-describedby": "self-review-count",
    });
    selfInput.value = run.selfReview;
    const selfCount = h("span", { id: "self-review-count", class: "counter" });
    const updateSelfCount = () => {
      selfCount.textContent = `${selfInput.value.length}/80자`;
    };
    selfInput.addEventListener("input", () => {
      run.selfReview = selfInput.value.slice(0, 80);
      updateSelfCount();
      touch();
    });

    /* 녹음 재생 영역 */
    const recordingArea = h("div", { class: "recording-area", hidden: true });
    function renderRecordingArea(): void {
      clear(recordingArea);
      if (!recording || !recordingUrl) {
        recordingArea.hidden = true;
        return;
      }
      recordingArea.hidden = false;
      const audio = h("audio", {
        class: "recording-audio",
        controls: true,
        src: recordingUrl,
        preload: "metadata",
        "aria-label": "답변 녹음 재생",
      });
      const playBtn = h(
        "button",
        { type: "button", class: "btn btn-small btn-secondary" },
        icon("play", 16),
        "다시 듣기",
      );
      playBtn.addEventListener("click", () => {
        try {
          audio.currentTime = 0;
          void audio.play().catch(() => {
            showToast("녹음을 재생하지 못했어요. 재생 버튼을 눌러 보세요.");
          });
        } catch {
          showToast("녹음을 재생하지 못했어요. 재생 버튼을 눌러 보세요.");
        }
      });
      const delBtn = h(
        "button",
        { type: "button", class: "btn btn-small btn-ghost btn-danger-text" },
        icon("trash", 16),
        "녹음 삭제",
      );
      delBtn.addEventListener("click", () => {
        deletedLocally = true;
        delBtn.disabled = true;
        deleteRecording(recordingKey(session.id, q.id)).catch(() => {});
        setRecording(null);
        renderRecordingArea();
        showToast("녹음을 삭제했어요.");
        focusSoon(recordingArea.hidden ? root.querySelector<HTMLElement>(".question-recap h1") : recordingArea.querySelector("button"));
      });
      recordingArea.append(
        h(
          "div",
          { class: "recording-head" },
          icon("mic", 18),
          h("strong", null, "답변 녹음 ", h("span", { class: "muted" }, "(이 기기에만 임시 저장 · AI·리포트로 보내지 않아요)")),
        ),
        audio,
        h("div", { class: "recording-actions" }, playBtn, delBtn),
        h(
          "p",
          { class: "hint" },
          getState().settings.deleteRecordingOnSave
            ? "연습을 저장하면 이 녹음은 바로 삭제돼요."
            : "이 녹음은 최대 24시간 뒤 자동으로 삭제돼요.",
        ),
      );
    }

    /* AI 섹션 */
    const aiSection = h("section", { class: "ai-section", "aria-labelledby": "ai-feedback-title" });

    function aiAvailability(): { enabled: boolean; reason: string | null } {
      if (!run.answerMemo.trim()) return { enabled: false, reason: "답변 메모를 먼저 적어 주세요." };
      if (!loadApiKey().key) {
        return { enabled: false, reason: "설정에서 Gemini API 키를 입력하면 사용할 수 있어요." };
      }
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        return { enabled: false, reason: "오프라인 상태예요. 연결되면 AI 피드백을 받을 수 있어요." };
      }
      return { enabled: true, reason: null };
    }

    function goalsRow(fb: AiFeedback): HTMLElement {
      const goals = normalizeGoals(session.nextGoals ?? []);
      const allIn = fb.improvements.every((imp) =>
        goals.some((g) => g.text === imp.trim().slice(0, 100)),
      );
      const full = goals.length >= MAX_GOALS;
      const btn = h(
        "button",
        {
          type: "button",
          class: "btn btn-small btn-primary ai-goal-btn",
          disabled: allIn || full,
        },
        "개선점을 다음 연습 목표로 담기",
      );
      btn.addEventListener("click", () => {
        const wasFocused = document.activeElement === btn;
        const res = addAiGoals(session.nextGoals ?? [], fb.improvements);
        session.nextGoals = res.goals;
        touch(true);
        if (res.added > 0) {
          showToast(`다음 연습 목표에 ${res.added}개를 담았어요. (${res.goals.length}/${MAX_GOALS})`);
        }
        renderAiSection();
        if (wasFocused) focusSoon(aiSection.querySelector<HTMLElement>(".ai-goal-btn"));
      });
      let note = `현재 목표 ${goals.length}/${MAX_GOALS}`;
      if (allIn) note = "이미 다음 연습 목표에 담았어요.";
      else if (full) note = "다음 연습 목표가 가득 찼어요 (3/3).";
      return h("div", { class: "ai-goals-row" }, btn, h("span", { class: "hint" }, note));
    }

    function renderAiSection(): void {
      clear(aiSection);
      const header = h(
        "div",
        { class: "ai-head" },
        h(
          "h2",
          { id: "ai-feedback-title", class: "ai-title", tabindex: "-1" },
          "AI 코치 피드백 ",
          h("span", { class: "badge badge-optional" }, "선택 · 참고용"),
        ),
      );

      // 안전 우려: 위기 안내만 표시하고 목표 담기를 막는다. (로컬 감지로 AI 요청 자체를 보내지 않은 경우 포함)
      if (run.aiFeedback?.safety === "concern") {
        const local = run.aiFeedback.model === "local-safety";
        aiSection.append(
          header,
          h(
            "div",
            { class: "crisis-box", role: "alert" },
            icon("alert", 20),
            h(
              "div",
              null,
              h(
                "p",
                null,
                h(
                  "strong",
                  null,
                  local
                    ? "힘든 이야기가 나와서 AI로 보내지 않았어요."
                    : "힘든 이야기가 나와서 피드백을 멈췄어요.",
                ),
              ),
              h(
                "p",
                null,
                "가까운 어른·선생님과 이야기해 주세요. 이 메모는 연습 통계나 다음 연습 목표에 반영하지 않아요.",
              ),
            ),
          ),
        );
        return;
      }

      if (run.aiFeedback && run.aiFeedback.safety === null) {
        const fb = run.aiFeedback;
        const collapseBtn = h(
          "button",
          {
            type: "button",
            class: "btn btn-small btn-ghost ai-collapse-btn",
            "aria-expanded": String(!aiCollapsed),
            "aria-controls": "ai-feedback-body",
          },
          aiCollapsed ? "펼치기" : "접기",
        );
        collapseBtn.addEventListener("click", () => {
          const wasFocused = document.activeElement === collapseBtn;
          aiCollapsed = !aiCollapsed;
          renderAiSection();
          if (wasFocused) focusSoon(aiSection.querySelector<HTMLElement>(".ai-collapse-btn"));
        });
        header.append(collapseBtn);
        const body = h(
          "div",
          { id: "ai-feedback-body", class: "ai-result", hidden: aiCollapsed },
          h("div", { class: "ai-block" }, h("h3", null, "강점"), h("ul", null, fb.strengths.map((s) => h("li", null, s)))),
          h("div", { class: "ai-block" }, h("h3", null, "더해 볼 점"), h("ul", null, fb.improvements.map((s) => h("li", null, s)))),
          h("div", { class: "ai-block" }, h("h3", null, "더 생각해 볼 질문"), h("p", { class: "ai-followup" }, fb.followUpQuestion)),
          goalsRow(fb),
        );
        aiSection.append(
          header,
          body,
          h("p", { class: "ai-disclaimer" }, "※ AI 피드백은 참고용이며 평가·합격 예측이 아닙니다. 녹음은 전송하지 않았어요."),
          h("p", { class: "ai-meta muted small" }, `모델: ${fb.model} · ${formatShortDate(fb.createdAt)}`),
        );
        return;
      }

      if (aiLoading) {
        aiSection.append(
          header,
          h(
            "div",
            { class: "ai-loading", role: "status", "aria-live": "polite" },
            h("span", { class: "spinner", "aria-hidden": "true" }),
            h("span", null, "AI 코치가 피드백을 정리하고 있어요… (최대 20초)"),
          ),
          h(
            "div",
            { class: "ai-actions" },
            h(
              "button",
              { type: "button", class: "btn btn-small btn-ghost", onclick: () => aiAbort?.abort() },
              "요청 취소",
            ),
          ),
        );
        return;
      }

      const avail = aiAvailability();
      aiSection.append(header);
      if (aiError) {
        aiSection.append(
          h(
            "div",
            {
              class: aiError.code === "aborted" ? "ai-message" : "ai-error",
              role: aiError.code === "aborted" ? "status" : "alert",
            },
            aiError.message,
          ),
        );
      }
      const askBtn = h(
        "button",
        {
          type: "button",
          class: "btn btn-secondary ai-ask-btn",
          disabled: !avail.enabled,
          onclick: () => void askAi(),
        },
        icon("sparkle", 18),
        "AI 피드백 받기 (선택)",
      );
      aiSection.append(askBtn);
      if (!avail.enabled && avail.reason) {
        aiSection.append(
          h(
            "p",
            { class: "hint ai-reason" },
            avail.reason,
            avail.reason.startsWith("설정에서")
              ? [" ", h("a", { href: "#/settings" }, "설정으로 가기")]
              : null,
          ),
        );
      }
      aiSection.append(
        h(
          "p",
          { class: "ai-disclaimer" },
          "※ 답변 메모가 있을 때만 사용할 수 있어요. 동의하면 현재 질문·직업·역량·답변 메모·STAR 체크만 Google Gemini로 전송하고, 녹음은 전송하지 않아요.",
        ),
      );
    }

    async function askAi(): Promise<void> {
      if (aiLoading) return;
      // 위기 단서가 있으면 동의 모달도 띄우지 않고 AI로 보내지 않는다.
      if (detectCrisis(run.answerMemo)) {
        run.aiFeedback = createConcernFeedback("local-safety");
        touch(true);
        renderAiSection();
        focusSoon(aiSection.querySelector<HTMLElement>(".ai-title"));
        return;
      }
      const avail = aiAvailability();
      if (!avail.enabled) {
        showToast(avail.reason ?? "지금은 AI 피드백을 사용할 수 없어요.");
        return;
      }
      const piiNote = hasContactInfo(run.answerMemo)
        ? "\n\n메모에 연락처(이메일·전화번호)로 보이는 내용이 있어요. 개인정보가 맞다면 지운 뒤 다시 시도해 주세요."
        : "";
      const ok = await openConfirm({
        title: "AI 피드백을 받을까요?",
        message:
          "현재 질문·직업·역량·답변 메모·STAR 체크가 Google Gemini로 전송돼요. 녹음은 전송하지 않아요. 이름·학교·연락처 같은 개인정보는 메모에 쓰지 마세요." +
          piiNote,
        confirmLabel: "동의하고 받기",
        cancelLabel: "취소",
      });
      if (!ok || destroyed || token !== viewToken) return;
      const apiKey = loadApiKey().key;
      if (!apiKey) {
        aiError = { code: "nokey", message: AI_ERROR_MESSAGES.nokey };
        renderAiSection();
        return;
      }
      aiLoading = true;
      aiError = null;
      aiCollapsed = false;
      const controller = new AbortController();
      aiAbort = controller;
      renderAiSection();
      focusSoon(aiSection.querySelector<HTMLElement>(".ai-title"));
      try {
        const feedback = await requestAiFeedback({
          apiKey,
          model: getState().settings.geminiModel,
          payload: buildAiPayload({
            interviewType: session.config.interviewType,
            job: session.config.job,
            competencies: session.config.competencies,
            question: q.text,
            intent: q.intent,
            answerMemo: run.answerMemo,
            star: run.star,
          }),
          signal: controller.signal,
        });
        if (destroyed || token !== viewToken) return;
        aiLoading = false;
        aiAbort = null;
        run.aiFeedback = feedback;
        touch(true);
        renderAiSection();
        focusSoon(aiSection.querySelector<HTMLElement>(".ai-title"));
        if (feedback.safety === "concern") {
          // 안전 우려 메모는 어떤 목표에도 자동 반영하지 않는다.
        } else {
          showToast("AI 코치 피드백을 받았어요. 참고용으로만 활용해요.");
        }
      } catch (err) {
        if (destroyed || token !== viewToken) return;
        aiLoading = false;
        aiAbort = null;
        if (err instanceof AiError) {
          aiError = { code: err.code, message: err.message };
        } else if (err instanceof AiFeedbackValidationError) {
          aiError = { code: "invalid", message: AI_ERROR_MESSAGES.invalid };
        } else {
          aiError = { code: "unavailable", message: AI_ERROR_MESSAGES.unavailable };
        }
        renderAiSection();
        focusSoon(
          aiSection.querySelector<HTMLElement>(".ai-ask-btn, .ai-error, .ai-message"),
        );
      }
    }

    /* 이벤트 연결 */
    memoInput.addEventListener("input", () => {
      run.answerMemo = memoInput.value.slice(0, 1000);
      updateMemoCount();
      refreshHeuristics();
      refreshMemoWarnings();
      syncLocalCrisisFeedback();
      renderAiSection();
      touch();
    });

    const onOnlineOffline = () => {
      if (!aiLoading && run.aiFeedback === null) renderAiSection();
    };
    window.addEventListener("online", onOnlineOffline);
    window.addEventListener("offline", onOnlineOffline);
    reviewCleanup = () => {
      window.removeEventListener("online", onOnlineOffline);
      window.removeEventListener("offline", onOnlineOffline);
    };

    function goToQuestion(nextIndex: number): void {
      if (nextIndex < 0 || nextIndex >= session.questions.length) return;
      reviewCleanup?.();
      reviewCleanup = null;
      releaseAi();
      setRecording(null);
      cancelSpeech();
      releaseWakeLock();
      index = nextIndex;
      session.currentIndex = index;
      session.updatedAt = Date.now();
      persistDraft(session, true);
      const nextRun = currentRun();
      if (nextRun.answered) {
        renderReview();
        focusSoon(root.querySelector<HTMLElement>(".question-recap h1"));
      } else if (pairMode) {
        autoReadDoneFor = null;
        renderHandoff("interviewer");
      } else {
        autoReadDoneFor = null;
        startLive();
      }
    }

    async function requestFinish(): Promise<void> {
      const unanswered = session.runs.filter((r) => !r.answered).length;
      const ok = await openConfirm({
        title: "연습을 마칠까요?",
        message:
          unanswered > 0
            ? `아직 답하지 않은 질문이 ${unanswered}개 있어요. 지금까지의 기록으로 리포트를 만들까요?`
            : "지금까지의 기록으로 리포트를 만들까요?",
        confirmLabel: "리포트 만들기",
        cancelLabel: "계속 연습하기",
      });
      if (!ok || destroyed) return;
      await finishPractice();
    }

    async function redoQuestion(): Promise<void> {
      const hasContent =
        run.answered ||
        run.answerElapsedSec > 0 ||
        run.answerMemo.trim().length > 0 ||
        Boolean(recording) ||
        run.selfReview.trim().length > 0 ||
        Object.values(run.star).some(Boolean) ||
        run.aiFeedback !== null;
      if (hasContent) {
        const ok = await openConfirm({
          title: "이 질문을 처음부터 다시 할까요?",
          message:
            "이 질문의 답변 시간·메모·STAR 체크·자기 리뷰·AI 피드백·녹음을 지우고 질문 처음으로 돌아가요. 되돌릴 수 없어요.",
          confirmLabel: "다시 하기",
          cancelLabel: "취소",
          danger: true,
        });
        if (!ok || destroyed) return;
      }
      reviewCleanup?.();
      reviewCleanup = null;
      releaseAi();
      cancelSpeech();
      setRecording(null);
      try {
        await deleteRecording(recordingKey(session.id, q.id));
      } catch {
        // 녹음이 없거나 저장소를 못 써도 다시 하기는 진행한다.
      }
      session.runs[index] = {
        questionId: q.id,
        prepUsedSec: 0,
        answerElapsedSec: 0,
        overtimeSec: 0,
        answerMemo: "",
        star: { s: false, t: false, a: false, r: false },
        selfReview: "",
        aiFeedback: null,
        answered: false,
      };
      session.updatedAt = Date.now();
      persistDraft(session, true);
      autoReadDoneFor = null;
      if (pairMode) renderHandoff("interviewer");
      else startLive();
    }

    /* 리뷰 화면 조립 */
    const elapsed = run.answerElapsedSec;
    const summary = h(
      "p",
      { class: `answer-summary ${run.overtimeSec > 0 ? "has-overtime" : ""}` },
      icon("clock", 18),
      h(
        "span",
        null,
        `답변 시간 ${elapsed}초 · `,
        run.overtimeSec > 0 ? `시간 초과 +${run.overtimeSec}초` : "시간 초과 없음",
        run.prepUsedSec > 0 ? ` · 준비 ${run.prepUsedSec}초 사용` : "",
      ),
    );

    const prevBtn =
      index > 0
        ? h(
            "button",
            { type: "button", class: "btn btn-ghost", onclick: () => goToQuestion(index - 1) },
            icon("arrow-left", 18),
            "이전 질문",
          )
        : null;
    const isLast = index === total - 1;
    const finishEarlyBtn = h(
      "button",
      { type: "button", class: "btn btn-ghost", onclick: () => void requestFinish() },
      isLast ? "연습 마치기" : "여기서 연습 마치기",
    );
    const nextBtn = isLast
      ? h(
          "button",
          {
            type: "button",
            class: "btn btn-primary btn-large btn-pulse next-btn",
            onclick: () => void requestFinish(),
          },
          "연습 마치기",
          icon("check", 18),
        )
      : h(
          "button",
          {
            type: "button",
            class: "btn btn-primary btn-large btn-pulse next-btn",
            onclick: () => goToQuestion(index + 1),
          },
          "다음 질문",
          icon("arrow-right", 18),
        );

    const focusGoals = (session.focusGoals ?? []).filter((g) => g.text);
    const focusStrip =
      focusGoals.length > 0
        ? h(
            "div",
            { class: "focus-goals-strip", role: "group", "aria-label": "이번 연습에서 확인할 목표" },
            h(
              "p",
              { class: "focus-goals-strip-title" },
              icon("target", 16),
              "이번 연습에서 확인할 목표",
            ),
            h(
              "ul",
              null,
              focusGoals.map((g) => h("li", null, g.text)),
            ),
          )
        : null;

    const screen = h(
      "section",
      { class: "review-screen", "aria-label": "답변 메모와 자기점검" },
      h(
        "header",
        { class: "iv-top" },
        h(
          "p",
          { class: "iv-progress" },
          h("strong", null, "답변 정리"),
          pairMode ? " · 지원자 화면 · " : " · ",
          h("span", null, `질문 ${index + 1} / ${total}`),
        ),
        h(
          "button",
          { type: "button", class: "btn btn-small btn-ghost redo-btn", onclick: () => void redoQuestion() },
          icon("refresh", 16),
          "이 질문 다시 하기",
        ),
      ),
      focusStrip,
      h(
        "article",
        { class: "question-recap card" },
        h(
          "div",
          { class: "q-meta" },
          categoryBadge(q.category),
          h("span", { class: "q-count" }, `질문 ${index + 1} / ${total}`),
        ),
        h("h1", { class: "recap-text", tabindex: "-1" }, q.text),
        h("p", { class: "q-intent" }, h("span", { class: "meta-label" }, "의도"), q.intent),
        summary,
      ),
      recordingArea,
      h(
        "div",
        { class: "memo-block" },
        h(
          "div",
          { class: "label-row" },
          h("label", { class: "label", for: "answer-memo" }, "답변 메모 ", h("span", { class: "legend-extra" }, "(말한 내용의 핵심만 메모해도 좋아요)")),
          memoCount,
        ),
        h("div", { class: "memo-mode-row" }, starModeLabel),
        memoInput,
        starMemoPanel,
        memoPiiWarn,
        memoCrisisWarn,
        h(
          "p",
          { id: "memo-hint", class: "hint" },
          "녹음을 받아쓰지 않아요. 여기 적은 메모만 AI 피드백에 사용돼요.",
        ),
      ),
      starFieldset,
      h(
        "div",
        { class: "self-review-block" },
        h(
          "div",
          { class: "label-row" },
          h("label", { class: "label", for: "self-review" }, "한 줄 자기 리뷰 ", h("span", { class: "legend-extra" }, "(선택 · 다음엔 이렇게 말해 볼래요)")),
          selfCount,
        ),
        selfInput,
      ),
      h(
        "section",
        { class: "heuristic card", "aria-labelledby": "heuristic-title" },
        h("h2", { id: "heuristic-title", class: "heuristic-title" }, icon("bulb", 18), "확인해 볼 점"),
        heuristicEmpty,
        heuristicList,
        h("p", { class: "hint heuristic-note" }, "이 확인은 참고용이며 정확한 평가가 아니에요. 점수나 통계로 저장되지 않아요."),
      ),
      aiSection,
      h(
        "div",
        { class: "review-actions" },
        prevBtn,
        h("div", { class: "review-actions-main" }, isLast ? null : finishEarlyBtn, nextBtn),
      ),
    );

    mount(screen);
    updateMemoCount();
    updateSelfCount();
    refreshHeuristics();
    refreshMemoWarnings();
    syncLocalCrisisFeedback();
    renderRecordingArea();
    renderAiSection();

    // 바로 전에 답한 질문이면 방금 저장한 녹음이 있다. 이전 질문으로 돌아온 경우 IDB에서 불러온다.
    if (!recording) {
      const key = recordingKey(session.id, q.id);
      getRecording(key)
        .then((rec) => {
          if (destroyed || token !== viewToken || deletedLocally || !rec) return;
          setRecording({ blob: rec.blob, mime: rec.mime, durationSec: rec.durationSec });
          renderRecordingArea();
        })
        .catch(() => {});
    }
  }

  /* ---------- 연습 마치기 ---------- */

  async function finishPractice(): Promise<void> {
    cleanupLive();
    reviewCleanup?.();
    reviewCleanup = null;
    releaseAi();
    cancelSpeech();
    releaseWakeLock();
    if (recorder) {
      recorder.cancel();
      recorder = null;
    }
    session.completed = true;
    session.updatedAt = Date.now();
    delete session.currentIndex;

    let savedSession: PracticeSession;
    try {
      const result = await saveCompletedSession(session);
      if (!result.saved) {
        // 기록 20개 정리 확인을 취소한 경우: 연습 화면에 그대로 머문다.
        session.completed = false;
        session.currentIndex = index;
        persistDraft(session, true);
        return;
      }
      savedSession = result.session;
      if (result.trimmedCount > 0) {
        showToast(`가장 오래된 연습 기록 ${result.trimmedCount}개를 정리하고 저장했어요.`);
      }
    } catch {
      savedSession = { ...session };
      showToast("연습 기록을 저장하지 못했어요. 리포트는 지금 화면에서 볼 수 있어요.");
    }

    if (getState().settings.deleteRecordingOnSave) {
      try {
        await deleteRecordingsBySession(savedSession.id);
      } catch {
        // 무시
      }
    }
    setState({ activeSession: savedSession });
    destroyed = true;
    // 세션 ID를 주소에 남겨 새로고침해도 저장된 리포트를 다시 불러올 수 있게 한다.
    navigate(`/report/${encodeURIComponent(savedSession.id)}`);
  }

  /* ---------- 전역 이벤트 ---------- */

  const onBeforeUnload = (e: BeforeUnloadEvent) => {
    if (!session.completed) {
      e.preventDefault();
      e.returnValue = "";
    }
  };
  const onVisibility = () => {
    if (document.visibilityState === "visible") {
      if (phase === "live" && timer && timer.phase !== "done") tick();
      if (
        phase === "live" &&
        wakeLockOn &&
        !wakeLock &&
        liveRefs?.timerPanel.dataset.phase === "answering"
      ) {
        void acquireWakeLock();
      }
    }
  };
  // 키보드 단축키: Enter — 준비 건너뛰기 / 답변 마치기 (버튼·입력칸에 포커스가 없을 때만)
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.defaultPrevented || e.isComposing) return;
    if (destroyed || phase !== "live" || !timer || !liveRefs) return;
    if (document.body.classList.contains("modal-open")) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest("button, a, input, select, textarea, summary, [role='button']")) return;
    if (timer.phase === "prep") {
      e.preventDefault();
      skipPreparation();
    } else if (timer.phase === "answering" && !finishing) {
      e.preventDefault();
      void finishCurrentAnswer();
    }
  };
  document.addEventListener("keydown", onKeyDown);
  window.addEventListener("beforeunload", onBeforeUnload);
  document.addEventListener("visibilitychange", onVisibility);

  // 첫 화면
  if (phase === "review") {
    renderReview();
    focusSoon(root.querySelector<HTMLElement>(".question-recap h1"));
  } else if (phase === "handoff-interviewer") {
    renderHandoff("interviewer");
  } else {
    startLive();
  }

  return {
    el: root,
    destroy: () => {
      const wasDestroyed = destroyed;
      destroyed = true;
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("keydown", onKeyDown);
      if (wasDestroyed) return;
      cleanupLive();
      reviewCleanup?.();
      reviewCleanup = null;
      releaseAi();
      cancelSpeech();
      releaseWakeLock();
      revokeRecordingUrl();
      if (!session.completed) {
        session.currentIndex = index;
        persistDraft(session, true);
      }
    },
  };
}
