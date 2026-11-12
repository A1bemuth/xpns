import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const manifest = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
describe("PWA assets", () => {
  it("defines a stable standalone app at the origin root", () => {
    expect(manifest).toMatchObject({ id: "/", start_url: "/", scope: "/", display: "standalone",
      lang: "ru", name: "Вместе — групповой бюджет", short_name: "Вместе",
      theme_color: "#f2f3f2", background_color: "#f2f3f2" });
    expect(manifest.icons).toEqual([
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ]);
  });
  it.each([
    ["icon-192", 192], ["icon-512", 512], ["maskable-512", 512], ["apple-touch-icon", 180],
  ])("ships a PNG with the declared dimensions: %s", (name, size) => {
    const png = readFileSync(`public/icons/${name}.png`);
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([size, size]);
  });
  it("connects the manifest and Apple metadata in the entry document", () => {
    const html = readFileSync("index.html", "utf8");
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest"');
    expect(html).toContain('<link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png"');
    expect(html).toContain('name="apple-mobile-web-app-capable" content="yes"');
    expect(html).toContain('name="apple-mobile-web-app-title" content="Вместе"');
    expect(html).not.toContain("демонстрационный прототип");
  });
});
