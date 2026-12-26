import { CATEGORY_LABELS, FAMILY_LABELS } from "../data/keywords";
import type {
  CompetencyTag,
  JobFamily,
  QuestionCategory,
  SessionQuestion,
  StarChecks,
} from "../domain/types";
import { h, type Child } from "./dom";
import { icon } from "./icon";

export function categoryBadge(category: QuestionCategory): HTMLElement {
  return h("span", { class: `badge badge-cat badge-${category}` }, CATEGORY_LABELS[category]);
}

export function sourceBadge(source: SessionQuestion["source"]): HTMLElement {
  const label = source === "posting" ? "공고" : source === "custom" ? "직접 추가" : "은행";
  return h("span", { class: `badge badge-source badge-source-${source}` }, label);
}

export function packBadge(q: Pick<SessionQuestion, "packLabel">): HTMLElement | null {
  if (!q.packLabel) return null;
  return h("span", { class: "badge badge-pack" }, `팩 · ${q.packLabel}`);
}

export function aiSuggestedBadge(q: Pick<SessionQuestion, "aiSuggested">): HTMLElement | null {
  if (!q.aiSuggested) return null;
  return h("span", { class: "badge badge-ai" }, "AI 제안");
}

export function tagChips(tags: CompetencyTag[]): HTMLElement | null {
  if (!tags || tags.length === 0) return null;
  return h("span", { class: "tag-list" }, tags.map((t) => h("span", { class: "chip chip-tag" }, t)));
}

export function familyBadge(family: JobFamily): HTMLElement {
  return h("span", { class: "badge badge-family" }, FAMILY_LABELS[family]);
}

export function starLabel(star: StarChecks): string {
  return `S ${star.s ? "체크" : "안 함"} · T ${star.t ? "체크" : "안 함"} · A ${star.a ? "체크" : "안 함"} · R ${star.r ? "체크" : "안 함"}`;
}

export function starBadges(star: StarChecks): HTMLElement {
  const items: [keyof StarChecks, string][] = [
    ["s", "S 상황"],
    ["t", "T 과제"],
    ["a", "A 행동"],
    ["r", "R 결과"],
  ];
  return h(
    "span",
    { class: "star-badges", role: "img", "aria-label": `STAR 자기점검: ${starLabel(star)}` },
    items.map(([key, label]) =>
      h(
        "span",
        { class: `star-badge ${star[key] ? "is-on" : "is-off"}`, "aria-hidden": "true" },
        `${label} ${star[key] ? "☑" : "☐"}`,
      ),
    ),
  );
}

export function pageHeader(options: {
  backHref?: string;
  backLabel?: string;
  title: string;
  subtitle?: string;
  actions?: Child[];
}): HTMLElement {
  return h(
    "header",
    { class: "page-head no-print" },
    options.backHref
      ? h(
          "a",
          { class: "back-link", href: options.backHref },
          icon("arrow-left", 18),
          options.backLabel ?? "뒤로",
        )
      : null,
    h(
      "div",
      { class: "page-head-row" },
      h(
        "div",
        null,
        h("h1", { class: "page-title", tabindex: "-1" }, options.title),
        options.subtitle ? h("p", { class: "page-sub" }, options.subtitle) : null,
      ),
      options.actions && options.actions.length > 0
        ? h("div", { class: "page-head-actions" }, ...options.actions)
        : null,
    ),
  );
}

export function inlineNotice(text: Child[], tone: "info" | "warn" = "info"): HTMLElement {
  return h(
    "div",
    { class: `notice notice-${tone}` },
    icon(tone === "warn" ? "alert" : "bulb", 18),
    h("div", { class: "notice-body" }, ...text),
  );
}

export { icon };
