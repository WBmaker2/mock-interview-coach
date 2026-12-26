import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  MAX_COMPLETED_SESSIONS,
  cleanupOldDrafts,
  cleanupOldRecordings,
  clearAllData,
  countCompletedSessions,
  countRecordings,
  deleteAllRecordings,
  deleteDbForTests,
  deleteRecording,
  deleteRecordingsBySession,
  deleteSession,
  getRecording,
  getSession,
  listAllSessions,
  listCompletedSessions,
  listDrafts,
  listRecordings,
  putRecording,
  putSession,
  trimCompletedSessions,
} from "../../src/storage/idb";
import type { PracticeSession, RecordingMeta } from "../../src/domain/types";
import { createSession } from "../../src/app/session-service";

const DAY = 24 * 60 * 60 * 1000;

function makeSession(id: string, createdAt: number, completed = true): PracticeSession {
  const base = createSession(
    {
      interviewType: "career",
      job: "간호사",
      postingText: "",
      postingPublicConfirmed: false,
      competencies: ["배려"],
      answerSec: 60,
      prepSec: 15,
      questionCount: 5,
      mockInterviewer: true,
      tts: true,
      chime: true,
      variant: 0,
    },
    [
      {
        id: `${id}-q1`,
        source: "bank",
        bankQuestionId: "common-mot-01",
        category: "motivation",
        text: "간호사에 지원한 이유는 무엇인가요?",
        intent: "지원 동기와 직무 이해",
        starHint: "지원 계기와 나의 경험을 연결해 보세요",
        tags: ["전문성"],
        jobFamily: "healthcare",
      },
    ],
  );
  return { ...base, id, createdAt, updatedAt: createdAt + 5, completed };
}

function makeRecording(key: string, createdAt: number): RecordingMeta {
  return {
    key,
    blob: new Blob(["audio-bytes"], { type: "audio/webm" }),
    mime: "audio/webm",
    durationSec: 12,
    createdAt,
  };
}

beforeEach(async () => {
  await deleteDbForTests();
});

afterEach(async () => {
  await deleteDbForTests();
});

describe("세션 저장소", () => {
  it("세션을 저장하고 최신순으로 불러온다", async () => {
    await putSession(makeSession("a", 1000));
    await putSession(makeSession("b", 3000));
    await putSession(makeSession("c", 2000));
    const all = await listAllSessions();
    expect(all.map((s) => s.id)).toEqual(["b", "c", "a"]);
    expect((await getSession("c"))?.createdAt).toBe(2000);
    expect(await getSession("없음")).toBeUndefined();
  });

  it("완료 세션과 미완료 초안을 구분한다", async () => {
    await putSession(makeSession("done", 3000, true));
    await putSession(makeSession("draft", 2000, false));
    expect((await listCompletedSessions()).map((s) => s.id)).toEqual(["done"]);
    expect((await listDrafts()).map((s) => s.id)).toEqual(["draft"]);
    expect(await countCompletedSessions()).toBe(1);
  });

  it("세션을 삭제하면 연결된 녹음(sessionId:*)도 함께 삭제한다", async () => {
    await putSession(makeSession("s1", 1000));
    await putSession(makeSession("s2", 2000));
    await putRecording(makeRecording("s1:q1", 1000));
    await putRecording(makeRecording("s2:q1", 1000));
    await deleteSession("s1");
    expect(await getSession("s1")).toBeUndefined();
    expect(await getRecording("s1:q1")).toBeUndefined();
    expect(await getRecording("s2:q1")).toBeDefined();
    // s2:q1의 세션 ID 일부만 겹치는 경우를 막기 위해 prefix는 "s2:"까지 확인
    await putRecording(makeRecording("s20:q1", 1000));
    await deleteSession("s2");
    expect(await getRecording("s20:q1")).toBeDefined();
  });

  it("완료 세션이 20개를 넘으면 오래된 것부터 정리한다", async () => {
    for (let i = 0; i < 23; i++) {
      await putSession(makeSession(`s${String(i).padStart(2, "0")}`, 1000 + i * 1000, true));
    }
    await putRecording(makeRecording("s00:q1", 1000));
    await putRecording(makeRecording("s22:q1", 1000));
    expect(await countCompletedSessions()).toBe(23);
    const removed = await trimCompletedSessions(MAX_COMPLETED_SESSIONS);
    expect(removed).toEqual(["s00", "s01", "s02"]);
    const remaining = await listCompletedSessions();
    expect(remaining).toHaveLength(20);
    expect(remaining[0].id).toBe("s22");
    expect(remaining[19].id).toBe("s03");
    expect(await getRecording("s00:q1")).toBeUndefined();
    expect(await getRecording("s22:q1")).toBeDefined();
    // 20개 이하일 때는 아무것도 지우지 않는다
    expect(await trimCompletedSessions(MAX_COMPLETED_SESSIONS)).toEqual([]);
  });

  it("7일 지난 미완료 초안만 정리한다", async () => {
    const now = 100 * DAY;
    await putSession(makeSession("old-draft", now - 8 * DAY, false));
    await putSession(makeSession("fresh-draft", now - 2 * DAY, false));
    await putSession(makeSession("old-done", now - 30 * DAY, true));
    await putRecording(makeRecording("old-draft:q1", now - 8 * DAY));
    const removed = await cleanupOldDrafts(now);
    expect(removed).toBe(1);
    expect(await getSession("old-draft")).toBeUndefined();
    expect(await getRecording("old-draft:q1")).toBeUndefined();
    expect(await getSession("fresh-draft")).toBeDefined();
    expect(await getSession("old-done")).toBeDefined();
  });
});

