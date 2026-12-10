import { describe, expect, it, vi } from "vitest";

describe("environment validation", () => {
  it("rejects incomplete server configuration", async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    vi.stubEnv("ACCESS_KEY_PEPPER", "");
    vi.stubEnv("PARTICIPANT_SESSION_SECRET", "");
    const { serverEnv } = await import("@/lib/env");
    expect(() => serverEnv()).toThrow(/environment/i);
  });

  it("returns validated public configuration", async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "public-key");
    const { publicEnv } = await import("@/lib/env");
    expect(publicEnv()).toEqual({ url: "https://example.supabase.co", key: "public-key" });
  });
});

describe("media URL handling", () => {
  it.each([
    ["https://youtu.be/abc_123", "https://www.youtube-nocookie.com/embed/abc_123"],
    ["https://www.youtube.com/watch?v=abc_123", "https://www.youtube-nocookie.com/embed/abc_123"],
    ["https://www.youtube.com/shorts/abc_123", "https://www.youtube-nocookie.com/embed/abc_123"],
    ["https://vimeo.com/98765", "https://player.vimeo.com/video/98765"],
  ])("normalizes supported external URL %s", async (raw, expected) => {
    const { safeEmbedUrl } = await import("@/lib/media");
    expect(safeEmbedUrl(raw)).toBe(expected);
  });

  it("rejects unsafe, malformed, and empty URLs", async () => {
    const { safeEmbedUrl } = await import("@/lib/media");
    expect(safeEmbedUrl(null)).toBeNull();
    expect(safeEmbedUrl("javascript:alert(1)")).toBeNull();
    expect(safeEmbedUrl("https://example.com/video")).toBeNull();
    expect(safeEmbedUrl("not a url")).toBeNull();
  });
});

describe("same-origin protection", () => {
  it("allows only the canonical origin", async () => {
    const { assertSameOrigin } = await import("@/lib/http");
    expect(() => assertSameOrigin(new Request("https://app.test/api", { headers: { origin: "https://app.test", host: "app.test" } }))).not.toThrow();
    expect(() => assertSameOrigin(new Request("https://app.test/api", { headers: { host: "app.test" } }))).toThrow();
    expect(() => assertSameOrigin(new Request("https://app.test/api", { headers: { origin: "http://app.test", "x-forwarded-host": "app.test" } }))).toThrow();
    expect(() => assertSameOrigin(new Request("https://app.test/api", { headers: { origin: "null" } }))).toThrow();
  });

  it("rejects a foreign origin", async () => {
    const { assertSameOrigin } = await import("@/lib/http");
    expect(() => assertSameOrigin(new Request("https://app.test/api", { headers: { origin: "https://evil.test", host: "app.test" } }))).toThrow(/источник|РќРµРґРѕРїСѓСЃС‚/i);
  });
});
