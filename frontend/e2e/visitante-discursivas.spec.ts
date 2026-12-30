import { expect, test, type Page } from "@playwright/test";

const API = "http://127.0.0.1:8100";

async function login(page: Page, user: string, path: string) {
  await page.goto(`/login?next=${encodeURIComponent(path)}`);
  await page.locator('input[autocomplete="email"]').first().fill(`${user}@example.test`);
  await page.locator('input[autocomplete="current-password"]').fill("E2e-only!Password-482");
  await page.getByRole("button", { name: "Entrar", exact: true }).first().click();
  await page.waitForURL((url) => url.pathname === path);
}

test("a student on the advanced plan has an essay graded as an estimate", async ({ page, browser }) => {
  const shot = async (name: string) => {
    if (!process.env.OUT) return;
    for (const theme of ["claro", "escuro"]) {
      await page.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), theme === "escuro");
      await page.waitForTimeout(250);
      await page.screenshot({ path: `${process.env.OUT}/${name}-${theme}.png`, fullPage: true });
    }
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "subscriber", "/discursivas");
  await expect(page.getByRole("heading", { name: "Correção disponível no plano Avançado" })).toBeVisible();
  await expect(page.getByLabel("Seu texto")).toHaveCount(0);

  const admin = await (await browser.newContext()).newPage();
  await login(admin, "admin", "/admin/usuarios");
  const users = await (await admin.request.get(`${API}/api/backoffice/users/?search=subscriber`)).json();
  const csrf = (await admin.context().cookies()).find((cookie) => cookie.name === "csrftoken")!.value;
  const plan = (slug: string) => admin.request.post(`${API}/api/backoffice/users/${users.results[0].id}/subscription/`, { headers: { "X-CSRFToken": csrf, Origin: "http://127.0.0.1:3100" }, data: { plan: slug, cycle: "mensal", status: "active" } });
  expect((await plan("avancado")).ok()).toBeTruthy();

  await page.reload();
  await expect(page.getByText("10 de 10 correções disponíveis neste mês", { exact: false })).toBeVisible();
  await expect(page.getByText("A nota é uma estimativa feita por inteligência artificial.")).toBeVisible();
  await page.getByRole("button", { name: "Sugerir um tema" }).click();
  await expect(page.getByLabel("Enunciado")).toHaveValue(/mobilidade urbana/);
  await page.getByLabel("Seu texto").fill("A mobilidade urbana é condição para outros direitos. Os ônibus está lotado e o trabalhador perde horas no trânsito.\n\n".repeat(4));
  await page.reload();
  await expect(page.getByLabel("Seu texto")).toHaveValue(/Os ônibus está lotado/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await shot("formulario");
  await page.getByRole("button", { name: "Enviar para correção" }).click();

  await page.waitForURL(/\/discursivas\/\d+$/);
  await expect(page.getByRole("heading", { name: "Nota estimada" })).toBeVisible();
  await expect(page.getByText("65 de 100")).toBeVisible();
  await expect(page.getByText("não garante resultado na prova", { exact: false })).toBeVisible();
  await expect(page.getByText("“Os ônibus está lotado”")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await shot("resultado");

  await page.getByRole("link", { name: "Voltar para Discursivas" }).click();
  await expect(page.getByText("9 de 10 correções disponíveis neste mês", { exact: false })).toBeVisible();
  await expect(page.getByLabel("Seu texto")).toHaveValue("");
  await page.getByRole("link", { name: /65\/100/ }).click();
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Excluir" }).click();
  await page.waitForURL("**/discursivas");
  await expect(page.getByText("9 de 10 correções disponíveis neste mês", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Minhas correções" })).toHaveCount(0);
  expect((await plan("padrao")).ok()).toBeTruthy();

  // A low balance is shown to the team, which can check it on demand.
  await admin.setViewportSize({ width: 390, height: 844 });
  await admin.goto("/admin");
  const balance = admin.getByRole("region", { name: "Saldo da IA" });
  await balance.getByRole("button", { name: "Verificar agora" }).click();
  await expect(balance).toContainText("Saldo baixo");
  await expect(balance).toContainText("US$ 1,50");
  expect(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  if (process.env.OUT) for (const theme of ["claro", "escuro"]) {
    await admin.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), theme === "escuro");
    await admin.waitForTimeout(250);
    await admin.screenshot({ path: `${process.env.OUT}/saldo-${theme}.png` });
  }
});
