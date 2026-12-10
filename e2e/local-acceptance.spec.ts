import { expect, test } from "@playwright/test";

test("Discord entry links preserve the requested destination", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Войти через Discord" })).toHaveAttribute("href", "/api/auth/discord?next=/vote");
  await page.goto("/login?next=%2Fresults");
  await expect(page.getByRole("heading", { name: "Вход через Discord" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Продолжить через Discord" })).toHaveAttribute("href", "/api/auth/discord?next=/results");
});

test("blocked Discord participant sees the account identifier", async ({ page }) => {
  await page.goto("/login?error=denied&discordId=123456789012345678");
  await expect(page.getByRole("alert").filter({hasText:"нет доступа"})).toContainText("нет доступа к голосованию");
  await expect(page.getByText("123456789012345678",{exact:true})).toBeVisible();
});

test("authorized participant can restore a ballot draft with mocked role data", async ({ page }) => {
  await page.route("**/api/ballot", route => route.fulfill({ json: {
    participant: { id: "p1", name: "Участник", discordId: "123" }, votingStatus: "open", hasVoted: false,
    nominations: [{ id: "n1", title: "Проверка", candidates: [{ id: "p2", name: "Кандидат" }] }],
  } }));
  await page.goto("/vote");
  await page.getByRole("radio", { name: "Кандидат" }).click();
  await page.reload();
  await expect(page.getByRole("radio", { name: "Кандидат" })).toHaveAttribute("aria-checked", "true");
});
