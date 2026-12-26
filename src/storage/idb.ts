import { migrateSession } from "../domain/migrations";
import type { PracticeSession, RecordingMeta } from "../domain/types";

export const DB_NAME = "mock-interview-coach";
export const DB_VERSION = 1;
export const SESSION_STORE = "sessions";
export const RECORDING_STORE = "recordings";
export const MAX_COMPLETED_SESSIONS = 20;
export const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const RECORDING_MAX_AGE_MS = 24 * 60 * 60 * 1000;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("IndexedDB를 사용할 수 없어요."));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(SESSION_STORE)) {
          const store = db.createObjectStore(SESSION_STORE, { keyPath: "id" });
          store.createIndex("createdAt", "createdAt");
        }
        if (!db.objectStoreNames.contains(RECORDING_STORE)) {
          db.createObjectStore(RECORDING_STORE, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("IndexedDB를 열지 못했어요."));
      req.onblocked = () => reject(new Error("IndexedDB가 다른 탭에서 사용 중이에요."));
    }).catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB 요청 오류"));
  });
}

async function run<T>(
  stores: string | string[],
  mode: IDBTransactionMode,
  fn: (tx: IDBTransaction) => Promise<T> | T,
): Promise<T> {
  const db = await openDb();
  const tx = db.transaction(stores, mode);
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB 트랜잭션 오류"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB 트랜잭션이 중단됐어요."));
  });
  let result: T;
  try {
    result = await fn(tx);
  } catch (err) {
    try {
      tx.abort();
    } catch {
      // 이미 종료된 트랜잭션은 무시
    }
    throw err;
  }
  await done;
  return result;
}

function sortByCreatedDesc(sessions: PracticeSession[]): PracticeSession[] {
  return sessions.sort((a, b) => b.createdAt - a.createdAt);
}

/* ---------- 세션 ---------- */

export async function listAllSessions(): Promise<PracticeSession[]> {
  const all = await run([SESSION_STORE], "readonly", (tx) =>
    reqToPromise(tx.objectStore(SESSION_STORE).getAll() as IDBRequest<unknown[]>),
  );
  // 읽기 경로에서 항상 마이그레이션 계층을 통과시켜 새 선택 필드 기본값을 보장한다.
  const migrated = all
    .map((raw) => migrateSession(raw))
    .filter((s): s is PracticeSession => s !== null);
  return sortByCreatedDesc(migrated);
}

export async function listCompletedSessions(): Promise<PracticeSession[]> {
  return (await listAllSessions()).filter((s) => s.completed);
}

export async function listDrafts(): Promise<PracticeSession[]> {
  return (await listAllSessions()).filter((s) => !s.completed);
}

export async function getSession(id: string): Promise<PracticeSession | undefined> {
  const raw = await run([SESSION_STORE], "readonly", (tx) =>
    reqToPromise(tx.objectStore(SESSION_STORE).get(id) as IDBRequest<unknown>),
  );
  if (raw === undefined) return undefined;
  return migrateSession(raw) ?? undefined;
}

export async function putSession(session: PracticeSession): Promise<void> {
  await run([SESSION_STORE], "readwrite", (tx) =>
    reqToPromise(tx.objectStore(SESSION_STORE).put(session)),
  );
}

export const saveDraft = putSession;

/** 세션과 연결된 녹음(sessionId:*)을 함께 삭제한다. */
export async function deleteSession(id: string): Promise<void> {
  await run([SESSION_STORE, RECORDING_STORE], "readwrite", async (tx) => {
    await reqToPromise(tx.objectStore(SESSION_STORE).delete(id));
    const recStore = tx.objectStore(RECORDING_STORE);
    const prefix = `${id}:`;
    await new Promise<void>((resolve, reject) => {
      const req = recStore.openCursor();
      req.onerror = () => reject(req.error ?? new Error("녹음 정리 오류"));
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve();
          return;
        }
        const key = String(cursor.key);
        if (key.startsWith(prefix)) cursor.delete();
        cursor.continue();
      };
    });
  });
}

/** 7일이 지난 미완료 초안을 정리하고 지운 개수를 돌려준다. */
export async function cleanupOldDrafts(now = Date.now(), maxAgeMs = DRAFT_MAX_AGE_MS): Promise<number> {
  const drafts = await listDrafts();
  let removed = 0;
  for (const draft of drafts) {
    if (now - draft.updatedAt > maxAgeMs) {
      await deleteSession(draft.id);
      removed += 1;
    }
  }
  return removed;
}

