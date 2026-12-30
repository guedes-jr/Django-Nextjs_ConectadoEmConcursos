import { expect, test, type Page } from "@playwright/test";

const API = "http://127.0.0.1:8100";

async function send(page: Page, path: string, data: Record<string, unknown> = {}) {
  const csrf = (await page.context().cookies()).find((cookie) => cookie.name === "csrftoken")!.value;
  const response = await page.request.post(`${API}${path}`, { headers: { "X-CSRFToken": csrf, Origin: "http://127.0.0.1:3100" }, data });
  expect(response.ok(), `${path}: ${response.status()}`).toBeTruthy();
  return response.json();
}

test("a visitor sees what each banca asks most and goes on to practise it", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await page.goto("/login?next=/admin/concursos");
  await page.locator('input[autocomplete="email"]').first().fill("admin@example.test");
  await page.locator('input[autocomplete="current-password"]').fill("E2e-only!Password-482");
  await page.getByRole("button", { name: "Entrar", exact: true }).first().click();
  await expect(page).toHaveURL((url) => url.pathname === "/admin/concursos");
  await send(page, "/api/backoffice/content/bancas/", { name: "IBFC" });
  for (const [exam, role] of ["Enfermeiro", "Enfermeiro", "Nutricionista"].entries()) {
    const created = await send(page, "/api/backoffice/content/editorial/provas/", { title: `Prova Raio-X ${exam}`, banca: "IBFC", year: 2024 + exam, role, is_published: true });
    await Promise.all(Array.from({ length: 3 }, async (_, worker) => {
      for (let index = worker; index < 30; index += 3) {
        const question = await send(page, "/api/backoffice/content/questions/manual/", {
          statement: `Item ${index} da prova ${exam} para o levantamento da banca.`, banca: "IBFC", discipline: index < 20 ? "Saúde Raio-X" : "Ética Raio-X", year: 2024 + exam,
          options: [`Certa ${exam}-${index}`, `Outra ${exam}-${index}`], correct_answer: 0, number: index + 1, exam: created.id, explanation: "Explicação",
        });
        await send(page, `/api/backoffice/content/questions/manual/${question.id}/publish/`);
      }
    }));
  }

  const context = await browser.newContext({ baseURL: "http://127.0.0.1:3100", viewport: { width: 390, height: 844 } });
  const html = async (path: string) => (await context.request.get(path)).text();
  expect(await html("/raio-x/ibfc")).toContain("O que mais cai nas provas da banca IBFC");
  expect(await html("/raio-x/ibfc")).toContain('name="robots" content="index, follow"');
  expect(await html("/raio-x/ibfc/nutricionista")).toContain('name="robots" content="noindex, follow"');
  for (const path of ["/raio-x/nada", "/raio-x/ibfc/nada"]) expect((await context.request.get(path)).status(), path).toBe(404);
  // The site keeps its own sitemap for ten minutes, and an earlier test may have opened it.
  expect((await (await context.request.get(`${API}/api/public/sitemap/`)).json()).xray).toEqual(["ibfc", "ibfc/enfermeiro"]);
  expect((await context.request.get("/sitemap.xml")).ok()).toBeTruthy();

  const visitor = await context.newPage();
  await visitor.goto("/raio-x");
  await expect(visitor.getByRole("heading", { level: 1, name: "Raio-X das bancas" })).toBeVisible();
  // Like the sitemap, the list may be the copy kept from an earlier test.
  expect((await (await context.request.get(`${API}/api/public/xray/`)).json()).results).toMatchObject([{ slug: "ibfc", exams: 3, questions: 90 }]);
  await visitor.goto("/raio-x/ibfc");
  const top = visitor.getByRole("listitem").filter({ hasText: "Saúde Raio-X" });
  await expect(top).toContainText("66,7%");
  await expect(top).toContainText("60 questões · em 3 de 3 provas");
  await visitor.getByRole("link", { name: "Nutricionista (1)" }).click();
  await expect(visitor.getByText("não indica uma tendência", { exact: false })).toBeVisible();
  for (const path of ["/raio-x", "/raio-x/ibfc"]) {
    await visitor.goto(path);
    expect(await visitor.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path).toBeTruthy();
    if (process.env.OUT) for (const theme of ["claro", "escuro"]) {
      await visitor.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), theme === "escuro");
      await visitor.waitForTimeout(300);
      await visitor.screenshot({ path: `${process.env.OUT}/${path.replace(/\W+/g, "_")}-${theme}.png` });
    }
  }

  // The practice link keeps the banca and the discipline once signed in.
  await page.goto("/raio-x/ibfc");
  await page.getByRole("link", { name: "Já tenho conta" }).click();
  await page.waitForURL(/\/questions\?.*banca=IBFC/);
  await expect(page.locator("label").filter({ hasText: /^Banca/ }).locator("select")).toHaveValue("IBFC");
  await expect(page.getByText("60 questões encontradas")).toBeVisible();

  // An exam counted by discipline feeds the page without any question being copied.
  await send(page, "/api/backoffice/content/bancas/", { name: "Banca Contada" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/raio-x");
  await page.getByLabel("Banca", { exact: true }).selectOption({ label: "Banca Contada" });
  await page.getByLabel("Prova", { exact: true }).fill("Prefeitura E2E — Agente — 2025");
  await page.getByLabel("Cargo").fill("Agente");
  await page.getByLabel("Ano").fill("2025");
  await page.getByLabel("Link da prova no site oficial").fill("https://example.test/prova.pdf");
  await page.getByLabel("Questões por disciplina").fill("LÍNGUA PORTUGUESA: 20\nInformática");
  await page.getByRole("button", { name: "Salvar rascunho" }).click();
  await expect(page.getByText("Não entendi a linha “Informática”", { exact: false })).toBeVisible();
  await page.getByLabel("Questões por disciplina").fill("LÍNGUA PORTUGUESA: 20\nInformática: 15");
  await page.getByRole("button", { name: "Salvar rascunho" }).click();
  const card = page.getByRole("group", { name: "Prefeitura E2E — Agente — 2025" });
  await expect(card).toContainText("35 questões");
  expect((await page.request.get(`${API}/api/public/xray/banca-contada/`)).status()).toBe(404);
  await card.getByRole("button", { name: "Publicar", exact: true }).click();
  await expect(card.getByRole("button", { name: "Despublicar" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await visitor.goto("/raio-x/banca-contada");
  await expect(visitor.getByRole("listitem").filter({ hasText: "Português" }).first()).toContainText("57,1%");
  await expect(visitor.getByRole("link", { name: "Ver no site oficial" })).toHaveAttribute("href", "https://example.test/prova.pdf");
  await expect(visitor.getByText("questões de outras bancas", { exact: false })).toBeVisible();
  if (process.env.OUT) for (const [target, name] of [[page, "admin"], [visitor, "contada"]] as const) for (const theme of ["claro", "escuro"]) {
    await target.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), theme === "escuro");
    await target.waitForTimeout(300);
    await target.screenshot({ path: `${process.env.OUT}/${name}-${theme}.png`, fullPage: true });
  }
  await context.close();
});
