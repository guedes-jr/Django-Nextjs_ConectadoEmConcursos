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
  await context.close();
});
