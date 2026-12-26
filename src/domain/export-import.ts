import { MAX_COMPLETED_SESSIONS } from "../storage/idb";
import { migrateSession } from "./migrations";
import { formatDateLabel } from "./text";
import type { PracticeSession } from "./types";

export const EXPORT_FORMAT = "mock-interview-coach";
export const EXPORT_VERSION = 1;
export const EXPORT_PROMPTS_VERSION = 1;

export type ExportData = {
  format: typeof EXPORT_FORMAT;
  version: number;
  exportedAt: number;
  sessions: PracticeSession[];
  promptsVersion: number;
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** 내보내기용 세션: 초안 인덱스·공고 원문을 제거하고 완료 세션으로 정리한다. (키·녹음은 원래 세션에 없다) */
export function sanitizeSessionForExport(session: PracticeSession): PracticeSession {
  const normalized = migrateSession(session);
  if (!normalized) throw new Error("세션을 정리하지 못했어요.");
  const { currentIndex: _currentIndex, ...rest } = normalized;
  void _currentIndex;
  // 공고 원문 필드는 아예 빼고 내보낸다(가져올 때 migrateSession이 빈 값으로 채운다).
  const {
    postingText: _postingText,
    postingPublicConfirmed: _postingPublicConfirmed,
    ...safeConfig
  } = rest.config;
  void _postingText;
  void _postingPublicConfirmed;
  return {
    ...rest,
    completed: true,
    config: safeConfig as PracticeSession["config"],
  };
}

/** 완료된 연습 기록만 내보내기 데이터로 만든다. 초안·녹음·API 키·공고 원문은 포함하지 않는다. */
export function buildExportData(
  sessions: PracticeSession[],
  now = Date.now(),
): ExportData {
  const completed = sessions
    .filter((s) => s.completed)
    .map((s) => sanitizeSessionForExport(s))
    .sort((a, b) => b.createdAt - a.createdAt);
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: now,
    sessions: completed,
    promptsVersion: EXPORT_PROMPTS_VERSION,
  };
}

export function exportFileName(now = Date.now()): string {
  return `mock-interview-coach-${formatDateLabel(now).replace(/-/g, "")}.json`;
}

export type ImportValidation = {
  ok: boolean;
  sessions: PracticeSession[];
  skippedDrafts: number;
  errors: string[];
};

/** 가져온 JSON의 형식·버전·세션 스키마를 검증한다. 초안(completed:false)은 건너뛴다. */
export function validateImportData(raw: unknown): ImportValidation {
  const fail = (errors: string[], skippedDrafts = 0): ImportValidation => ({
    ok: false,
    sessions: [],
    skippedDrafts,
    errors,
  });
  if (!isRecord(raw)) return fail(["JSON 최상위가 객체가 아니에요."]);
  const errors: string[] = [];
  if (raw.format !== EXPORT_FORMAT) errors.push("모의 면접 코치 내보내기 파일이 아니에요(format 불일치).");
  if (raw.version !== EXPORT_VERSION) errors.push(`지원하지 않는 파일 버전이에요 (version ${String(raw.version)}).`);
  if (!Array.isArray(raw.sessions)) errors.push("sessions 배열이 없어요.");
  if (errors.length > 0) return fail(errors);

  const sessions: PracticeSession[] = [];
  let skippedDrafts = 0;
  const seen = new Set<string>();
  (raw.sessions as unknown[]).forEach((item, idx) => {
    const session = migrateSession(item);
    if (!session) {
      errors.push(`${idx + 1}번째 기록의 형식이 올바르지 않아요.`);
      return;
    }
    if (!session.completed) {
      skippedDrafts += 1;
      return;
    }
    if (seen.has(session.id)) {
      errors.push(`${idx + 1}번째 기록의 id가 파일 안에서 중복돼요.`);
      return;
    }
    seen.add(session.id);
    sessions.push(session);
  });
  if (errors.length > 0) return fail(errors.slice(0, 6), skippedDrafts);
  return { ok: true, sessions, skippedDrafts, errors: [] };
}

export type MergeResult = {
  kept: PracticeSession[];
  trimmed: PracticeSession[];
  added: number;
  duplicates: number;
  overflow: number;
};

/**
 * 기존 기록과 가져온 기록을 합친다.
 * 같은 id는 건너뛰고, 최신순으로 정렬해 max개만 남긴다(넘치는 오래된 기록은 trimmed로 돌려준다).
 */
export function mergeImportedSessions(
  existing: PracticeSession[],
  imported: PracticeSession[],
  max = MAX_COMPLETED_SESSIONS,
): MergeResult {
  const ids = new Set(existing.map((s) => s.id));
  const unique: PracticeSession[] = [];
  let duplicates = 0;
  for (const session of imported) {
    if (ids.has(session.id)) {
      duplicates += 1;
      continue;
    }
    ids.add(session.id);
    unique.push({ ...session, completed: true });
  }
  const combined = [...existing, ...unique].sort((a, b) => b.createdAt - a.createdAt);
  return {
    kept: combined.slice(0, max),
    trimmed: combined.slice(max),
    added: unique.length,
    duplicates,
    overflow: Math.max(0, combined.length - max),
  };
}
