import { expect, test, type Browser } from "@playwright/test";

async function openQuestions(browser: Browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  // The fixture has a single question; only the totals are replaced here.
  await page.route(/\/api\/questions\/\?/, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    body.count = new URL(route.request().url()).searchParams.has("discipline") ? 12 : 120;
    await route.fulfill({ response, json: body });
  });
  await page.goto("/login?next=/questions");
  await page.locator('input[autocomplete="email"]').first().fill("student@example.test");
  await page.locator('input[type="password"]').first().fill("E2e-only!Password-482");
  await page.keyboard.press("Enter");
  await page.waitForURL((url) => url.pathname === "/questions");
  return page;
}

test("a total narrowed by filters saved in one browser is explained and can be reset", async ({ browser }) => {
  const [first, second] = await Promise.all([openQuestions(browser), openQuestions(browser)]);
  await expect(first.getByText("120 questões encontradas", { exact: true })).toBeVisible();
  await first.getByRole("region", { name: "Filtros de questões" }).getByLabel("Disciplina").selectOption("Português");
  await expect(first.getByText("12 questões encontradas", { exact: true })).toBeVisible();
  await expect(first.getByText("Filtros aplicados: Português.")).toBeVisible();

  await Promise.all([first.reload(), second.reload()]);
  await expect(first.getByText("12 questões encontradas", { exact: true })).toBeVisible();
  await expect(first.getByText("Filtros salvos neste navegador: Português.")).toBeVisible();
  await expect(second.getByText("120 questões encontradas", { exact: true })).toBeVisible();
  await expect(second.getByRole("button", { name: "Ver todas" })).toHaveCount(0);
  await first.screenshot({ path: test.info().outputPath("total.png") });

  await first.getByRole("button", { name: "Ver todas" }).click();
  await expect(first.getByText("120 questões encontradas", { exact: true })).toBeVisible();
  await first.reload();
  await expect(first.getByText("120 questões encontradas", { exact: true })).toBeVisible();
  await Promise.all([first.context().close(), second.context().close()]);
});
