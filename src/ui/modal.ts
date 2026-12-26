import { h } from "./dom";
import { icon } from "./icon";

type ModalRecord = {
  overlay: HTMLElement;
  previousFocus: HTMLElement | null;
  close: () => void;
};

const stack: ModalRecord[] = [];

function getFocusable(root: HTMLElement): HTMLElement[] {
  const selector =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement,
  );
}

let modalSeq = 0;

export type ModalHandle = {
  close: () => void;
  dialog: HTMLElement;
  body: HTMLElement;
};

export type OpenModalOptions = {
  title: string;
  content: HTMLElement;
  size?: "sm" | "md" | "lg";
  initialFocus?: HTMLElement | null;
  onClose?: () => void;
  description?: string;
};

/**
 * 접근 가능한 모달: role=dialog aria-modal, Esc 닫기, Tab 포커스 가두기, 닫으면 원래 버튼으로 포커스 복귀.
 */
export function openModal(options: OpenModalOptions): ModalHandle {
  const previousFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const id = `modal-title-${++modalSeq}`;
  const descId = options.description ? `${id}-desc` : undefined;
  let closed = false;

  const closeBtn = h(
    "button",
    { type: "button", class: "icon-btn modal-close", "aria-label": "닫기", onclick: () => close() },
    icon("close", 20),
  );
  const titleEl = h("h2", { id, class: "modal-title" }, options.title);
  const body = h("div", { class: "modal-body" }, options.content);
  const dialog = h(
    "div",
    {
      class: `modal-dialog modal-${options.size ?? "md"}`,
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": id,
      ...(descId ? { "aria-describedby": descId } : {}),
      tabindex: "-1",
    },
    h("div", { class: "modal-head" }, titleEl, closeBtn),
    descId ? h("p", { id: descId, class: "modal-desc" }, options.description) : null,
    body,
  );
  const overlay = h("div", { class: "modal-backdrop" }, dialog);
  overlay.addEventListener("mousedown", (e) => {
    if (e.target === overlay) close();
  });

  function close(): void {
    if (closed) return;
    closed = true;
    const idx = stack.findIndex((r) => r.overlay === overlay);
    if (idx >= 0) stack.splice(idx, 1);
    document.removeEventListener("keydown", onKey, true);
    overlay.remove();
    if (stack.length === 0) document.body.classList.remove("modal-open");
    options.onClose?.();
    if (previousFocus && document.contains(previousFocus)) previousFocus.focus();
  }

  function onKey(e: KeyboardEvent): void {
    if (stack[stack.length - 1]?.overlay !== overlay) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === "Tab") {
      const focusables = getFocusable(dialog);
      if (focusables.length === 0) {
        e.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || !dialog.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !dialog.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  stack.push({ overlay, previousFocus, close });
  document.body.appendChild(overlay);
  document.body.classList.add("modal-open");
  document.addEventListener("keydown", onKey, true);

  const target = options.initialFocus ?? dialog;
  queueMicrotask(() => {
    if (!closed) target.focus();
  });

  return { close, dialog, body };
}

export type ConfirmOptions = {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
};

/** 확인 모달. 확인=true, 취소·Esc·바깥 클릭=false. 닫으면 원래 버튼으로 포커스가 돌아간다. */
export function openConfirm(options: ConfirmOptions): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const cancelBtn = h(
      "button",
      {
        type: "button",
        class: "btn btn-ghost",
        onclick: () => {
          finish(false);
          handle.close();
        },
      },
      options.cancelLabel ?? "취소",
    );
    const confirmBtn = h(
      "button",
      {
        type: "button",
        class: `btn ${options.danger ? "btn-danger" : "btn-primary"}`,
        onclick: () => {
          finish(true);
          handle.close();
        },
      },
      options.confirmLabel ?? "확인",
    );
    const content = h(
      "div",
      null,
      h("p", { class: "modal-text" }, options.message),
      h("div", { class: "modal-actions" }, cancelBtn, confirmBtn),
    );
    const handle = openModal({
      title: options.title,
      content,
      size: "sm",
      initialFocus: cancelBtn,
      onClose: () => finish(false),
    });
  });
}

export function closeAllModals(): void {
  while (stack.length > 0) {
    const top = stack[stack.length - 1];
    top.close();
  }
}
