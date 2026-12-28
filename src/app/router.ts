export type RouteName =
  | "home"
  | "setup"
  | "questions"
  | "interview"
  | "report"
  | "bank"
  | "cards"
  | "settings";

export type Route = { name: RouteName; param?: string };

const ROUTE_NAMES: RouteName[] = [
  "home",
  "setup",
  "questions",
  "interview",
  "report",
  "bank",
  "cards",
  "settings",
];

/** 해시 라우트 파싱: #/home, #/report/<id> 등. 알 수 없으면 home */
export function parseHash(hash: string): Route {
  const cleaned = hash.replace(/^#\/?/, "").split("?")[0];
  const [first, second] = cleaned.split("/").filter(Boolean);
  if (!first) return { name: "home" };
  if ((ROUTE_NAMES as string[]).includes(first)) {
    const name = first as RouteName;
    if (name === "report" && second) {
      let param = second;
      try {
        param = decodeURIComponent(second);
      } catch {
        // 잘못된 퍼센트 인코딩이 있어도 화면 오류로 번지지 않게 원문을 그대로 쓴다.
      }
      return { name, param };
    }
    return { name };
  }
  return { name: "home" };
}

export function routeToHash(route: Route): string {
  if (route.name === "home") return "#/home";
  if (route.name === "report" && route.param) {
    return `#/report/${encodeURIComponent(route.param)}`;
  }
  return `#/${route.name}`;
}

export function currentRoute(): Route {
  return parseHash(window.location.hash);
}

export function navigate(path: string): void {
  const target = path.startsWith("#") ? path : `#${path.startsWith("/") ? path : `/${path}`}`;
  if (window.location.hash === target) {
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  } else {
    window.location.hash = target;
  }
}
