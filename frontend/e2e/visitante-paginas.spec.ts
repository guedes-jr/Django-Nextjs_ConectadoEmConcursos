import { expect, test, type Page } from "@playwright/test";

const API = "http://127.0.0.1:8100";

async function send(page: Page, path: string, data: Record<string, unknown> = {}) {
  const csrf = (await page.context().cookies()).find((cookie) => cookie.name === "csrftoken")!.value;
  const response = await page.request.post(`${API}${path}`, { headers: { "X-CSRFToken": csrf, Origin: "http://127.0.0.1:3100" }, data });
  expect(response.ok(), `${path}: ${response.status()}`).toBeTruthy();
  return response.json();
}

test("a visitor reads an open question, signs up and returns to answer it", async ({ page, browser }, info) => {
  await page.goto("/login?next=/admin/concursos");
  await page.locator('input[autocomplete="email"]').first().fill("admin@example.test");
  await page.locator('input[autocomplete="current-password"]').fill("E2e-only!Password-482");
  await page.getByRole("button", { name: "Entrar", exact: true }).first().click();
  await expect(page).toHaveURL((url) => url.pathname === "/admin/concursos");
  const contest = await send(page, "/api/backoffice/content/editorial/concursos/", { title: "Concurso público aberto E2E", organization: "Arquivo Municipal", official_url: "https://example.test/c", description: "Seleção para o arquivo." });
  const exam = await send(page, "/api/backoffice/content/editorial/provas/", { title: "Prova aberta E2E", banca: "FCC", year: 2026, role: "Arquivista", concurso: contest.id, is_published: true });
  const topics = ["temporalidade", "protocolo", "arranjo", "descrição", "preservação", "microfilmagem", "classificação", "acesso"];
  const ids: number[] = [];
  for (const [index, topic] of topics.entries()) {
    const question = await send(page, "/api/backoffice/content/questions/manual/", {
      statement: `Em relação ao tema ${topic}, assinale a opção correta conforme a teoria arquivística.`, banca: "FCC", discipline: "Arquivologia E2E", year: 2026,
      options: [`Definição certa de ${topic}`, `Definição errada de ${topic}`], correct_answer: 0, number: index + 1, exam: exam.id, explanation: `Segredo sobre ${topic}`,
    });
    await send(page, `/api/backoffice/content/questions/manual/${question.id}/publish/`);
    ids.push(question.id);
  }

  const context = await browser.newContext({ baseURL: "http://127.0.0.1:3100" });
  const visitor = await context.newPage();
  const errors: string[] = [];
  visitor.on("pageerror", (error) => errors.push(error.message));

  // What Google receives: content in the HTML itself, without the answer.
  const short = await context.request.get(`/questoes/${ids[0]}`, { maxRedirects: 0 });
  expect(short.status()).toBe(308);
  const html = await (await context.request.get(`/questoes/${ids[0]}`)).text();
  expect(html).toContain("Em relação ao tema temporalidade");
  expect(html).toContain('rel="canonical"');
  expect(html).not.toContain("Segredo sobre");
  expect(html).not.toContain("correct_answer");
  for (const path of ["/questoes/999999", "/questoes/abc", "/questoes/disciplina/nada", "/concursos-abertos/999999", "/concursos-abertos?pagina=x"]) {
    expect((await context.request.get(path)).status(), path).toBe(404);
  }
  expect(await (await context.request.get("/robots.txt")).text()).toContain("/sitemap.xml");
  const sitemap = await (await context.request.get("/sitemap.xml")).text();
  expect(sitemap).toContain(`/questoes/${ids[7]}-`);
  expect(sitemap).toContain(`/concursos-abertos/${contest.id}-`);

  await visitor.goto("/questoes");
  await visitor.getByRole("link", { name: /Arquivologia E2E/ }).click();
  await expect(visitor.getByRole("heading", { level: 1, name: "Questões de Arquivologia E2E" })).toBeVisible();
  await visitor.getByRole("link", { name: /tema temporalidade/ }).click();
  await expect(visitor.getByText("Definição certa de temporalidade")).toBeVisible();
  await visitor.screenshot({ path: info.outputPath("questao.png"), fullPage: true });

  await visitor.getByRole("link", { name: "Responder grátis" }).click();
  const form = visitor.locator('[aria-hidden="false"]').filter({ has: visitor.getByPlaceholder("seu_usuario") }).first();
  await expect(form).toBeVisible();
  await form.locator('input[type="email"]').fill("visitante@example.test");
  await form.getByPlaceholder("seu_usuario").fill("visitante_e2e");
  for (const field of await form.locator('input[type="password"]').all()) await field.fill("E2e-only!Password-482");
  await form.getByRole("checkbox").first().check();
  await form.getByRole("button", { name: /Criar conta/ }).click();
  await expect(visitor).toHaveURL((url) => url.pathname === "/questions" && url.searchParams.get("question") === String(ids[0]));
  await expect(visitor.getByText("Em relação ao tema temporalidade", { exact: false })).toBeVisible();
  await expect(visitor.getByText("Em relação ao tema protocolo", { exact: false })).toHaveCount(0);

  await visitor.goto(`/concursos-abertos/${contest.id}`);
  await expect(visitor.getByRole("heading", { level: 1, name: "Concurso público aberto E2E" })).toBeVisible();
  await visitor.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/questoes", "/questoes/disciplina/arquivologia-e2e", `/questoes/${ids[0]}`, "/concursos-abertos", `/concursos-abertos/${contest.id}`]) {
    await visitor.goto(path);
    expect(await visitor.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path).toBeTruthy();
    if (process.env.OUT) for (const theme of ["claro", "escuro"]) {
      await visitor.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), theme === "escuro");
      await visitor.waitForTimeout(300);
      await visitor.screenshot({ path: `${process.env.OUT}/${path.replace(/\W+/g, "_")}-${theme}.png` });
    }
  }
  expect(errors).toEqual([]);
  await context.close();
});
