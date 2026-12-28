// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createRouteErrorView } from "../../src/ui/route-error-view";

function makeView(overrides: Partial<Parameters<typeof createRouteErrorView>[0]> = {}) {
  const onReload = vi.fn();
  const onResetSettings = vi.fn();
  const copyText = vi.fn(async (_text: string) => {});
  const el = createRouteErrorView({
    route: { name: "setup" },
    error: new TypeError("Cannot read properties of undefined (reading 'includes')"),
    appVersion: "1.1.3",
    onReload,
    onResetSettings,
    now: new Date(2026, 11, 28, 21, 30, 5).getTime(),
    page: "/mock-interview-coach/#/setup",
    userAgent: "TestBrowser/1.0",
    online: false,
    copyText,
    ...overrides,
  });
  return { el, onReload, onResetSettings, copyText };
}

describe("화면 오류 안내 UI", () => {
  it("원인·해결 방법·기술 정보와 네 가지 동작 버튼을 보여 준다", () => {
    const { el } = makeView();
    document.body.replaceChildren(el);

    expect(el.querySelector("h1")?.textContent).toBe("화면을 불러오지 못했어요");
    expect(el.querySelector(".route-error-lead")?.textContent).toContain("‘새 면접 연습’ 화면");
    expect(el.querySelector(".route-error-lead")?.textContent).toContain("연습 기록이 지워지지는 않아요");

    expect(el.querySelector("#route-error-cause")?.textContent).toContain("예상과 다른 형태");
    expect(el.querySelectorAll(".route-error-steps li")).toHaveLength(4);
    expect(el.querySelector(".route-error-steps")?.textContent).toContain("새로고침");
    expect(el.querySelector(".route-error-steps")?.textContent).toContain("저장된 설정 초기화");
    expect(el.querySelector(".route-error-steps")?.textContent).toContain("오류 정보 복사");

    expect(el.querySelector("#route-error-reload")?.textContent).toContain("새로고침");
    expect(el.querySelector("#route-error-reload")?.classList.contains("btn-pulse")).toBe(true);
    expect(el.querySelector("#route-error-home")?.getAttribute("href")).toBe("#/home");
    expect(el.querySelector("#route-error-reset")?.textContent).toBe("저장된 설정 초기화");
    expect(el.querySelector("#route-error-copy")?.textContent).toBe("오류 정보 복사");

    const details = el.querySelector<HTMLDetailsElement>("#route-error-details")!;
    expect(details.open).toBe(false);
    expect(details.querySelector("summary")?.textContent).toContain("기술 정보 보기");
    const pre = el.querySelector("#route-error-details-text")?.textContent ?? "";
    expect(pre).toContain("[모의 면접 코치 오류 정보]");
    expect(pre).toContain("발생 화면: 새 면접 연습 (#/setup)");
    expect(pre).toContain("오류 종류: TypeError");
    expect(pre).toContain("앱 버전: 1.1.3");
    expect(pre).toContain("브라우저: TestBrowser/1.0");
    expect(pre).toContain("연결 상태: 오프라인");
  });

  it("새로고침·설정 초기화 버튼이 콜백을 부른다", () => {
    const { el, onReload, onResetSettings } = makeView();
    document.body.replaceChildren(el);
    el.querySelector<HTMLButtonElement>("#route-error-reload")!.click();
    expect(onReload).toHaveBeenCalledTimes(1);
    el.querySelector<HTMLButtonElement>("#route-error-reset")!.click();
    expect(onResetSettings).toHaveBeenCalledTimes(1);
  });

  it("오류 정보 복사에 성공하면 안내 문구를 보여 주고 복사한 글에 원인이 들어 있다", async () => {
    const { el, copyText } = makeView();
    document.body.replaceChildren(el);
    el.querySelector<HTMLButtonElement>("#route-error-copy")!.click();
    await vi.waitFor(() => {
      expect(el.querySelector("#route-error-copy-status")?.textContent).toContain("복사했어요");
    });
    expect(copyText).toHaveBeenCalledTimes(1);
    const copied = copyText.mock.calls[0]?.[0] ?? "";
    expect(copied).toContain("오류 종류: TypeError");
    expect(copied).toContain("발생 화면: 새 면접 연습 (#/setup)");
    expect(copied).toContain("앱 버전: 1.1.3");
  });

  it("복사가 막히면 기술 정보를 펼치고 직접 복사하도록 안내한다", async () => {
    const { el } = makeView({
      copyText: async () => {
        throw new Error("clipboard denied");
      },
    });
    document.body.replaceChildren(el);
    el.querySelector<HTMLButtonElement>("#route-error-copy")!.click();
    await vi.waitFor(() => {
      expect(el.querySelector("#route-error-copy-status")?.textContent).toContain("자동 복사가 막혀");
    });
    expect(el.querySelector<HTMLDetailsElement>("#route-error-details")!.open).toBe(true);
  });
});
