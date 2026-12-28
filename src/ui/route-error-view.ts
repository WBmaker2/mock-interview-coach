import type { Route } from "../app/router";
import {
  classifyRouteError,
  formatErrorReport,
  routeLabel,
} from "../domain/route-error";
import { h } from "./dom";
import { icon } from "./icon";

export type RouteErrorViewOptions = {
  route: Route;
  error: unknown;
  appVersion: string;
  onReload: () => void;
  onResetSettings: () => void;
  /** 테스트용 주입값 (없으면 현재 환경에서 읽는다) */
  now?: number;
  page?: string;
  userAgent?: string;
  online?: boolean | null;
  copyText?: (text: string) => Promise<void>;
};

function readOnline(): boolean | null {
  try {
    return typeof navigator !== "undefined" && typeof navigator.onLine === "boolean"
      ? navigator.onLine
      : null;
  } catch {
    return null;
  }
}

function fallbackCopy(text: string): boolean {
  try {
    if (typeof document.execCommand !== "function" || !document.body) return false;
    const buffer = h("textarea", {
      class: "route-error-copy-buffer",
      readonly: true,
      "aria-hidden": "true",
      tabindex: "-1",
    });
    buffer.value = text;
    document.body.appendChild(buffer);
    buffer.select();
    const ok = document.execCommand("copy");
    buffer.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * 화면 렌더링 오류 안내 화면.
 * 원인·해결 방법·기술 정보를 보여 주고, 새로고침 / 홈 / 설정 초기화 / 오류 정보 복사를 제공한다.
 */
export function createRouteErrorView(options: RouteErrorViewOptions): HTMLElement {
  const { route, error, appVersion } = options;
  const cause = classifyRouteError(error);
  const label = routeLabel(route.name);
  const timestamp = options.now ?? Date.now();
  const page =
    options.page ??
    (typeof window !== "undefined"
      ? `${window.location.pathname}${window.location.hash}`
      : "");
  const userAgent =
    options.userAgent ??
    (typeof navigator !== "undefined" ? navigator.userAgent : "");
  const online = options.online !== undefined ? options.online : readOnline();

  const report = formatErrorReport({
    route: route.name,
    page,
    error,
    appVersion,
    userAgent,
    online,
    timestamp,
  });

  const status = h("p", {
    class: "route-error-copy-status",
    id: "route-error-copy-status",
    role: "status",
    "aria-live": "polite",
  });

  const detailsText = h(
    "pre",
    { class: "route-error-pre", id: "route-error-details-text", tabindex: "0" },
    report,
  );
  const details = h(
    "details",
    { class: "route-error-details", id: "route-error-details" },
    h("summary", null, "기술 정보 보기 (선생님·개발자에게 보여 주세요)"),
    detailsText,
  );

  const reloadBtn = h(
    "button",
    {
      type: "button",
      class: "btn btn-primary btn-large btn-pulse",
      id: "route-error-reload",
    },
    icon("refresh", 18),
    "새로고침",
  );
  reloadBtn.addEventListener("click", () => options.onReload());

  const homeLink = h(
    "a",
    { class: "btn btn-secondary", href: "#/home", id: "route-error-home" },
    icon("arrow-left", 18),
    "홈으로 가기",
  );

  const resetBtn = h(
    "button",
    {
      type: "button",
      class: "btn btn-secondary",
      id: "route-error-reset",
    },
    "저장된 설정 초기화",
  );
  resetBtn.addEventListener("click", () => options.onResetSettings());

  const copyBtn = h(
    "button",
    {
      type: "button",
      class: "btn btn-ghost",
      id: "route-error-copy",
    },
    "오류 정보 복사",
  );

  async function copyReport(): Promise<void> {
    try {
      if (options.copyText) {
        await options.copyText(report);
      } else if (
        typeof navigator !== "undefined" &&
        navigator.clipboard &&
        typeof navigator.clipboard.writeText === "function"
      ) {
        await navigator.clipboard.writeText(report);
      } else {
        throw new Error("clipboard unavailable");
      }
      status.textContent = "오류 정보를 복사했어요. 선생님·개발자에게 보내 주세요.";
      status.dataset.state = "ok";
    } catch {
      if (fallbackCopy(report)) {
        status.textContent = "오류 정보를 복사했어요. 선생님·개발자에게 보내 주세요.";
        status.dataset.state = "ok";
      } else {
        status.textContent =
          "자동 복사가 막혀 있어요. 아래 ‘기술 정보 보기’를 펼쳐 내용을 길게 눌러 복사해 주세요.";
        status.dataset.state = "warn";
        details.open = true;
      }
    }
  }
  copyBtn.addEventListener("click", () => {
    void copyReport();
  });

  return h(
    "div",
    { class: "route-error-page", "aria-labelledby": "route-error-title" },
    h("p", { class: "eyebrow" }, "화면 오류 안내"),
    h(
      "h1",
      { id: "route-error-title", class: "page-title", tabindex: "-1" },
      "화면을 불러오지 못했어요",
    ),
    h(
      "p",
      { class: "page-sub route-error-lead" },
      `‘${label}’ 화면을 그리는 중 문제가 생겼어요. 이 오류만으로 연습 기록이 지워지지는 않아요.`,
    ),
    h(
      "section",
      { class: "route-error-card", "aria-labelledby": "route-error-cause-title" },
      h(
        "h2",
        { id: "route-error-cause-title", class: "route-error-heading" },
        icon("alert", 18),
        "원인",
      ),
      h("p", { class: "route-error-cause", id: "route-error-cause" }, cause.cause),
    ),
    h(
      "section",
      { class: "route-error-card", "aria-labelledby": "route-error-remedy-title" },
      h(
        "h2",
        { id: "route-error-remedy-title", class: "route-error-heading" },
        icon("bulb", 18),
        "해결 방법",
      ),
      h(
        "ol",
        { class: "route-error-steps" },
        cause.remedies.map((tip) => h("li", null, tip)),
      ),
    ),
    h("div", { class: "route-error-actions" }, reloadBtn, homeLink, resetBtn, copyBtn),
    h(
      "p",
      { class: "hint route-error-reset-note" },
      "‘저장된 설정 초기화’는 화면 설정과 최근 입력값만 되돌려요. 연습 기록·녹음·API 키·가져온 질문 팩은 그대로 남아요.",
    ),
    status,
    details,
  );
}
