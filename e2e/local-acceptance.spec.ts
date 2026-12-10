import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

type CreatedKey = { id: string; participantId: string; rawKey: string };
const origin = "http://localhost:3179";
const av = (name: string) => ({
  name, avatar: {
    name: "test.png",
    mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRuoAAAAASUVORK5CYII=", "base64"),
  },
});

async function enter(page: Page, key: string) {
  await page.goto("/login");
  await page.getByLabel("Ключ доступа").fill(key);
  await page.getByRole("button", { name: /Продолжить/ }).click();
  await expect(page).toHaveURL(/\/vote$/);
}

function api(request: APIRequestContext) {
  return async (method: string, url: string, options: { data?: object; multipart?: Record<string, string | ReturnType<typeof av>["avatar"]> } = {}, status = 200) => {
    const response = await request.fetch(url, { method, headers: { Origin: origin }, ...options });
    expect(response.status(), `${method} ${url}`).toBe(status);
    return response.json();
  };
}

test("@integration local Supabase acceptance from administration to reset", async ({ browser, baseURL }) => {
  test.skip(process.env.E2E_LOCAL_ACCEPTANCE !== "1", "Run the local Supabase test harness");
  expect(baseURL).toBe(origin);
  test.setTimeout(120_000);
  const admin = await browser.newContext({ baseURL });
  const first = await browser.newContext({ baseURL });
  const second = await browser.newContext({ baseURL });
  const adminApi = api(admin.request);
  const firstApi = api(first.request);
  const secondApi = api(second.request);
  try {
    const panel = await admin.newPage();
    await panel.goto("/admin/login");
    await panel.getByLabel("Email").fill(process.env.E2E_ADMIN_EMAIL!);
    await panel.getByLabel("Пароль").fill(process.env.E2E_ADMIN_PASSWORD!);
    await panel.getByRole("button", { name: "Войти в панель" }).click();
    await expect(panel).toHaveURL(/\/admin$/);
    const { participant: a } = await adminApi("POST", "/api/admin/participants", { multipart: av("Acceptance Alice") }, 201);
    const { participant: b } = await adminApi("POST", "/api/admin/participants", { multipart: av("Acceptance Bob") }, 201);
    const { participant: c } = await adminApi("POST", "/api/admin/participants", { multipart: { name: "Acceptance Carol" } }, 201);
    expect(a.avatarUrl).toBeTruthy();
    expect((await admin.request.get(a.avatarUrl)).ok()).toBe(true);
    await panel.goto("/admin?tab=participants");
    await expect(panel.getByText("Acceptance Alice", { exact: true })).toBeVisible();
    const { nomination: n } = await adminApi("POST", "/api/admin/nominations", { data: { title: "Acceptance award", sortOrder: -30 } }, 201);
    const { nomination: n2 } = await adminApi("POST", "/api/admin/nominations", { data: { title: "Other award", sortOrder: -20 } }, 201);
    await adminApi("PATCH", `/api/admin/nominations/${n.id}`, { data: { title: "Acceptance award edited" } });
    await adminApi("PUT", `/api/admin/nominations/${n.id}/candidates`, { data: { participantIds: [a.id, b.id, c.id] } });
    await adminApi("PUT", `/api/admin/nominations/${n2.id}/candidates`, { data: { participantIds: [c.id] } });
    const clip = readFileSync(process.env.E2E_CLIP_PATH!);
    const { path, token } = await adminApi("POST", "/api/admin/storage/clip-upload", { data: { nominationId: n.id, mimeType: "video/mp4", size: clip.length } });
    const storage = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
    const uploaded = await storage.storage.from("clips").uploadToSignedUrl(path, token, clip, { contentType: "video/mp4" });
    expect(uploaded.error).toBeNull();
    const { clip: stored } = await adminApi("POST", "/api/admin/clips", { multipart: { nominationId: n.id, title: "Acceptance MP4", storagePath: path } }, 201);
    await adminApi("POST", "/api/admin/clips", { multipart: { nominationId: n.id, title: "External clip", externalUrl: "https://youtu.be/aqz-KE-bpKQ" } }, 201);
    const { keys }: { keys: CreatedKey[] } = await adminApi("POST", "/api/admin/keys", { data: { participantIds: [a.id, b.id] } }, 201);
    const keyA = keys.find(k => k.participantId === a.id)!;
    const keyB = keys.find(k => k.participantId === b.id)!;
    await adminApi("PATCH", "/api/admin/voting", { data: { action: "open" } });
    const voting = await first.newPage();
    const otherPage = await second.newPage();
    await Promise.all([enter(voting, keyA.rawKey), enter(otherPage, keyB.rawKey)]);
    await expect(voting.getByRole("heading", { name: "Acceptance award edited" })).toBeVisible();
    await voting.getByRole("button", { name: "Открыть клип: Acceptance MP4" }).click();
    const player = voting.getByRole("dialog").locator("video");
    await expect.poll(() => player.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThan(0);
    await player.evaluate((v: HTMLVideoElement) => { v.currentTime = 2; });
    await expect.poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThanOrEqual(1.9);
    await voting.keyboard.press("Escape");
    await expect(voting.getByRole("dialog")).not.toBeVisible();
    await firstApi("POST", "/api/ballot/submit", { data: { votes: [{ nominationId: n.id, candidateId: a.id }] } }, 400);
    const choice = voting.getByRole("radio", { name: "Acceptance Carol" });
    await choice.click();
    await voting.reload();
    await expect(choice).toHaveAttribute("aria-checked", "true");
    await voting.getByRole("button", { name: "Следующая" }).click();
    await expect(voting.getByRole("radio")).toHaveCount(1);
    for (let index = 0; index < 30; index++) {
      if (await voting.getByRole("button", { name: "Подтвердить голос" }).isVisible()) break;
      await voting.getByRole("button", { name: "Пропустить" }).click();
    }
    await voting.getByRole("button", { name: "Подтвердить голос" }).click();
    await expect(voting.getByRole("heading", { name: "Ваш голос принят" })).toBeVisible();
    await firstApi("POST", "/api/ballot/submit", { data: { votes: [] } }, 409);
    await secondApi("POST", "/api/ballot/submit", { data: { votes: [{ nominationId: n.id, candidateId: c.id }] } }, 201);
    await adminApi("PATCH", `/api/admin/keys/${keyB.id}`, { data: { action: "revoke" } });
    await secondApi("GET", "/api/ballot", {}, 401);
    const { key: replacement } = await adminApi("PATCH", `/api/admin/keys/${keyB.id}`, { data: { action: "reissue" } });
    await enter(otherPage, replacement.rawKey);
    await expect(otherPage.getByRole("heading", { name: "Ваш голос принят" })).toBeVisible();
    const { participants } = await adminApi("GET", "/api/admin/participants");
    expect(participants.find((p: { id: string }) => p.id === b.id)).toMatchObject({ hasVoted: true, accessKeyCount: 2 });
    expect(participants.find((p: { id: string }) => p.id === c.id)).toMatchObject({ hasVoted: false, accessKeyCount: 0 });
    await adminApi("PATCH", "/api/admin/voting", { data: { action: "close" } });
    await adminApi("PUT", `/api/admin/nominations/${n.id}/candidates`, { data: { participantIds: [c.id] } }, 409);
    const { results } = await adminApi("GET", "/api/admin/voting");
    expect(results.find((r: { id: string }) => r.id === n.id)).toMatchObject({ totalVotes: 2, winners: [{ id: c.id, votes: 2 }] });
    await firstApi("GET", "/api/results", {}, 403);
    await adminApi("PATCH", "/api/admin/voting", { data: { action: "publish" } });
    await voting.goto("/results");
    await voting.getByRole("button", { name: "Режим церемонии" }).click();
    await voting.getByRole("button", { name: "Объявить результат" }).click();
    await expect(voting.getByText("Acceptance Carol", { exact: true })).toBeVisible();
    const exported = await adminApi("GET", "/api/admin/export");
    expect(exported.election.submittedBallots).toBe(2);
    expect(JSON.stringify(exported)).not.toContain("key_hash");
    await adminApi("DELETE", `/api/admin/clips/${stored.id}`);
    await firstApi("GET", `/api/clips/${stored.id}`, {}, 404);
    await adminApi("POST", "/api/admin/storage/cleanup");
    await adminApi("PATCH", "/api/admin/voting", { data: { action: "reset", confirmation: "СБРОС" } });
    expect(await adminApi("GET", "/api/admin/voting")).toMatchObject({ status: "preparation", submittedBallots: 0 });
  } finally {
    await Promise.all([admin.close(), first.close(), second.close()]);
  }
});
