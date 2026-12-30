import { expect, test, type Page } from "@playwright/test";

async function login(page: Page, who: string, next: string) {
  await page.goto(`/login?next=${next}`);
  await page.locator('input[autocomplete="email"]').first().fill(`${who}@example.test`);
  await page.locator('input[autocomplete="current-password"]').fill("E2e-only!Password-482");
  await page.getByRole("button", { name: "Entrar", exact: true }).first().click();
  await expect(page).toHaveURL((url) => url.pathname === next);
}

test("the team enables referrals, a student invites a friend and both get paid days", async ({ page, browser }) => {
  const shot = async (target: Page, name: string) => {
    if (!process.env.OUT) return;
    for (const theme of ["claro", "escuro"]) {
      await target.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), theme === "escuro");
      await target.waitForTimeout(250);
      await target.screenshot({ path: `${process.env.OUT}/${name}-${theme}.png` });
    }
  };
  await login(page, "admin", "/admin/configuracoes/indicacoes");
  await page.getByLabel("Ligar para os alunos").check();
  await page.getByLabel("Questões que o convidado precisa responder").fill("1");
  await page.getByLabel("Em quantos dias diferentes").fill("1");
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(page.getByText("Programa salvo e ligado para os alunos.")).toBeVisible();
  await shot(page, "admin");

  const mobile = { baseURL: "http://127.0.0.1:3100", viewport: { width: 390, height: 844 } };
  const student = await (await browser.newContext(mobile)).newPage();
  await login(student, "student", "/indicar");
  const link = await student.getByLabel("Seu link de convite").inputValue();
  expect(link).toMatch(/\/convite\/[a-z0-9]{8}$/);
  await expect(student.getByText("Ninguém entrou pelo seu link ainda.")).toBeVisible();
  await expect(student.getByText("responde a 1 questão.", { exact: false })).toBeVisible();
  await student.getByRole("button", { name: "Abrir menu" }).click();
  await expect(student.getByRole("link", { name: "Indique amigos" })).toBeVisible();
  await student.reload();
  await expect(student.getByLabel("Seu link de convite")).toBeVisible();
  await shot(student, "indicar");

  const friend = await (await browser.newContext(mobile)).newPage();
  await friend.goto(link);
  await expect(friend.getByRole("heading", { name: "Você ganhou um convite: 7 dias do plano Padrão" })).toBeVisible();
  await shot(friend, "convite");
  await friend.getByRole("link", { name: "Criar conta grátis" }).click();
  const form = friend.locator('[aria-hidden="false"]').filter({ has: friend.getByPlaceholder("seu_usuario") }).first();
  await form.locator('input[type="email"]').fill("convidado@example.test");
  await form.getByPlaceholder("seu_usuario").fill("convidado_e2e");
  for (const field of await form.locator('input[type="password"]').all()) await field.fill("E2e-only!Password-482");
  await form.getByRole("checkbox").first().check();
  const claimed = friend.waitForResponse((response) => response.url().endsWith("/api/referrals/claim/") && response.request().method() === "POST");
  await form.getByRole("button", { name: /Criar conta/ }).click();
  expect(await (await claimed).json()).toEqual({ accepted: true });

  await friend.goto("/questions");
  const question = friend.getByRole("article").filter({ hasText: "Concordância verbal: qual alternativa está correta?" });
  await question.getByText("Os candidatos estudam.", { exact: true }).click();
  const saved = friend.waitForResponse((response) => response.url().endsWith("/answer/"));
  await question.getByRole("button", { name: /^(Responder|Confirmar)/ }).click();
  await saved;
  for (const person of [friend, student]) {
    await person.goto("/plans");
    await expect(person.getByRole("region", { name: "Sua assinatura" }).getByText("Padrão", { exact: true })).toBeVisible();
  }
  await student.goto("/indicar");
  await expect(student.getByText("Recompensa recebida")).toBeVisible();
  await expect(student.getByText("con•••")).toBeVisible();
  for (const target of [student, friend]) expect(await target.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();

  // The student keeps the paid days, so this file must run after the free-plan ones.
  await page.getByLabel("Ligar para os alunos").uncheck();
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(page.getByText("Ele está desligado para os alunos.", { exact: false })).toBeVisible();
  await student.reload();
  await student.getByRole("button", { name: "Abrir menu" }).click();
  await expect(student.getByRole("link", { name: "Caderno de Erros" })).toBeVisible();
  await expect(student.getByRole("link", { name: "Indique amigos" })).toHaveCount(0);
  await expect(student.getByText("não está disponível no momento", { exact: false })).toBeVisible();
});
