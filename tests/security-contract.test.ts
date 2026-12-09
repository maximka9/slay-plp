import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

describe("HTTP security contract", () => {
  it("sets a restrictive CSP and standard hardening headers", () => {
    const config = read("next.config.ts");
    expect(config).toContain("object-src 'none'");
    expect(config).toContain("frame-ancestors 'none'");
    expect(config).toContain("X-Content-Type-Options");
    expect(config).toContain("Content-Security-Policy");
  });

  it("uses direct signed uploads instead of piping clips through Next", () => {
    const uploadRoute = read("app/api/admin/storage/clip-upload/route.ts");
    const adminUi = read("components/admin/AdminShell.tsx");
    expect(uploadRoute).toContain("createSignedUploadUrl");
    expect(adminUi).toContain("uploadToSignedUrl");
    expect(read("app/api/admin/clips/route.ts")).not.toContain("arrayBuffer(");
  });

  it("does not cache participant ballots or published results", () => {
    expect(read("app/api/ballot/route.ts")).toMatch(/Cache-Control[^\n]+no-store/);
    expect(read("app/api/results/route.ts")).toMatch(/Cache-Control[^\n]+no-store/);
  });
});
