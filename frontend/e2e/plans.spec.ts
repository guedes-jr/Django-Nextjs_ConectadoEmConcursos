import { test, expect, Page } from "@playwright/test";

async function login(page: Page, user: string) {
  await page.goto("/login?next=%2Fadmin%2Fplanos");
  await page.locator('input[autocomplete="email"]').first().fill(`${user}@example.test`);
  await page.locator('input[autocomplete="current-password"]').fill("E2e-only!Password-482");
  await page.getByRole("button", {name: "Entrar", exact: true}).first().click();
  await expect(page).toHaveURL(/\/admin\/planos$/);
}

test("plans standard preserves benefit filters and distinguishes empty results", async ({page}) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await login(page, "admin");
  await expect(page.getByRole("region", {name: "Resumo geral dos planos"})).toBeVisible();
  await page.getByRole("button", {name: "Novo plano", exact: true}).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nome comercial").fill("Plano de revisão E2E");
  await dialog.getByLabel("Slug", {exact: true}).fill("revisao-e2e");
  await dialog.getByLabel("Benefícios").fill("Mentoria exclusiva E2E");
  await dialog.getByRole("button", {name: "Salvar plano"}).click();
  await expect(dialog).toBeHidden();
  await page.getByLabel("Buscar planos", {exact: true}).fill("Mentoria exclusiva E2E");
  await expect(page.getByRole("status").filter({hasText: "1 registro encontrado"})).toBeVisible();
  await expect(page.getByRole("heading", {name: "Plano de revisão E2E", exact: true})).toBeVisible();
  await expect(page).toHaveURL(/q=Mentoria/);
  await page.reload();
  await expect(page.getByLabel("Buscar planos", {exact: true})).toHaveValue("Mentoria exclusiva E2E");
  await expect(page.getByRole("heading", {name: "Plano de revisão E2E", exact: true})).toBeVisible();
  await page.getByLabel("Buscar planos", {exact: true}).fill("inexistente-e2e");
  await expect(page.getByText("Nenhum plano corresponde aos filtros")).toBeVisible();
  await page.getByRole("button", {name: "Limpar filtros", exact: true}).first().click();
  await expect(page.getByRole("heading", {name: "Plano de revisão E2E", exact: true})).toBeVisible();
  await page.screenshot({path: "/tmp/admin-planos-desktop.png", fullPage: true});
  expect(errors).toEqual([]);
});

test("plans standard hides restricted metrics and fits mobile", async ({page}) => {
  await login(page, "limited");
  await expect(page.getByText("Assinaturas vigentes", {exact: true})).toBeVisible();
  await expect(page.getByText("MRR estimado", {exact: true})).toHaveCount(0);
  await page.setViewportSize({width: 390, height: 844});
  await expect(page.getByRole("button", {name: "Novo plano", exact: true})).toBeVisible();
  await expect(page.getByRole("button", {name: /^Visualizar /}).first()).toBeVisible();
  await page.screenshot({path: "/tmp/admin-planos-mobile.png", fullPage: true});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
});

test("a plan created in the admin applies its limits and its free trial", async ({browser}) => {
  const adminContext = await browser.newContext(), studentContext = await browser.newContext();
  const admin = await adminContext.newPage(), student = await studentContext.newPage();
  await login(admin, "admin");
  await admin.getByRole("button", {name: "Novo plano", exact: true}).click();
  const dialog = admin.getByRole("dialog");
  await dialog.getByLabel("Nome comercial").fill("Intensivo E2E");
  await dialog.getByLabel("Slug", {exact: true}).fill("intensivo-e2e");
  await dialog.getByLabel("Mensal (R$)").fill("49.90");
  await dialog.getByLabel("Questões novas por dia").fill("30");
  await dialog.getByLabel("Mensagens no chat por dia").fill("12");
  await dialog.getByLabel("Teste grátis (dias)").fill("7");
  await dialog.getByRole("group", {name: "Limites aplicados"}).scrollIntoViewIfNeeded();
  await admin.screenshot({path: test.info().outputPath("admin.png")});
  await dialog.getByRole("button", {name: "Salvar plano"}).click();
  await expect(dialog).toBeHidden();
  await expect(admin.getByText("Limites: 30 questões/dia · 12 mensagens/dia")).toBeVisible();
  await admin.getByRole("combobox", {name: "Status de Intensivo E2E"}).click();
  await admin.getByRole("option", {name: "Publicar"}).click();
  await admin.getByRole("switch", {name: "Alternar venda do plano Intensivo E2E"}).click();
  await expect(admin.getByText("Plano disponível para venda.")).toBeVisible();

  await student.goto("/login?next=%2Fplans");
  await student.locator('input[autocomplete="email"]').first().fill("student@example.test");
  await student.locator('input[autocomplete="current-password"]').fill("E2e-only!Password-482");
  await student.getByRole("button", {name: "Entrar", exact: true}).first().click();
  await expect(student).toHaveURL(/\/plans$/);
  await student.getByRole("button", {name: /^Anual/}).click();
  await expect(student.getByRole("button", {name: "Indisponível neste ciclo"})).toBeDisabled();
  await student.getByRole("button", {name: /^Mensal/}).click();
  const trial = student.getByRole("button", {name: "Testar grátis por 7 dias"});
  await expect(trial).toHaveCount(1);
  await trial.click();
  await expect(student.getByText(/Teste do plano Intensivo E2E ativado até/)).toBeVisible();
  await expect(student.getByText("Em teste grátis", {exact: true})).toBeVisible();
  await expect(trial).toHaveCount(0);
  await student.screenshot({path: test.info().outputPath("aluno.png"), fullPage: true});
  await student.reload();
  await expect(student.getByText("Em teste grátis", {exact: true})).toBeVisible();
  await expect(trial).toHaveCount(0);

  // Leave the shared fixtures as they were for the other specs.
  await student.getByRole("button", {name: "Selecionar", exact: true}).click();
  await expect(student.getByText("Plano gratuito ativado.")).toBeVisible();
  await admin.getByRole("switch", {name: "Alternar venda do plano Intensivo E2E"}).click();
  await expect(admin.getByText("Venda pausada.")).toBeVisible();
  await Promise.all([adminContext.close(), studentContext.close()]);
});
