import { expect, test, type Page } from "@playwright/test";

const API = "http://127.0.0.1:8100";

async function login(page: Page, who: string, next: string) {
  await page.goto(`/login?next=${next}`);
  await page.locator('input[autocomplete="email"]').first().fill(`${who}@example.test`);
  await page.locator('input[autocomplete="current-password"]').fill("E2e-only!Password-482");
  await page.getByRole("button", { name: "Entrar", exact: true }).first().click();
  await expect(page).toHaveURL((url) => url.pathname === next);
}

async function send(page: Page, path: string, data: Record<string, unknown> = {}) {
  const csrf = (await page.context().cookies()).find((cookie) => cookie.name === "csrftoken")!.value;
  const response = await page.request.post(`${API}${path}`, { headers: { "X-CSRFToken": csrf, Origin: "http://127.0.0.1:3100" }, data });
  expect(response.ok(), `${path}: ${response.status()}`).toBeTruthy();
  return response.json();
}

test("true-or-false simulation where each mistake cancels a right answer", async ({ page, browser }) => {
  await login(page, "admin", "/admin/questoes");
  await page.getByRole("button", { name: /Nova questão/ }).first().click();
  await page.getByRole("button", { name: "Usar Certo ou Errado" }).click();
  await expect(page.getByRole("radio", { name: /Alternativa [A-E] correta/ })).toHaveCount(2);
  for (const topic of ["posse", "nomeação", "exoneração"]) {
    const question = await send(page, "/api/backoffice/content/questions/manual/", {
      statement: `Julgue o item seguinte a respeito de ${topic}, conforme a lei.`, banca: "CEBRASPE", discipline: "Direito E2E", year: 2026,
      options: ["Certo", "Errado"], correct_answer: 0, explanation: `Comentário de ${topic}`,
    });
    await send(page, `/api/backoffice/content/questions/manual/${question.id}/publish/`);
  }

  const student = await (await browser.newContext({ baseURL: "http://127.0.0.1:3100", viewport: { width: 390, height: 844 } })).newPage();
  const shot = async (name: string) => {
    if (!process.env.OUT) return;
    for (const theme of ["claro", "escuro"]) {
      await student.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), theme === "escuro");
      await student.waitForTimeout(250);
      await student.screenshot({ path: `${process.env.OUT}/${name}-${theme}.png` });
    }
  };
  await login(student, "subscriber", "/simulations");
  await student.getByRole("switch", { name: "Modo Cebraspe" }).click();
  await student.getByRole("switch", { name: "Só itens de certo ou errado" }).click();
  await student.getByRole("spinbutton").fill("3");
  await student.getByRole("switch", { name: "Modo Cebraspe" }).scrollIntoViewIfNeeded();
  await shot("config");
  await student.getByRole("button", { name: "Iniciar simulado", exact: true }).click();

  const choose = (name: string) => student.getByRole("radiogroup").getByText(name, { exact: true }).click();
  await expect(student.getByRole("radiogroup").getByText("C", { exact: true })).toBeVisible();
  await expect(student.getByText("Marcada", { exact: true })).toHaveCount(0);
  await choose("Certo");
  await student.getByRole("button", { name: "Próxima" }).click();
  await choose("Errado");
  await student.getByRole("button", { name: "Próxima" }).click();
  await choose("Errado");
  await shot("prova");
  await student.getByRole("button", { name: "Deixar em branco" }).click();
  await expect(student.getByText("Marcada", { exact: true })).toHaveCount(0);
  await student.getByRole("button", { name: "Concluir simulado" }).click();
  await expect(student.getByRole("dialog")).toContainText("não somam nem descontam pontos");
  await student.getByRole("button", { name: "Enviar respostas" }).click();

  const net = student.getByRole("region", { name: "Nota no modo Cebraspe" });
  await expect(net).toContainText("0 de 3");
  await expect(net).toContainText("1 acerto − 1 erro");
  await expect(net).toContainText("a nota seria 1");
  await shot("resultado");
  await student.getByRole("link", { name: "Ver histórico" }).click();
  await expect(student.getByText("Cebraspe: nota 0")).toBeVisible();
  await student.getByRole("link", { name: "Revisar questões" }).first().click();
  await expect(student.getByRole("region", { name: "Nota no modo Cebraspe" })).toContainText("0 de 3");
  await expect(student.getByText("Resposta correta:").first().locator("..")).toContainText("C");
  expect(await student.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});
