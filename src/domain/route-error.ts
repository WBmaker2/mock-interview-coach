/**
 * 화면 렌더링 중 오류가 났을 때 사용자에게 원인과 해결 방법을 안내하기 위한 순수 함수 모음.
 * DOM에 의존하지 않아 단위 테스트로 검증한다.
 */
import type { RouteName } from "../app/router";

export type RouteErrorKind =
  | "storage-blocked"
  | "storage-full"
  | "storage-broken"
  | "unsupported"
  | "stale-version"
  | "bad-address"
  | "bad-data"
  | "too-large"
  | "unknown";

export type RouteErrorCause = {
  kind: RouteErrorKind;
  /** 사용자에게 보여 줄 원인 한두 문장 */
  cause: string;
  /** 사용자에게 보여 줄 해결 단계 (순서대로) */
  remedies: string[];
};

export const ROUTE_LABELS: Record<RouteName, string> = {
  home: "홈",
  setup: "새 면접 연습",
  questions: "질문 세트 미리보기",
  interview: "면접 연습",
  report: "연습 리포트",
  bank: "질문 은행",
  cards: "질문 카드 인쇄",
  settings: "설정",
};

export function routeLabel(route: RouteName): string {
  return ROUTE_LABELS[route] ?? "화면";
}

function readStringField(error: unknown, field: "name" | "message"): string {
  try {
    if (typeof error === "string") return field === "message" ? error : "Error";
    if (error && typeof error === "object" && field in error) {
      const value = (error as Record<string, unknown>)[field];
      if (typeof value === "string") return value;
    }
  } catch {
    // 읽기 자체가 막힌 값은 무시한다.
  }
  return "";
}

export function getErrorName(error: unknown): string {
  const name = readStringField(error, "name").trim();
  if (name) return name.slice(0, 80);
  if (error === null) return "NullError";
  if (error === undefined) return "UndefinedError";
  return typeof error === "object" ? "Error" : typeof error;
}

export function getErrorMessage(error: unknown): string {
  const message = readStringField(error, "message").replace(/\s+/g, " ").trim();
  if (message) return message.slice(0, 500);
  if (typeof error === "string" && error.trim()) return error.replace(/\s+/g, " ").trim().slice(0, 500);
  return "";
}

const RELOAD_TIP =
  "먼저 [새로고침]을 눌러 다시 시도해 보세요. 앱이 방금 새 버전으로 바뀌는 중이었다면 새로고침만으로 해결돼요.";
const RESET_TIP =
  "같은 화면이 계속 나오면 [저장된 설정 초기화]를 눌러 보세요. 화면 설정과 최근 입력값만 기본값으로 돌아가고, 연습 기록·녹음·가져온 질문 팩은 지워지지 않아요.";
const BROWSER_TIP =
  "카카오톡·네이버 등 앱 안의 브라우저나 사생활 보호 모드로 열었다면 Chrome·Safari 같은 기본 브라우저에서 다시 열어 보세요.";
const REPORT_TIP =
  "그래도 해결되지 않으면 [오류 정보 복사]로 복사한 내용을 선생님 또는 개발자에게 보내 주세요.";

const DEFAULT_REMEDIES = [RELOAD_TIP, RESET_TIP, BROWSER_TIP, REPORT_TIP];

