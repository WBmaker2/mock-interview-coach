import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as {
  version: string;
};

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self' https://generativelanguage.googleapis.com; base-uri 'none'; form-action 'none'";

/**
 * 개발 서버에서는 Vite가 CSS를 <style>로 주입하므로,
 * 빌드 결과물(index.html)에만 엄격한 CSP 메타 태그를 넣는다.
 */
function cspMetaPlugin(): Plugin {
  return {
    name: "mock-interview-coach-csp",
    apply: "build",
    transformIndexHtml(html) {
      return html.replace(
        "<!--CSP_META-->",
        `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
      );
    },
  };
}

export default defineConfig({
  base: process.env.GITHUB_ACTIONS ? "/mock-interview-coach/" : "/",
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [
    cspMetaPlugin(),
    VitePWA({
      // 새 버전은 대기 상태로 두고, 사용자가 업데이트 배너에서 '새로고침'을 누를 때 활성화한다.
      registerType: "prompt",
      injectRegister: null,
      manifest: false,
      includeAssets: [
        "icons/icon.svg",
        "icons/icon-192.png",
        "icons/icon-512.png",
        "manifest.webmanifest",
      ],
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,webmanifest}"],
        navigateFallback: "index.html",
        runtimeCaching: [],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: false,
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  build: {
    target: "es2022",
    sourcemap: false,
  },
});
