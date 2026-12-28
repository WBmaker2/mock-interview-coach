import { describe, expect, it } from "vitest";
import {
  classifyRouteError,
  formatErrorReport,
  getErrorMessage,
  getErrorName,
  routeLabel,
} from "../../src/domain/route-error";

function namedError(name: string, message = ""): Error {
  const err = new Error(message);
  err.name = name;
  return err;
}

describe("화면 오류 분류", () => {
  it("저장소 접근 차단(SecurityError)은 기본 브라우저 안내를 가장 먼저 보여 준다", () => {
    const cause = classifyRouteError(namedError("SecurityError", "The operation is insecure."));
    expect(cause.kind).toBe("storage-blocked");
    expect(cause.cause).toContain("저장소 접근을 막았어요");
    expect(cause.remedies[0]).toContain("기본 브라우저");
    expect(cause.remedies).toHaveLength(4);
  });

  it("저장 공간 부족(QuotaExceededError)을 구분한다", () => {
    const cause = classifyRouteError(namedError("QuotaExceededError"));
    expect(cause.kind).toBe("storage-full");
    expect(cause.cause).toContain("저장 공간이 부족");
  });

  it("IndexedDB 계열 오류는 저장 데이터 문제로 안내한다", () => {
    for (const name of ["NotFoundError", "InvalidStateError", "UnknownError", "DataError", "VersionError"]) {
      const cause = classifyRouteError(namedError(name));
      expect(cause.kind).toBe("storage-broken");
      expect(cause.cause).toContain("저장된 데이터를 읽는 중");
    }
  });

  it("지원하지 않는 기능은 브라우저 업데이트를 안내한다", () => {
    const cause = classifyRouteError(namedError("NotSupportedError"));
    expect(cause.kind).toBe("unsupported");
    expect(cause.remedies[0]).toContain("최신 버전");
  });

  it("모듈 로딩 실패는 새 버전 파일 문제로 안내한다", () => {
    const cause = classifyRouteError(
      new TypeError("Failed to fetch dynamically imported module: https://example.test/assets/index.js"),
    );
    expect(cause.kind).toBe("stale-version");
    expect(cause.cause).toContain("새 버전 파일");
    expect(cause.remedies[0]).toContain("인터넷 연결");
  });

  it("TypeError는 저장된 설정 형태 문제로 안내하고 해결 단계 4개를 준다", () => {
    const cause = classifyRouteError(
      new TypeError("Cannot read properties of undefined (reading 'includes')"),
    );
    expect(cause.kind).toBe("bad-data");
    expect(cause.cause).toContain("예상과 다른 형태");
    expect(cause.remedies).toHaveLength(4);
    expect(cause.remedies.join(" ")).toContain("새로고침");
    expect(cause.remedies.join(" ")).toContain("저장된 설정 초기화");
    expect(cause.remedies.join(" ")).toContain("오류 정보 복사");
  });

  it("URIError와 RangeError, 알 수 없는 오류를 구분한다", () => {
    expect(classifyRouteError(namedError("URIError", "URI malformed")).kind).toBe("bad-address");
    expect(classifyRouteError(namedError("RangeError", "Maximum call stack size exceeded")).kind).toBe("too-large");
    expect(classifyRouteError(new Error("something else")).kind).toBe("unknown");
    expect(classifyRouteError("plain failure").kind).toBe("unknown");
  });

  it("오류 이름·메시지를 안전하게 읽는다", () => {
    expect(getErrorName(namedError("TypeError", "boom"))).toBe("TypeError");
    expect(getErrorMessage(new Error("  여러   공백\n줄바꿈  "))).toBe("여러 공백 줄바꿈");
    expect(getErrorName(null)).toBe("NullError");
    expect(getErrorMessage({ message: "객체 메시지" })).toBe("객체 메시지");
    expect(getErrorMessage(undefined)).toBe("");
    const throwing = {
      get message(): string {
        throw new Error("no access");
      },
    };
    expect(() => getErrorMessage(throwing)).not.toThrow();
  });

  it("화면 이름을 한국어로 돌려준다", () => {
    expect(routeLabel("setup")).toBe("새 면접 연습");
    expect(routeLabel("report")).toBe("연습 리포트");
  });
});

describe("오류 정보 텍스트", () => {
  it("원인·버전·브라우저·온라인 상태·시각을 한눈에 담는다", () => {
    const timestamp = new Date(2026, 11, 28, 21, 30, 5).getTime();
    const report = formatErrorReport({
      route: "setup",
      page: "/mock-interview-coach/#/setup",
      error: new TypeError("Cannot read properties of undefined (reading 'includes')"),
      appVersion: "1.1.3",
      userAgent: "TestBrowser/1.0",
      online: false,
      timestamp,
    });
    expect(report).toContain("[모의 면접 코치 오류 정보]");
    expect(report).toContain("발생 화면: 새 면접 연습 (#/setup)");
    expect(report).toContain("오류 종류: TypeError");
    expect(report).toContain("오류 내용: Cannot read properties of undefined (reading 'includes')");
    expect(report).toContain("앱 버전: 1.1.3");
    expect(report).toContain("페이지: /mock-interview-coach/#/setup");
    expect(report).toContain("브라우저: TestBrowser/1.0");
    expect(report).toContain("연결 상태: 오프라인");
    expect(report).toContain("시각: 2026-12-28 21:30:05");
  });

  it("메시지가 없거나 너무 길어도 안전하게 자른다", () => {
    const report = formatErrorReport({
      route: "home",
      page: "/",
      error: { name: "WeirdError", message: "가".repeat(800) },
      appVersion: "1.1.3",
      userAgent: "UA",
      online: null,
      timestamp: 0,
    });
    expect(report).toContain("오류 내용: " + "가".repeat(500));
    expect(report).not.toContain("가".repeat(501));
    expect(report).toContain("연결 상태: 확인할 수 없음");

    const empty = formatErrorReport({
      route: "home",
      page: "/",
      error: {},
      appVersion: "1.1.3",
      userAgent: "UA",
      online: true,
      timestamp: 0,
    });
    expect(empty).toContain("오류 내용: (메시지 없음)");
    expect(empty).toContain("연결 상태: 온라인");
  });
});
