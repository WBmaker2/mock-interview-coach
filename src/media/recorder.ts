/** 선택 음성 녹음 래퍼 — MediaRecorder, 기기 안에서만 사용 (서버 전송 없음) */

export type RecorderErrorCode = "unsupported" | "denied" | "failed";

export class RecorderError extends Error {
  code: RecorderErrorCode;
  constructor(code: RecorderErrorCode, message: string) {
    super(message);
    this.name = "RecorderError";
    this.code = code;
  }
}

export function isRecordingSupported(): boolean {
  return (
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== "undefined"
  );
}

const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

export function pickRecorderMime(): string {
  if (typeof MediaRecorder === "undefined") return "";
  for (const mime of MIME_CANDIDATES) {
    try {
      if (typeof MediaRecorder.isTypeSupported !== "function" || MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // 다음 후보 시도
    }
  }
  return "";
}

export type RecordedAudio = { blob: Blob; mime: string; durationSec: number };

export class VoiceRecorder {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: BlobPart[] = [];
  private fallbackMime = "";
  private startedAt = 0;
  private stopping: Promise<RecordedAudio | null> | null = null;

  get active(): boolean {
    return this.recorder !== null && this.recorder.state === "recording";
  }

  async start(): Promise<void> {
    if (!isRecordingSupported()) {
      throw new RecorderError("unsupported", "이 브라우저는 녹음을 지원하지 않아요.");
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const name = (err as { name?: string })?.name ?? "";
      const denied = ["NotAllowedError", "SecurityError", "NotFoundError", "NotReadableError", "PermissionDeniedError"];
      throw new RecorderError(
        denied.includes(name) ? "denied" : "failed",
        denied.includes(name)
          ? "마이크 권한이 없어 녹음 없이 진행할게요."
          : "마이크를 시작하지 못해 녹음 없이 진행할게요.",
      );
    }

    const mime = pickRecorderMime();
    let recorder: MediaRecorder;
    try {
      recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    } catch {
      try {
        recorder = new MediaRecorder(stream);
      } catch {
        stream.getTracks().forEach((t) => t.stop());
        throw new RecorderError("unsupported", "이 브라우저는 녹음을 지원하지 않아요.");
      }
    }

    this.stream = stream;
    this.recorder = recorder;
    this.fallbackMime = mime || recorder.mimeType || "audio/webm";
    this.chunks = [];
    this.stopping = null;
    recorder.ondataavailable = (ev: BlobEvent) => {
      if (ev.data && ev.data.size > 0) this.chunks.push(ev.data);
    };
    recorder.start();
    this.startedAt = Date.now();
  }

  /** 녹음을 멈추고 결과를 돌려준다. 녹음 중이 아니면 null. */
  stop(): Promise<RecordedAudio | null> {
    if (this.stopping) return this.stopping;
    const recorder = this.recorder;
    if (!recorder || recorder.state === "inactive") {
      this.cleanupStream();
      this.recorder = null;
      return Promise.resolve(null);
    }
    const mime = this.fallbackMime;
    const durationSec = Math.max(0, Math.round((Date.now() - this.startedAt) / 1000));
    this.stopping = new Promise<RecordedAudio | null>((resolve) => {
      const finish = () => {
        const blob = new Blob(this.chunks, { type: mime });
        this.cleanupStream();
        this.recorder = null;
        this.chunks = [];
        resolve(blob.size > 0 ? { blob, mime, durationSec } : null);
      };
      recorder.onstop = finish;
      recorder.onerror = finish;
      try {
        recorder.stop();
      } catch {
        finish();
      }
    });
    return this.stopping;
  }

  /** 녹음을 버리고 마이크를 정리한다. */
  cancel(): void {
    const recorder = this.recorder;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.onstop = null;
        recorder.ondataavailable = null;
        recorder.stop();
      } catch {
        // 무시
      }
    }
    this.chunks = [];
    this.recorder = null;
    this.stopping = null;
    this.cleanupStream();
  }

  private cleanupStream(): void {
    try {
      this.stream?.getTracks().forEach((t) => t.stop());
    } catch {
      // 무시
    }
    this.stream = null;
  }
}

export function recordingKey(sessionId: string, questionId: string): string {
  return `${sessionId}:${questionId}`;
}
