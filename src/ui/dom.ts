export type Child = Node | string | number | null | undefined | false | Child[];
type Attrs = Record<string, unknown>;

function appendChildren(parent: Node, children: Child[]): void {
  for (const child of children) {
    if (child == null || child === false) continue;
    if (Array.isArray(child)) appendChildren(parent, child);
    else if (child instanceof Node) parent.appendChild(child);
    else parent.appendChild(document.createTextNode(String(child)));
  }
}

/**
 * 안전한 DOM 생성 헬퍼. 문자열은 항상 텍스트 노드로 붙인다(textContent).
 * 사용자 입력·질문·AI 응답은 모두 이 헬퍼로만 렌더링한다.
 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Attrs | null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value == null || value === false) continue;
      if (key === "class") {
        el.className = String(value);
      } else if (key === "dataset" && typeof value === "object") {
        Object.assign(el.dataset, value as Record<string, string>);
      } else if (key.startsWith("on") && typeof value === "function") {
        el.addEventListener(key.slice(2), value as EventListener);
      } else if (key === "value" && "value" in el) {
        (el as unknown as HTMLInputElement).value = String(value);
      } else if (
        key === "checked" ||
        key === "disabled" ||
        key === "selected" ||
        key === "hidden" ||
        key === "required" ||
        key === "readOnly" ||
        key === "multiple"
      ) {
        (el as unknown as Record<string, unknown>)[key] = Boolean(value);
      } else if (key === "text") {
        el.textContent = String(value);
      } else {
        el.setAttribute(key, value === true ? "" : String(value));
      }
    }
  }
  appendChildren(el, children);
  return el;
}

export function clear(el: Element): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

/** aria-live 영역에 잠깐 나타났다 사라지는 알림 */
export function showToast(message: string, ms = 4200): void {
  let region = document.getElementById("toast-region");
  if (!region) {
    region = h("div", { id: "toast-region", class: "toast-region", role: "status", "aria-live": "polite" });
    document.body.appendChild(region);
  }
  region.textContent = message;
  region.classList.add("toast-visible");
  const existing = Number(region.dataset.timer ?? "0");
  if (existing) window.clearTimeout(existing);
  const timer = window.setTimeout(() => {
    region?.classList.remove("toast-visible");
    region?.classList.remove("toast-error");
  }, ms);
  region.dataset.timer = String(timer);
}

export function cloneNode<T extends Node>(node: T): T {
  return node.cloneNode(true) as T;
}
