import { expect, it, vi } from "vitest";

const query = vi.hoisted(() => ({ order: vi.fn() }));
vi.mock("@/lib/auth/admin", () => ({ requireAdmin: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => ({ select: () => query }) }) }));
vi.mock("@/lib/media", () => ({ signedStorageUrls: async () => new Map() }));

it("normalizes singular PostgREST ballot relations and counts key history", async () => {
  query.order.mockResolvedValue({
    error: null,
    data: [
      { id: "new", ballots: null, access_keys: [] },
      { id: "voter", ballots: { id: "ballot" }, access_keys: [{ id: "used" }, { id: "revoked" }] },
      { id: "legacy", ballots: [{ id: "ballot" }], access_keys: null },
    ],
  });
  const { GET } = await import("@/app/api/admin/participants/route");
  const response = await GET();
  expect(response.status).toBe(200);
  expect((await response.json()).participants).toMatchObject([
    { id: "new", hasVoted: false, accessKeyCount: 0 },
    { id: "voter", hasVoted: true, accessKeyCount: 2 },
    { id: "legacy", hasVoted: true, accessKeyCount: 0 },
  ]);
});
