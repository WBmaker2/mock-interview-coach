import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";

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
  plugins: [
    cspMetaPlugin(),
    VitePWA({
      registerType: "autoUpdate",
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
        skipWaiting: true,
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
