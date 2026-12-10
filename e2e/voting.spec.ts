import { test, expect } from "@playwright/test";

test("rejects a foreign origin and redirects an anonymous results visitor", async ({ page, request }) => {
  const response = await request.post("/api/auth/key", { headers: { Origin: "https://example.test" }, data: { key: "TEST-ACCESS-1234" } });
  expect(response.status()).toBe(403);
  await page.goto("/results");
  await expect(page).toHaveURL(/\/login\?next=\/results$/);
  await expect(page.getByLabel("Ключ доступа")).toBeVisible();
});

test("submits a ballot on a dedicated, preconfigured Supabase project", async ({ page }) => {
  const key = process.env.E2E_PARTICIPANT_KEY;
  test.skip(!process.env.E2E_BASE_URL || !key || process.env.E2E_ISOLATED !== "1", "Requires an isolated test election with a fresh key and open voting");
  await page.goto("/login");
  await page.getByLabel("Ключ доступа").fill(key!);
  await page.getByRole("button", { name: /Продолжить/ }).click();
  await expect(page).toHaveURL(/\/vote$/);
  const choice = page.getByRole("radio").first();
  await choice.click();
  await page.reload();
  await expect(page.getByRole("radio").first()).toHaveAttribute("aria-checked", "true");
  for (let index = 0; index < 100; index++) {
    if (await page.getByRole("button", { name: "Подтвердить голос" }).isVisible()) break;
    await page.getByRole("button", { name: /Следующая|Проверить голос/ }).click();
  }
  await page.getByRole("button", { name: "Подтвердить голос" }).click();
  await expect(page.getByRole("heading", { name: /Ваш голос принят/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: /Ваш голос принят/ })).toBeVisible();
});

test("hosts a ceremony with an explicit reveal and all tied leaders", async ({ page }) => {
  await page.route("**/api/results", route => route.fulfill({ json: { results: [
    { id: "one", title: "ЗАВОЗ ГОДА", description: "Номинация с ничьей", winners: [
      { id: "a", name: "Первый лидер", votes: 5, percentage: 50 },
      { id: "b", name: "Второй лидер", votes: 5, percentage: 50 },
    ], totalVotes: 10, tie: true },
    { id: "two", title: "SLAY KING", description: "Номинация без голосов", winners: [], totalVotes: 0 },
  ] } }));
  await page.goto("/results");
  await page.getByRole("button", { name: "Режим церемонии" }).click();
  await expect(page.getByRole("heading", { name: "ЗАВОЗ ГОДА" })).toBeVisible();
  await expect(page.getByText("Первый лидер")).toHaveCount(0);
  await page.getByRole("button", { name: "Объявить результат" }).click();
  await expect(page.getByText("Первый лидер")).toBeVisible();
  await expect(page.getByText("Второй лидер")).toBeVisible();
  await expect(page.getByText("5 голосов · 50%")).toHaveCount(0);
  await page.getByRole("button", { name: "Показать голоса" }).click();
  await expect(page.getByText("5 голосов · 50%")).toHaveCount(2);
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("heading", { name: "SLAY KING" })).toBeVisible();
  await page.getByRole("button", { name: "Объявить результат" }).click();
  await expect(page.getByText("Нет действительных голосов")).toBeVisible();
});

test("restores a mobile draft and closes the clip dialog", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("https://www.youtube-nocookie.com/**", route => route.fulfill({ body: "Video fixture" }));
  await page.route("https://i.ytimg.com/**", route => route.fulfill({ status: 404 }));
  await page.route("**/api/ballot", route => route.fulfill({ json: {
    participant: { id: "p1", name: "Участник" }, votingStatus: "open", hasVoted: false, nominations: [
      { id: "n1", title: "ЗАВОЗ ГОДА", icon: "clapperboard", candidates: [{ id: "p2", name: "Кандидат" }], clips: [
        { id: "c1", title: "Проверка клипа", media: { kind: "embed", url: "https://www.youtube-nocookie.com/embed/abc_123" } },
      ] },
      { id: "n2", title: "SLAY KING", icon: "crown", candidates: [] },
    ],
  } }));
  await page.goto("/vote");
  await page.getByRole("radio", { name: "Кандидат" }).click();
  await page.reload();
  await expect(page.getByRole("radio")).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Открыть клип: Проверка клипа" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.locator("iframe")).not.toHaveAttribute("src", /autoplay/);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByRole("button", { name: "Следующая" }).click();
  await expect(page.getByText("В этой номинации нет доступных кандидатов. Её можно пропустить.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
