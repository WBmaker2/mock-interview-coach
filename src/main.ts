import "./styles/main.css";
import "./styles/print.css";
import "./styles/v2.css";
import { registerSW } from "virtual:pwa-register";
import { currentRoute, parseHash, type Route } from "./app/router";
import { getState, initStore, setState } from "./app/store";
import {
  cleanupOldDrafts,
  cleanupOldRecordings,
  listDrafts,
} from "./storage/idb";
import { renderHome } from "./ui/home";
import { renderSetup } from "./ui/setup-form";
import { renderQuestionSet } from "./ui/question-set";
import { renderInterview } from "./ui/interview-view";
import { renderReport } from "./ui/report";
import { renderQuestionBank } from "./ui/question-bank";
import { renderQuestionCardsPrint } from "./ui/question-cards-print";
import { renderSettings } from "./ui/settings";
import { openClassGuide } from "./ui/guide";
import { openUpdatelog } from "./ui/updatelog";
import { openApiKeyModal, refreshApiKeyIndicator } from "./ui/api-key-modal";
import { closeAllModals } from "./ui/modal";
import { h, showToast } from "./ui/dom";
import { icon } from "./ui/icon";
import { createRouteErrorView } from "./ui/route-error-view";
import { clearRecoverableSettings } from "./storage/local";
import type { ViewResult } from "./ui/view-types";

let currentView: ViewResult | null = null;
let currentViewRoute: string | null = null;
let routeSeq = 0;
let pendingUpdate: (() => void) | null = null;

/** 새 서비스 워커가 준비되면 사용자가 확인할 때만 새로고침하도록 배너를 띄운다. */
function showUpdateBanner(applyUpdate: () => void): void {
  pendingUpdate = applyUpdate;
  const banner = document.getElementById("update-banner");
  if (!banner) return;
  banner.hidden = false;
  banner.dataset.ready = "true";
}
function hideUpdateBanner(): void {
  const banner = document.getElementById("update-banner");
  if (banner) banner.hidden = true;
}

function buildShell(): void {
  const app = document.getElementById("app");
  if (!app) return;

  const brandMark = h("span", { class: "brand-mark", "aria-hidden": "true" }, icon("cards", 20));
  const header = h(
    "header",
    { class: "app-header" },
    h("div", { class: "app-header-inner" }, h("a", { class: "brand", href: "#/home" }, brandMark, h("span", { class: "brand-name" }, "모의 면접 코치")),
      h(
        "nav",
        { class: "app-nav", "aria-label": "주요 메뉴" },
        h("a", { href: "#/bank", class: "nav-link", "data-nav": "bank" }, "질문 은행"),
        h("a", { href: "#/cards", class: "nav-link", "data-nav": "cards" }, "질문 카드"),
        h("a", { href: "#/settings", class: "nav-link", "data-nav": "settings" }, "설정"),
        h(
          "button",
          { type: "button", class: "nav-link nav-btn", id: "nav-guide", onclick: () => openClassGuide() },
          icon("help", 16),
          "수업 가이드",
        ),
        h(
          "button",
          {
            type: "button",
            class: "nav-link nav-btn nav-key-btn",
            id: "nav-api-key",
            "aria-label": "API 키 설정",
            onclick: () => openApiKeyModal({ onClose: () => refreshApiKeyIndicator() }),
          },
          icon("key", 16),
          "API 키",
          h("span", { class: "nav-key-badge", "data-state": "off" }, "없음"),
        ),
      ),
    ),
  );
  const main = h("main", { id: "main", class: "app-main", tabindex: "-1" });
  const footer = h(
    "footer",
    { class: "app-footer" },
    h(
      "div",
      { class: "app-footer-inner" },
      h("p", { class: "footer-note" }, "이 기기에만 저장돼요 · 면접 연습은 평가가 아니에요"),
      h(
        "button",
        { type: "button", class: "link-btn", id: "footer-updatelog", onclick: () => openUpdatelog() },
        "업데이트 내역",
      ),
    ),
  );
  const reloadBtn = h(
    "button",
    { type: "button", class: "btn btn-small btn-primary", id: "update-reload-btn" },
    "새로고침",
  );
  reloadBtn.addEventListener("click", () => {
    hideUpdateBanner();
    const apply = pendingUpdate;
    pendingUpdate = null;
    apply?.();
  });
  const dismissBtn = h(
    "button",
    { type: "button", class: "btn btn-small btn-ghost", id: "update-dismiss-btn" },
    "나중에",
  );
  dismissBtn.addEventListener("click", () => hideUpdateBanner());
  const updateBanner = h(
    "div",
    {
      id: "update-banner",
      class: "update-banner",
      role: "status",
      "aria-live": "polite",
      hidden: true,
    },
    h("span", { class: "update-banner-text" }, "새 버전이 준비됐어요. 연습 기록은 그대로예요."),
    h("div", { class: "update-banner-actions" }, dismissBtn, reloadBtn),
  );
  const toastRegion = h("div", {
    id: "toast-region",
    class: "toast-region",
    role: "status",
    "aria-live": "polite",
  });

  app.replaceChildren(header, main, footer, updateBanner, toastRegion);
}

