/** 인라인 SVG 아이콘 (외부 아이콘 폰트·CDN 없음). 색·모양만으로 의미를 전달하지 않도록 항상 텍스트와 함께 쓴다. */
const SVG_NS = "http://www.w3.org/2000/svg";

type IconDef = { paths: string[]; circles?: [number, number, number][]; rects?: [number, number, number, number, number?][] };

const ICONS: Record<string, IconDef> = {
  home: { paths: ["M3 11l9-8 9 8", "M5 10v10h14V10"] },
  book: { paths: ["M4 19.5A2.5 2.5 0 0 1 6.5 17H20", "M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"] },
  cards: { paths: ["M7 9h10", "M7 13h6"], rects: [[3, 5, 18, 14, 2]] },
  settings: {
    paths: [
      "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z",
    ],
    circles: [[12, 12, 3]],
  },
  help: { paths: ["M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3", "M12 17h.01"], circles: [[12, 12, 10]] },
  speaker: { paths: ["M11 5L6 9H2v6h4l5 4V5z", "M15.54 8.46a5 5 0 0 1 0 7.07", "M19.07 4.93a10 10 0 0 1 0 14.14"] },
  mic: { paths: ["M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z", "M19 10v2a7 7 0 0 1-14 0v-2", "M12 19v4", "M8 23h8"] },
  clock: { paths: ["M12 6v6l4 2"], circles: [[12, 12, 10]] },
  check: { paths: ["M20 6L9 17l-5-5"] },
  alert: { paths: ["M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z", "M12 9v4", "M12 17h.01"] },
  bulb: { paths: ["M9 18h6", "M10 22h4", "M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14"] },
  "arrow-left": { paths: ["M19 12H5", "M12 19l-7-7 7-7"] },
  "arrow-right": { paths: ["M5 12h14", "M12 5l7 7-7 7"] },
  print: { paths: ["M6 9V2h12v7", "M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"], rects: [[6, 14, 12, 8, 0]] },
  plus: { paths: ["M12 5v14", "M5 12h14"] },
  trash: { paths: ["M3 6h18", "M8 6V4h8v2", "M19 6l-1 14H6L5 6", "M10 11v6", "M14 11v6"] },
  refresh: { paths: ["M23 4v6h-6", "M1 20v-6h6", "M3.51 9a9 9 0 0 1 14.85-3.36L23 10", "M1 14l4.64 4.36A9 9 0 0 0 20.49 15"] },
  close: { paths: ["M18 6L6 18", "M6 6l12 12"] },
  up: { paths: ["M18 15l-6-6-6 6"] },
  down: { paths: ["M6 9l6 6 6-6"] },
  lock: { paths: ["M7 11V7a5 5 0 0 1 10 0v4"], rects: [[3, 11, 18, 11, 2]] },
  edit: { paths: ["M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7", "M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"] },
  target: { paths: [], circles: [[12, 12, 10], [12, 12, 6], [12, 12, 2]] },
  users: { paths: ["M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2", "M23 21v-2a4 4 0 0 0-3-3.87", "M16 3.13a4 4 0 0 1 0 7.75"], circles: [[9, 7, 4]] },
  shield: { paths: ["M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"] },
  play: { paths: ["M5 3l14 9-14 9V3z"] },
  history: { paths: ["M12 7v5l3 2"], circles: [[12, 12, 10]] },
  sparkle: { paths: ["M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"] },
  key: { paths: ["M11.4 11.6L21 2", "M17 6l3 3", "M15 8l2 2"], circles: [[7.5, 15.5, 5.5]] },
  external: { paths: ["M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6", "M15 3h6v6", "M10 14L21 3"] },
  download: { paths: ["M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", "M7 10l5 5 5-5", "M12 15V3"] },
  upload: { paths: ["M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", "M17 8l-5-5-5 5", "M12 3v12"] },
  swap: { paths: ["M7 16l-4-4 4-4", "M3 12h18", "M17 8l4 4-4 4"] },
};

export function icon(name: string, size = 20, className = "icon"): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.setAttribute("class", className);
  const def = ICONS[name] ?? ICONS.help;
  for (const [x, y, w, hgt, rx] of def.rects ?? []) {
    const rect = document.createElementNS(SVG_NS, "rect");
    rect.setAttribute("x", String(x));
    rect.setAttribute("y", String(y));
    rect.setAttribute("width", String(w));
    rect.setAttribute("height", String(hgt));
    if (rx) rect.setAttribute("rx", String(rx));
    svg.appendChild(rect);
  }
  for (const [cx, cy, r] of def.circles ?? []) {
    const circle = document.createElementNS(SVG_NS, "circle");
    circle.setAttribute("cx", String(cx));
    circle.setAttribute("cy", String(cy));
    circle.setAttribute("r", String(r));
    svg.appendChild(circle);
  }
  for (const d of def.paths) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
  }
  return svg;
}
