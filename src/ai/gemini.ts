import {
  AiFeedbackValidationError,
  parseAiFeedback,
  parseAiQuestionSuggestions,
  parseSessionSummary,
  type AiQuestionSuggestionsResult,
} from "../domain/ai-feedback";
import type { AiFeedback, SessionSummary } from "../domain/types";
import {
  DEFAULT_GEMINI_MODEL,
  PROMPT_VERSION,
  QUESTIONS_PROMPT_VERSION,
  SUMMARY_PROMPT_VERSION,
  SYSTEM_PROMPT,
  SYSTEM_PROMPT_QUESTIONS,
  SYSTEM_PROMPT_SUMMARY,
  serializePayload,
  serializeQuestionSuggestionPayload,
  serializeSummaryPayload,
  type AiFeedbackPayload,
  type AiSummaryPayload,
  type QuestionSuggestionPayload,
} from "./prompt";

export const GEMINI_ENDPOINT_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
export const AI_TIMEOUT_MS = 20_000;

export type AiErrorCode =
  | "auth"
  | "model"
  | "rate"
  | "unavailable"
  | "invalid"
  | "aborted"
  | "nokey"
  | "offline";

export const AI_ERROR_MESSAGES: Record<AiErrorCode, string> = {
  auth: "API 키가 맞지 않거나 이 모델을 쓸 수 없어요. 설정에서 키를 확인해 주세요.",
  model: "모델 ID를 찾을 수 없어요. 설정의 AI 모델에서 모델 이름을 확인해 주세요.",
  rate: "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.",
  unavailable: "지금은 AI 코치에 연결할 수 없어요. 메모와 자기점검으로 계속할 수 있어요.",
  invalid: "AI 피드백을 정리하지 못했어요. 메모·자기점검으로 계속해 주세요.",
  aborted: "AI 피드백 요청을 취소했어요.",
  nokey: "설정에서 Gemini API 키를 먼저 입력해 주세요.",
  offline: "오프라인 상태예요. 연결되면 AI 피드백을 받을 수 있어요.",
};

export class AiError extends Error {
  code: AiErrorCode;
  constructor(code: AiErrorCode, message?: string) {
    super(message ?? AI_ERROR_MESSAGES[code]);
    this.name = "AiError";
    this.code = code;
  }
}

function mapHttpStatus(status: number): AiError {
  if (status === 404) return new AiError("model");
  if (status === 400 || status === 401 || status === 403) {
    return new AiError("auth");
  }
  if (status === 429) return new AiError("rate");
  return new AiError("unavailable");
}

function extractCandidateText(data: unknown): string {
  const d = data as {
    candidates?: { content?: { parts?: { text?: unknown }[] } }[];
  };
  const parts = d?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts
    .map((p) => (typeof p?.text === "string" ? p.text : ""))
    .join("")
    .trim();
}

type FetchLike = typeof fetch;