describe("녹음 저장소 (기기 전용 임시)", () => {
  it("Blob과 메타를 저장·조회·삭제한다", async () => {
    const rec = makeRecording("sess:q1", 5000);
    await putRecording(rec);
    const got = await getRecording("sess:q1");
    expect(got?.key).toBe("sess:q1");
    expect(got?.mime).toBe("audio/webm");
    expect(got?.durationSec).toBe(12);
    expect(got?.createdAt).toBe(5000);
    expect(await got?.blob.text()).toBe("audio-bytes");
    expect(await countRecordings()).toBe(1);
    await deleteRecording("sess:q1");
    expect(await getRecording("sess:q1")).toBeUndefined();
    expect(await countRecordings()).toBe(0);
  });

  it("24시간이 지난 임시 녹음만 자동 정리한다", async () => {
    const now = 100 * DAY;
    await putRecording(makeRecording("old", now - 25 * 60 * 60 * 1000));
    await putRecording(makeRecording("edge", now - 23 * 60 * 60 * 1000));
    await putRecording(makeRecording("new", now - 1000));
    const removed = await cleanupOldRecordings(now);
    expect(removed).toBe(1);
    expect((await listRecordings()).map((r) => r.key).sort()).toEqual(["edge", "new"]);
  });

  it("세션 ID로 연결된 녹음만 지운다", async () => {
    await putRecording(makeRecording("s1:q1", 1));
    await putRecording(makeRecording("s1:q2", 2));
    await putRecording(makeRecording("s2:q1", 3));
    expect(await deleteRecordingsBySession("s1")).toBe(2);
    expect((await listRecordings()).map((r) => r.key)).toEqual(["s2:q1"]);
  });

  it("전체 삭제는 세션·녹음을 모두 비운다", async () => {
    await putSession(makeSession("s1", 1000));
    await putRecording(makeRecording("s1:q1", 1000));
    await deleteAllRecordings();
    expect(await countRecordings()).toBe(0);
    expect(await countCompletedSessions()).toBe(1);
    await putRecording(makeRecording("s1:q1", 1000));
    await clearAllData();
    expect(await listAllSessions()).toEqual([]);
    expect(await listRecordings()).toEqual([]);
  });
});
