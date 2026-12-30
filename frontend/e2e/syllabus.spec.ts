import { expect, test, type Page } from "@playwright/test";

async function login(page: Page, user: string, path: string) {
  await page.goto(`/login?next=${encodeURIComponent(path)}`);
  await page.locator('input[autocomplete="email"]').first().fill(`${user}@example.test`);
  await page.locator('input[type="password"]').first().fill("E2e-only!Password-482");
  await page.keyboard.press("Enter");
  await page.waitForURL((url) => url.pathname === path);
}

test("the team classifies questions, publishes a syllabus and students follow it", async ({ browser }) => {
  test.setTimeout(120_000);
  const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`), fullPage: true });
  const admin = await (await browser.newContext()).newPage();
  await login(admin, "admin", "/admin/assuntos");
  await admin.getByLabel("Disciplina", { exact: true }).selectOption("Português");
  await admin.getByLabel("Incluir assuntos (um por linha)").fill("Crase\nPontuação");
  await admin.getByRole("button", { name: "Incluir assuntos" }).click();
  await expect(admin.getByText("2 assuntos incluídos.")).toBeVisible();
  await admin.getByRole("button", { name: "Calcular estimativa" }).click();
  await expect(admin.getByText("O OpenRouter não está configurado neste ambiente.")).toBeVisible();
  await expect(admin.getByRole("button", { name: "Enviar e receber sugestões" })).toBeDisabled();
  await shot(admin, "assuntos");
  await admin.getByRole("button", { name: "Aprovar a sugestão exibida" }).click();
  await expect(admin.getByText("1 questão classificada.")).toBeVisible();

  await admin.goto("/admin/editais");
  await admin.getByLabel("Concurso", { exact: true }).selectOption({ label: "Tribunal do Edital E2E" });
  await admin.getByLabel("Cargo", { exact: true }).fill("Técnico Judiciário");
  await admin.getByRole("button", { name: "Novo edital" }).click();
  await admin.getByLabel("Colar o conteúdo programático").fill("LÍNGUA PORTUGUESA: 1 Concordância verbal. 2 Crase.\nDIREITO ADMINISTRATIVO: 1 Lei nº 8.112/1990. 2 Atos administrativos.");
  await admin.getByRole("button", { name: "Separar em assuntos" }).click();
  await expect(admin.getByText("4 assuntos · 2 ligados ao banco de questões")).toBeVisible();
  await shot(admin, "edital-admin");
  await admin.getByRole("button", { name: "Salvar e publicar" }).click();
  await expect(admin.getByText("Edital publicado para os alunos.")).toBeVisible();

  const page = await (await browser.newContext()).newPage();
  await login(page, "subscriber", "/dashboard");
  const today = page.getByRole("region", { name: "O que estudar hoje" });
  await expect(today.getByRole("link", { name: "Escolha seu concurso" })).toBeVisible();
  await today.getByRole("link", { name: "Escolha seu concurso" }).click();
  await page.waitForURL("**/concursos");
  await page.goto(await admin.evaluate(async () => {
    const response = await fetch("http://127.0.0.1:8100/api/backoffice/content/syllabi/", { credentials: "include" });
    return `/concursos/${(await response.json()).results[0].concurso}`;
  }));
  await page.getByRole("link", { name: /Técnico Judiciário/ }).click();
  await expect(page.getByRole("heading", { name: "Língua Portuguesa" })).toBeVisible();
  await page.getByRole("button", { name: "Estudar por este edital" }).click();
  await expect(page.getByText("Pronto! As tarefas do Painel agora seguem este edital.")).toBeVisible();
  await page.getByLabel("Teoria estudada: Crase").check();
  await expect(page.getByRole("listitem").filter({ hasText: "Crase" }).getByText("Em andamento")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Teoria estudada: Crase")).toBeChecked();
  await shot(page, "edital");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(page, "edital-celular");
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.goto("/dashboard");
  await expect(today.getByText("Técnico Judiciário")).toBeVisible();
  await expect(today.getByRole("heading", { name: "Começar Concordância verbal" })).toBeVisible();
  await shot(page, "painel");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "painel-celular");
  await page.setViewportSize({ width: 1280, height: 800 });
  await today.getByRole("link", { name: "Começar: Começar Concordância verbal" }).click();
  await page.waitForURL(/topic=/);
  await expect(page.getByText("1 questão encontrada", { exact: true })).toBeVisible();

  const free = await (await browser.newContext({ colorScheme: "dark" })).newPage();
  await login(free, "student", "/dashboard");
  const path = new URL(await admin.evaluate(async () => {
    const response = await fetch("http://127.0.0.1:8100/api/backoffice/content/syllabi/", { credentials: "include" });
    const row = (await response.json()).results[0];
    return `http://x/concursos/${row.concurso}/edital/${row.id}`;
  })).pathname;
  await free.goto(path);
  await expect(free.getByText("Acompanhe teoria, questões e acertos em cada assunto com um plano pago.")).toBeVisible();
  await expect(free.getByText("Atos administrativos")).toBeVisible();
  await expect(free.getByRole("checkbox")).toHaveCount(0);
  await free.evaluate(() => document.documentElement.classList.add("dark"));
  await shot(free, "edital-gratis-escuro");
  await free.goto("/dashboard");
  await expect(free.getByRole("region", { name: "O que estudar hoje" }).getByRole("listitem").first()).toBeVisible();
  await free.evaluate(() => document.documentElement.classList.add("dark"));
  await shot(free, "painel-escuro");
});
