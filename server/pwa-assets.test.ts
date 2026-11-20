import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");
const manifestPath = resolve(root, "client/public/manifest.webmanifest");
const indexSource = readFileSync(resolve(root, "client/index.html"), "utf8");
const mainSource = readFileSync(resolve(root, "client/src/main.tsx"), "utf8");
const serviceWorkerSource = readFileSync(
  resolve(root, "client/public/service-worker.js"),
  "utf8",
);

const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
  name: string;
  short_name: string;
  start_url: string;
  display: string;
  background_color: string;
  theme_color: string;
  icons: Array<{ src: string; sizes: string }>;
};

describe("PWA assets and registration", () => {
  it("defines an installable standalone manifest", () => {
    expect(manifest.name).toBe("Band 隊管理系統");
    expect(manifest.short_name).toBeTruthy();
    expect(manifest.start_url).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.background_color).toBe("#FFF8E1");
    expect(manifest.theme_color).toBe("#F4D03F");
    expect(manifest.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ src: "/pwa/icon-192.png", sizes: "192x192" }),
        expect.objectContaining({ src: "/pwa/icon-512.png", sizes: "512x512" }),
      ]),
    );
  });

  it("ships both icon files and iOS metadata", () => {
    expect(existsSync(resolve(root, "client/public/pwa/icon-192.png"))).toBe(true);
    expect(existsSync(resolve(root, "client/public/pwa/icon-512.png"))).toBe(true);
    expect(indexSource).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(indexSource).toContain('name="apple-mobile-web-app-capable" content="yes"');
    expect(indexSource).toContain('name="apple-mobile-web-app-status-bar-style"');
    expect(indexSource).toContain('rel="apple-touch-icon" sizes="192x192" href="/pwa/icon-192.png"');
  });

  it("registers the existing push service worker without caching dynamic endpoints", () => {
    expect(mainSource).toContain("navigator.serviceWorker.register('/service-worker.js'");
    expect(serviceWorkerSource).toContain("event.request.url.includes('/api/')");
    expect(serviceWorkerSource).toContain("event.request.url.includes('/socket.io/')");
  });
});