/** 완료 세션이 20개를 넘으면 오래된 것부터 지운다. 지운 세션 ID 목록을 돌려준다. */
export async function trimCompletedSessions(
  keep = MAX_COMPLETED_SESSIONS,
): Promise<string[]> {
  const completed = await listCompletedSessions();
  // createdAt 내림차순이므로 뒤가 오래된 세션 → 가장 오래된 것부터 지운다.
  const extras = completed.slice(keep).reverse();
  const removed: string[] = [];
  for (const s of extras) {
    await deleteSession(s.id);
    removed.push(s.id);
  }
  return removed;
}

export async function countCompletedSessions(): Promise<number> {
  return (await listCompletedSessions()).length;
}

/* ---------- 녹음 (기기 전용 임시 저장) ---------- */

export async function putRecording(rec: RecordingMeta): Promise<void> {
  await run([RECORDING_STORE], "readwrite", (tx) =>
    reqToPromise(tx.objectStore(RECORDING_STORE).put(rec)),
  );
}

export async function getRecording(key: string): Promise<RecordingMeta | undefined> {
  return run([RECORDING_STORE], "readonly", (tx) =>
    reqToPromise(tx.objectStore(RECORDING_STORE).get(key) as IDBRequest<RecordingMeta | undefined>),
  );
}

export async function deleteRecording(key: string): Promise<void> {
  await run([RECORDING_STORE], "readwrite", (tx) =>
    reqToPromise(tx.objectStore(RECORDING_STORE).delete(key)),
  );
}

export async function listRecordings(): Promise<RecordingMeta[]> {
  return run([RECORDING_STORE], "readonly", (tx) =>
    reqToPromise(tx.objectStore(RECORDING_STORE).getAll() as IDBRequest<RecordingMeta[]>),
  );
}

export async function countRecordings(): Promise<number> {
  return run([RECORDING_STORE], "readonly", (tx) =>
    reqToPromise(tx.objectStore(RECORDING_STORE).count()),
  );
}

/** 24시간이 지난 임시 녹음을 모두 삭제하고 삭제 개수를 돌려준다. */
export async function cleanupOldRecordings(
  now = Date.now(),
  maxAgeMs = RECORDING_MAX_AGE_MS,
): Promise<number> {
  return run([RECORDING_STORE], "readwrite", (tx) => {
    const store = tx.objectStore(RECORDING_STORE);
    let removed = 0;
    return new Promise<number>((resolve, reject) => {
      const req = store.openCursor();
      req.onerror = () => reject(req.error ?? new Error("녹음 정리 오류"));
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve(removed);
          return;
        }
        const rec = cursor.value as RecordingMeta;
        if (now - rec.createdAt > maxAgeMs) {
          cursor.delete();
          removed += 1;
        }
        cursor.continue();
      };
    });
  });
}

/** 한 세션에 연결된 녹음(sessionId:*)을 모두 삭제하고 삭제 개수를 돌려준다. */
export async function deleteRecordingsBySession(sessionId: string): Promise<number> {
  return run([RECORDING_STORE], "readwrite", (tx) => {
    const store = tx.objectStore(RECORDING_STORE);
    const prefix = `${sessionId}:`;
    let removed = 0;
    return new Promise<number>((resolve, reject) => {
      const req = store.openCursor();
      req.onerror = () => reject(req.error ?? new Error("녹음 정리 오류"));
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve(removed);
          return;
        }
        if (String(cursor.key).startsWith(prefix)) {
          cursor.delete();
          removed += 1;
        }
        cursor.continue();
      };
    });
  });
}

export async function deleteAllRecordings(): Promise<void> {
  await run([RECORDING_STORE], "readwrite", (tx) =>
    reqToPromise(tx.objectStore(RECORDING_STORE).clear()),
  );
}

/** 전체 기록 삭제(세션·녹음 모두) */
export async function clearAllData(): Promise<void> {
  await run([SESSION_STORE, RECORDING_STORE], "readwrite", async (tx) => {
    await reqToPromise(tx.objectStore(SESSION_STORE).clear());
    await reqToPromise(tx.objectStore(RECORDING_STORE).clear());
  });
}

/** 테스트용: 연결된 DB를 닫는다. */
export async function closeDb(): Promise<void> {
  if (!dbPromise) return;
  try {
    const db = await dbPromise;
    db.close();
  } catch {
    // 무시
  }
  dbPromise = null;
}

/** 테스트용: DB를 아예 삭제한다. */
export async function deleteDbForTests(): Promise<void> {
  await closeDb();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error("deleteDatabase 실패"));
    req.onblocked = () => resolve();
  });
}
