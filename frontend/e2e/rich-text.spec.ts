import { test, expect, Locator, Page } from "@playwright/test";

async function login(page: Page, user: string, path: string) {
  await page.goto(`/login?next=${encodeURIComponent(path)}`);
  await page.locator('input[autocomplete="email"]').first().fill(`${user}@example.test`);
  await page.locator('input[autocomplete="current-password"]').fill("E2e-only!Password-482");
  await page.getByRole("button", { name: "Entrar", exact: true }).first().click();
  await expect(page).toHaveURL(url => url.pathname === path);
}
const field = (scope: Page | Locator, name: string) => scope.getByRole("textbox", { name, exact: true });
const tool = (scope: Page | Locator, name: string, action: string) => scope.getByRole("toolbar", { name: `Formatação: ${name}`, exact: true }).getByRole("button", { name: action, exact: true });
async function selectWord(editor: Locator, word: string) {
  await editor.evaluate((root, text) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const start = walker.currentNode.textContent!.indexOf(text);
      if (start < 0) continue;
      (root as HTMLElement).focus();
      getSelection()!.setBaseAndExtent(walker.currentNode, start, walker.currentNode, start + text.length);
      return;
    }
    throw new Error(`"${text}" not found`);
  }, word);
}

test("formatting of alternatives and explanation reaches the student, who formats a comment too", async ({ page, browser }, info) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await login(page, "admin", "/admin/questoes");
  await page.getByRole("button", { name: "Nova questão", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Conteúdo do editor", { exact: true }).fill("Formatação E2E: qual termo está destacado?");
  await dialog.getByPlaceholder("Pesquisar banca").fill("FGV");
  await dialog.getByRole("button", { name: "FGV", exact: true }).click();
  await dialog.getByPlaceholder("Pesquisar disciplina").fill("Português");
  await dialog.getByRole("button", { name: "Português", exact: true }).click();

  // Pasting a list still fills one alternative per line; "<" is plain text.
  await field(dialog, "Alternativa A").evaluate(editor => {
    const data = new DataTransfer();
    data.setData("text/plain", "O termo casa\nx < 5 & y\nTerceira");
    editor.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(field(dialog, "Alternativa B")).toHaveText("x < 5 & y");
  await selectWord(field(dialog, "Alternativa A"), "casa");
  await tool(dialog, "Alternativa A", "Sublinhado").click();
  await tool(dialog, "Alternativa A", "Negrito").click();
  await tool(dialog, "Alternativa A", "Cor: Vermelho").click();
  await field(dialog, "Comentário do gabarito").fill("Observe a palavra importante. " + "O gabarito segue a regra apresentada. ".repeat(4));
  await selectWord(field(dialog, "Comentário do gabarito"), "importante");
  await tool(dialog, "Comentário do gabarito", "Cor: Azul").click();
  await page.screenshot({ path: info.outputPath("cadastro.png") });
  await dialog.getByRole("button", { name: "Salvar e revisar publicação", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();

  const { results } = await (await page.request.get("http://127.0.0.1:8100/api/backoffice/content/questions/manual/?search=Formata%C3%A7%C3%A3o%20E2E")).json();
  expect(results[0].options).toHaveLength(3);
  expect(results[0].options.slice(1)).toEqual(["x < 5 & y", "Terceira"]);

  const context = await browser.newContext({ baseURL: "http://127.0.0.1:3100" });
  const student = await context.newPage();
  student.on("pageerror", error => errors.push(error.message));
  await login(student, "subscriber", "/questions");
  await student.getByPlaceholder("Digite uma palavra ou expressão").fill("Formatação E2E");
  const card = student.getByRole("article").filter({ hasText: "Formatação E2E: qual termo" });
  const word = card.getByRole("radiogroup").getByText("casa", { exact: true });
  await expect(card.getByRole("radiogroup").locator("u")).toHaveText("casa");
  await expect(word).toHaveCSS("font-weight", "700");
  await expect(word).toHaveCSS("color", "rgb(220, 38, 38)");
  await expect(card.getByText("x < 5 & y", { exact: true })).toBeVisible();

  await word.click();
  const answer = card.getByRole("button", { name: /^(Responder|Conferir|Confirmar)/ });
  if (await answer.count()) await answer.first().click();
  await card.getByRole("button", { name: "Gabarito comentado" }).click();
  await expect(card.getByText("importante", { exact: true })).toHaveCSS("color", "rgb(37, 99, 235)");

  await card.getByRole("button", { name: /^Comentários/ }).click();
  const comment = field(card, "Adicionar comentário");
  await comment.fill("Cuidado com a crase");
  await selectWord(comment, "crase");
  await tool(card, "Adicionar comentário", "Negrito").click();
  await tool(card, "Adicionar comentário", "Cor: Verde").click();
  await expect(card.getByText("19/2000", { exact: true })).toBeVisible();
  await student.screenshot({ path: info.outputPath("aluno.png"), fullPage: true });
  await card.getByRole("button", { name: "Enviar", exact: true }).click();
  await expect(comment).toHaveText("");
  const sent = card.getByText("crase", { exact: true });
  await expect(sent).toHaveCSS("font-weight", "700");
  await expect(sent).toHaveCSS("color", "rgb(21, 128, 61)");
  await comment.fill("a".repeat(2001));
  await expect(card.getByRole("button", { name: "Enviar", exact: true })).toBeDisabled();

  await student.setViewportSize({ width: 390, height: 844 });
  expect(await student.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  await context.close();

  // Reopening keeps the formatting and the answer.
  await page.reload();
  await page.getByRole("row").filter({ hasText: "Formatação E2E" }).getByRole("button", { name: "Editar", exact: true }).click();
  await expect(field(dialog, "Alternativa A").locator("u")).toHaveText("casa");
  await expect(dialog.getByRole("radio", { name: "Alternativa A correta" })).toBeChecked();
  await selectWord(field(dialog, "Alternativa A"), "casa");
  await tool(dialog, "Alternativa A", "Limpar formatação").click();
  await expect(field(dialog, "Alternativa A").locator("u, b, font")).toHaveCount(0);
  expect(errors).toEqual([]);
});
