import { expect, test } from "@playwright/test";

test("one button takes the student from one task of the day to the next", async ({ page }) => {
  const task = { minutes: 20, discipline: null, topic: null, plan: null, block_kind: null, questions: null, accuracy: null, total: null, syllabus: null };
  await page.route("**/api/today/", (route) => route.fulfill({
    status: 200, contentType: "application/json",
    headers: { "Access-Control-Allow-Origin": "http://127.0.0.1:3100", "Access-Control-Allow-Credentials": "true" },
    body: JSON.stringify({ minutes: 60, planned_minutes: 40, left_blocks: 0, answered_today: 0, has_plan: false, target: null, syllabi_available: false, tasks: [
      { ...task, kind: "review", questions: 5, total: 5 },
      { ...task, kind: "weak", discipline: "Português", accuracy: 40, questions: 10 },
    ] }),
  }));
  const shot = async (name: string) => {
    if (!process.env.OUT) return;
    for (const theme of ["claro", "escuro"]) {
      await page.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), theme === "escuro");
      await page.waitForTimeout(250);
      await page.screenshot({ path: `${process.env.OUT}/${name}-${theme}.png` });
    }
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login?next=/dashboard");
  await page.locator('input[autocomplete="email"]').first().fill("student@example.test");
  await page.locator('input[autocomplete="current-password"]').fill("E2e-only!Password-482");
  await page.getByRole("button", { name: "Entrar", exact: true }).first().click();
  const start = page.getByRole("button", { name: "Começar o dia" });
  await start.scrollIntoViewIfNeeded();
  await shot("painel");
  await start.click();

  const guide = page.getByRole("region", { name: "Tarefas do dia" });
  await page.waitForURL("**/questions?progress=review");
  await expect(guide).toContainText("Tarefa 1 de 2");
  await expect(guide).toContainText("Revisar 5 questões");
  await guide.getByRole("button", { name: "Próxima tarefa" }).click();
  await page.waitForURL(/\/questions\?discipline=Portugu/);
  await expect(guide).toContainText("Tarefa 2 de 2");
  await expect(page.getByText(/quest(ão|ões) encontradas?/).first()).toBeVisible();
  await expect(page.locator("label").filter({ hasText: /^Disciplina/ }).locator("select")).toHaveValue("Português");
  await shot("tarefa");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();

  // Wandering off keeps the guide and offers the way back.
  await page.goto("/erros");
  await guide.getByRole("link", { name: "Voltar à tarefa" }).click();
  await page.waitForURL(/\/questions\?discipline=Portugu/);
  await guide.getByRole("button", { name: "Concluir o dia" }).click();
  await page.waitForURL("**/dashboard");
  await expect(start).toBeVisible();
  await expect(guide).toHaveCount(0);

  await start.click();
  await page.waitForURL("**/questions?progress=review");
  await guide.getByRole("button", { name: "Sair das tarefas do dia" }).click();
  await expect(guide).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading").first()).toBeVisible();
  await expect(guide).toHaveCount(0);
});