async function postGemini(
  apiKey: string,
  model: string,
  body: unknown,
  options: { fetchImpl?: FetchLike; timeoutMs?: number; signal?: AbortSignal },
): Promise<unknown> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? AI_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const external = options.signal;
  const onExternalAbort = () => controller.abort();
  if (external) {
    if (external.aborted) controller.abort();
    else external.addEventListener("abort", onExternalAbort, { once: true });
  }

  let response: Response;
  try {
    response = await fetchImpl(`${GEMINI_ENDPOINT_BASE}/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch {
    if (external?.aborted) throw new AiError("aborted");
    if (timedOut) throw new AiError("unavailable");
    throw new AiError("unavailable");
  } finally {
    clearTimeout(timer);
    external?.removeEventListener("abort", onExternalAbort);
  }

  if (!response.ok) throw mapHttpStatus(response.status);
  try {
    return await response.json();
  } catch {
    throw new AiFeedbackValidationError("json", "AI 응답을 JSON으로 읽지 못했어요.");
  }
}

export type RequestAiFeedbackOptions = {
  apiKey: string;
  payload: AiFeedbackPayload;
  model?: string;
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
};

/**
 * Gemini에 피드백을 요청한다.
 * - JSON·스키마·금지 표현 검증 실패 시 1회만 다시 요청한다.
 * - 400/401/403/404는 키·모델 오류, 429는 요청 과다, 5xx·네트워크·20초 타임아웃은 연결 오류로 매핑한다.
 */
export async function requestAiFeedback(options: RequestAiFeedbackOptions): Promise<AiFeedback> {
  const apiKey = options.apiKey.trim();
  if (!apiKey) throw new AiError("nokey");
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new AiError("offline");
  }
  const model = options.model?.trim() || DEFAULT_GEMINI_MODEL;
  const body = {
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents: [
      {
        role: "user",
        parts: [{ text: serializePayload(options.payload) }],
      },
    ],
    generationConfig: {
      responseMimeType: "application/json",
      temperature: 0.2,
      maxOutputTokens: 700,
    },
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    const data = await postGemini(apiKey, model, body, {
      fetchImpl: options.fetchImpl,
      timeoutMs: options.timeoutMs,
      signal: options.signal,
    });
    const text = extractCandidateText(data);
    try {
      if (!text) {
        throw new AiFeedbackValidationError("json", "AI 응답 본문이 비어 있어요.");
      }
      const feedback = parseAiFeedback(text, model);
      return { ...feedback, model, promptVersion: PROMPT_VERSION, createdAt: Date.now() };
    } catch (err) {
      if (err instanceof AiFeedbackValidationError) {
        if (attempt === 0) continue; // 1회 재요청
        throw new AiError("invalid");
      }
      throw err;
    }
  }
  throw new AiError("invalid");
}

type JsonRequestOptions = {
  apiKey: string;
  payload: unknown;
  systemPrompt: string;
  userText: string;
  temperature: number;
  responseSchemaHint?: string;
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
  model?: string;
  timeoutMs?: number;
};

/** 공통 JSON 요청 + 응답 파싱 + 검증 실패 시 1회 재요청 */
async function requestStructuredJson<T>(
  options: JsonRequestOptions,
  parseText: (text: string) => T,
): Promise<{ value: T; model: string }> {
  const apiKey = options.apiKey.trim();
  if (!apiKey) throw new AiError("nokey");
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new AiError("offline");
  }
  const model = options.model?.trim() || DEFAULT_GEMINI_MODEL;
  const body = {
    systemInstruction: { parts: [{ text: options.systemPrompt }] },
    contents: [{ role: "user", parts: [{ text: options.userText }] }],
    generationConfig: {
      responseMimeType: "application/json",
      temperature: options.temperature,
      maxOutputTokens: 700,
    },
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const data = await postGemini(apiKey, model, body, {
      fetchImpl: options.fetchImpl,
      timeoutMs: options.timeoutMs,
      signal: options.signal,
    });
    const text = extractCandidateText(data);
    try {
      if (!text) throw new AiFeedbackValidationError("json", "AI 응답 본문이 비어 있어요.");
      return { value: parseText(text), model };
    } catch (err) {
      if (err instanceof AiFeedbackValidationError) {
        if (attempt === 0) continue;
        throw new AiError("invalid");
      }
      throw err;
    }
  }
  throw new AiError("invalid");
}

export type RequestSessionSummaryOptions = {
  apiKey: string;
  payload: AiSummaryPayload;
  model?: string;
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
};

/** 세션 전체 AI 요약 요청 (점수·등급 없음). JSON·검증 실패 시 1회 재요청한다. */
export async function requestSessionSummary(
  options: RequestSessionSummaryOptions,
): Promise<SessionSummary> {
  const { value, model } = await requestStructuredJson(
    {
      apiKey: options.apiKey,
      payload: options.payload,
      systemPrompt: SYSTEM_PROMPT_SUMMARY,
      userText: serializeSummaryPayload(options.payload),
      temperature: 0.2,
      signal: options.signal,
      fetchImpl: options.fetchImpl,
      model: options.model,
      timeoutMs: options.timeoutMs,
    },
    (text) => parseSessionSummary(text, options.model ?? DEFAULT_GEMINI_MODEL),
  );
  return { ...value, model, promptVersion: SUMMARY_PROMPT_VERSION, createdAt: Date.now() };
}

export type RequestQuestionSuggestionsOptions = {
  apiKey: string;
  payload: QuestionSuggestionPayload;
  model?: string;
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
};

/** AI 맞춤 질문 제안 요청 (후보 1~2개, 금지 패턴 후보는 버림). JSON·검증 실패 시 1회 재요청한다. */
export async function requestQuestionSuggestions(
  options: RequestQuestionSuggestionsOptions,
): Promise<AiQuestionSuggestionsResult> {
  const { value, model } = await requestStructuredJson(
    {
      apiKey: options.apiKey,
      payload: options.payload,
      systemPrompt: SYSTEM_PROMPT_QUESTIONS,
      userText: serializeQuestionSuggestionPayload(options.payload),
      temperature: 0.3,
      signal: options.signal,
      fetchImpl: options.fetchImpl,
      model: options.model,
      timeoutMs: options.timeoutMs,
    },
    (text) => parseAiQuestionSuggestions(text, options.model ?? DEFAULT_GEMINI_MODEL),
  );
  return {
    ...value,
    model,
    promptVersion: QUESTIONS_PROMPT_VERSION,
    createdAt: Date.now(),
  };
}

/** 설정의 "연결 테스트"용 짧은 요청 */
export async function testGeminiConnection(
  apiKey: string,
  model?: string,
  options: { fetchImpl?: FetchLike; timeoutMs?: number } = {},
): Promise<{ ok: true; model: string }> {
  const clean = apiKey.trim();
  if (!clean) throw new AiError("nokey");
  const useModel = model?.trim() || DEFAULT_GEMINI_MODEL;
  const body = {
    contents: [{ role: "user", parts: [{ text: 'Reply with JSON: {"ok":true}' }] }],
    generationConfig: { responseMimeType: "application/json", maxOutputTokens: 16, temperature: 0 },
  };
  await postGemini(clean, useModel, body, {
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs ?? 15_000,
  });
  return { ok: true, model: useModel };
}