export function classifyRouteError(error: unknown): RouteErrorCause {
  const name = getErrorName(error);
  const message = getErrorMessage(error);

  if (name === "SecurityError" || /operation is insecure|access is denied/i.test(message)) {
    return {
      kind: "storage-blocked",
      cause:
        "브라우저가 앱의 저장소 접근을 막았어요. 사생활 보호 모드, 쿠키·사이트 데이터 차단 설정, 또는 앱 안의 브라우저에서 열면 이렇게 될 수 있어요.",
      remedies: [BROWSER_TIP, RELOAD_TIP, RESET_TIP, REPORT_TIP],
    };
  }

  if (name === "QuotaExceededError") {
    return {
      kind: "storage-full",
      cause:
        "기기 저장 공간이 부족해 데이터를 저장하거나 불러오지 못했어요. 브라우저 저장 공간이 가득 찼을 수 있어요.",
      remedies: [
        "브라우저 설정에서 이 사이트의 저장 공간을 확인하고, 필요 없는 탭이나 다운로드 파일을 정리한 뒤 [새로고침]을 눌러 보세요.",
        RESET_TIP,
        BROWSER_TIP,
        REPORT_TIP,
      ],
    };
  }

  if (
    name === "NotFoundError" ||
    name === "InvalidStateError" ||
    name === "UnknownError" ||
    name === "DataError" ||
    name === "VersionError" ||
    name === "ConstraintError" ||
    name === "AbortError"
  ) {
    return {
      kind: "storage-broken",
      cause:
        "기기에 저장된 데이터를 읽는 중 문제가 생겼어요. 저장소가 손상되었거나 다른 탭에서 데이터를 바꾸고 있을 수 있어요.",
      remedies: [RELOAD_TIP, RESET_TIP, BROWSER_TIP, REPORT_TIP],
    };
  }

  if (name === "NotSupportedError") {
    return {
      kind: "unsupported",
      cause: "이 브라우저가 앱에 필요한 기능을 지원하지 않아요. 오래된 브라우저이거나 기능이 제한된 환경일 수 있어요.",
      remedies: [
        "브라우저를 최신 버전으로 업데이트하거나 Chrome·Safari 같은 기본 브라우저에서 다시 열어 보세요.",
        RELOAD_TIP,
        RESET_TIP,
        REPORT_TIP,
      ],
    };
  }

  if (name === "URIError") {
    return {
      kind: "bad-address",
      cause: "주소를 읽지 못했어요. 주소가 잘렸거나 주소에 잘못된 문자가 들어 있을 수 있어요.",
      remedies: [
        "주소창의 주소를 지우고 앱 첫 주소(홈)로 다시 들어가 보세요.",
        RELOAD_TIP,
        RESET_TIP,
        REPORT_TIP,
      ],
    };
  }

  if (
    /failed to fetch|networkerror|load failed|importing a module script failed|dynamically imported module|loading chunk/i.test(
      message,
    )
  ) {
    return {
      kind: "stale-version",
      cause:
        "앱의 새 버전 파일을 불러오지 못했어요. 앱이 업데이트되는 중이거나 인터넷 연결이 끊겼을 수 있어요.",
      remedies: [
        "인터넷 연결을 확인한 뒤 [새로고침]을 눌러 새 버전을 다시 받아 보세요.",
        RESET_TIP,
        BROWSER_TIP,
        REPORT_TIP,
      ],
    };
  }

  if (name === "TypeError") {
    return {
      kind: "bad-data",
      cause:
        "화면을 그리는 데 필요한 값이 예상과 다른 형태예요. 이전 버전과 맞지 않는 저장된 설정이 남아 있거나, 일시적인 오류일 수 있어요.",
      remedies: DEFAULT_REMEDIES,
    };
  }

  if (name === "RangeError") {
    return {
      kind: "too-large",
      cause: "처리하려는 내용이 너무 커서 화면을 그리지 못했어요. 입력한 내용이나 저장된 데이터가 아주 많을 수 있어요.",
      remedies: [RELOAD_TIP, RESET_TIP, BROWSER_TIP, REPORT_TIP],
    };
  }

  return {
    kind: "unknown",
    cause: "화면을 그리는 중 예상치 못한 오류가 발생했어요. 일시적인 오류일 수도 있고, 기기·브라우저 환경에 따라 생길 수도 있어요.",
    remedies: DEFAULT_REMEDIES,
  };
}

export type ErrorReportInput = {
  route: RouteName;
  /** location.pathname + location.hash 등 현재 페이지 위치 */
  page: string;
  error: unknown;
  appVersion: string;
  userAgent: string;
  online: boolean | null;
  timestamp: number;
};

function formatLocalTimestamp(timestamp: number): string {
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return String(timestamp);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatErrorReport(input: ErrorReportInput): string {
  const name = getErrorName(input.error);
  const message = getErrorMessage(input.error) || "(메시지 없음)";
  const onlineText = input.online === null ? "확인할 수 없음" : input.online ? "온라인" : "오프라인";
  return [
    "[모의 면접 코치 오류 정보]",
    `발생 화면: ${routeLabel(input.route)} (#/${input.route})`,
    `오류 종류: ${name}`,
    `오류 내용: ${message}`,
    `앱 버전: ${input.appVersion}`,
    `페이지: ${input.page}`,
    `브라우저: ${input.userAgent}`,
    `연결 상태: ${onlineText}`,
    `시각: ${formatLocalTimestamp(input.timestamp)}`,
  ].join("\n");
}