function updateNav(route: Route): void {
  const app = document.getElementById("app");
  if (app) app.dataset.route = route.name;
  document.querySelectorAll<HTMLAnchorElement>(".app-nav [data-nav]").forEach((link) => {
    if (link.dataset.nav === route.name) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
}

async function renderRoute(route: Route): Promise<void> {
  const seq = ++routeSeq;
  const main = document.getElementById("main");
  if (!main) return;
  closeAllModals();

  // 연습 화면 새로고침 복구: 진행 중 초안이 있으면 이어서 불러온다.
  if (route.name === "interview" && !getState().activeSession) {
    try {
      const drafts = await listDrafts();
      if (seq !== routeSeq) return;
      if (drafts[0]) {
        setState({ activeSession: drafts[0] });
        showToast("작성 중이던 연습을 이어서 불러왔어요.");
      }
    } catch {
      // 저장소를 못 쓰면 아래에서 "진행 중인 연습이 없어요" 화면을 보여 준다.
    }
  }
  if (seq !== routeSeq) return;

  currentView?.destroy?.();
  currentView = null;
  let view: ViewResult;
  try {
    switch (route.name) {
      case "home":
        view = renderHome();
        break;
      case "setup":
        view = renderSetup();
        break;
      case "questions":
        view = renderQuestionSet();
        break;
      case "interview":
        view = renderInterview();
        break;
      case "report":
        view = renderReport(route.param);
        break;
      case "bank":
        view = renderQuestionBank();
        break;
      case "cards":
        view = renderQuestionCardsPrint();
        break;
      case "settings":
        view = renderSettings();
        break;
      default:
        view = renderHome();
    }
  } catch (err) {
    console.error("[route-error]", err);
    view = {
      el: createRouteErrorView({
        route,
        error: err,
        appVersion: __APP_VERSION__,
        onReload: () => window.location.reload(),
        onResetSettings: () => {
          // 화면 설정과 최근 입력값만 되돌린다 (연습 기록·녹음·API 키는 유지).
          clearRecoverableSettings();
          initStore();
          setState({
            questionSet: null,
            questionSetConfig: null,
            activeSession: null,
            cardsInitialIds: null,
            cardsAutoLoadSet: false,
            pendingFocusGoals: [],
            pendingAiQuestions: null,
          });
          refreshApiKeyIndicator();
          showToast("저장된 설정을 초기화했어요. 연습 기록은 그대로예요.");
          queueMicrotask(() => {
            void renderRoute(currentRoute());
          });
        },
      }),
    };
  }
  currentView = view;
  currentViewRoute = `${route.name}:${route.param ?? ""}`;
  main.replaceChildren(view.el);
  updateNav(route);
  window.scrollTo(0, 0);

  if (route.name !== "interview" && route.name !== "report") {
    const heading = view.el.querySelector<HTMLElement>("h1, h2");
    if (heading) {
      if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
      heading.focus({ preventScroll: true });
    }
  }
}

function handleRoute(): void {
  const route = parseHash(window.location.hash);
  void renderRoute(route);
}

async function startupMaintenance(): Promise<void> {
  try {
    const removedRecordings = await cleanupOldRecordings(Date.now());
    if (removedRecordings > 0) {
      // 조용히 정리 (알림은 설정 화면에서 확인 가능)
    }
  } catch {
    // 무시
  }
  try {
    await cleanupOldDrafts(Date.now());
  } catch {
    // 무시
  }
}

function boot(): void {
  initStore();
  buildShell();
  refreshApiKeyIndicator();
  // 해시 라우팅을 쓰므로 건너뛰기 링크는 해시를 바꾸지 않고 본문으로 포커스만 옮긴다.
  const skipLink = document.getElementById("skip-link");
  skipLink?.addEventListener("click", (e) => {
    e.preventDefault();
    const main = document.getElementById("main");
    if (main) {
      main.focus({ preventScroll: false });
      main.scrollIntoView({ block: "start" });
    }
  });
  if (!window.location.hash) {
    history.replaceState(null, "", "#/home");
  }
  window.addEventListener("hashchange", handleRoute);
  handleRoute();
  void startupMaintenance();
  if (import.meta.env.PROD) {
    try {
      // 새 버전은 사용자가 배너에서 '새로고침'을 눌러야 활성화한다(연습 도중 자동 새로고침 방지).
      let applyUpdate: ((reloadPage?: boolean) => Promise<void>) | null = null;
      applyUpdate = registerSW({
        immediate: true,
        onNeedRefresh() {
          showUpdateBanner(() => {
            void applyUpdate?.(true);
          });
        },
        onOfflineReady() {
          showToast("오프라인에서도 사용할 수 있도록 준비됐어요.");
        },
      });
    } catch {
      // 서비스 워커를 등록하지 못해도 앱은 정상 동작한다.
    }
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot, { once: true });
} else {
  boot();
}

// 참조 유지 (테스트·디버그용)
void currentRoute;
void currentViewRoute;
