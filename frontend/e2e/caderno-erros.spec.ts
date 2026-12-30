import { expect, test } from "@playwright/test";

const STATEMENT = "Concordância verbal: qual alternativa está correta?";

test("a wrong answer enters the mistakes notebook and is redone from scratch", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/login?cadastro=1&next=/erros");
  const form = page.locator('[aria-hidden="false"]').filter({ has: page.getByPlaceholder("seu_usuario") }).first();
  await form.locator('input[type="email"]').fill("erros@example.test");
  await form.getByPlaceholder("seu_usuario").fill("erros_e2e");
  for (const field of await form.locator('input[type="password"]').all()) await field.fill("E2e-only!Password-482");
  await form.getByRole("checkbox").first().check();
  await form.getByRole("button", { name: /Criar conta/ }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/erros");
  await expect(page.getByText("Seu caderno está vazio", { exact: false })).toBeVisible();

  const answer = async (option: string) => {
    const question = page.getByRole("article").filter({ hasText: STATEMENT });
    await question.getByText(option, { exact: true }).click();
    const saved = page.waitForResponse((response) => response.url().endsWith("/answer/"));
    await question.getByRole("button", { name: /^(Responder|Confirmar)/ }).click();
    expect((await saved).status()).toBe(201);
  };
  await page.goto("/questions");
  await answer("Os candidatos estuda.");

  await page.goto("/erros");
  await expect(page.getByRole("heading", { name: "Português", exact: true })).toBeVisible();
  for (const dark of [false, true]) {
    await page.evaluate((value) => document.documentElement.classList.toggle("dark", value), dark);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(200);
      expect(await page.locator("main").last().evaluate((main) => getComputedStyle(main).backgroundColor !== "rgba(0, 0, 0, 0)")).toBeTruthy();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
      if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/erros-${dark ? "escuro" : "claro"}-${width}.png` });
    }
  }
  await page.getByRole("link", { name: "Refazer 1 questão" }).click();
  await expect(page.getByRole("link", { name: "Voltar ao caderno de erros" })).toBeVisible();
  await answer("Os candidatos estudam."); // Only possible if the old correction was cleared.
  await page.getByRole("link", { name: "Voltar ao caderno de erros" }).click();
  await expect(page.getByText("voltam amanhã", { exact: false }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /^Refazer/ })).toHaveCount(0);
  await page.goto("/questions"); // The notebook filter must not stick to the general list.
  await expect(page.getByLabel("Situação")).toHaveValue("");
  expect(errors).toEqual([]);
});
