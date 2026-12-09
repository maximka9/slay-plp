import { describe, expect, it, vi } from "vitest";

describe("participant access keys", () => {
  it("normalizes keys consistently", async () => {
    const { normalizeAccessKey } = await import("@/lib/auth/participant");
    expect(normalizeAccessKey(" plp-2026-ab cd-2345 ")).toBe("PLP-2026-ABCD-2345");
  });

  it("generates a cryptographically random key with 60 bits of payload", async () => {
    const { generateAccessKey } = await import("@/lib/auth/participant");
    expect(generateAccessKey()).toMatch(/^PLP-2026-[A-HJ-NP-Z2-9]{4}(?:-[A-HJ-NP-Z2-9]{4}){2}$/);
  });

  it("hashes the normalized key deterministically with the pepper", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "public-anon-key-1234567890");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key-12345678901234567890");
    vi.stubEnv("ACCESS_KEY_PEPPER", "pepper-that-is-at-least-32-characters");
    vi.stubEnv("PARTICIPANT_SESSION_SECRET", "secret-that-is-at-least-32-characters");
    const { hashAccessKey } = await import("@/lib/auth/participant");
    expect(hashAccessKey(" plp-2026-ab cd-2345 ")).toBe(hashAccessKey("PLP-2026-ABCD-2345"));
    expect(hashAccessKey("PLP-2026-ABCD-2345")).toMatch(/^[a-f0-9]{64}$/);
  });
});
