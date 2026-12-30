import { expect, test, type Page } from "@playwright/test";

async function login(page: Page) {
  await page.goto("/login?next=/admin/bancas");
  await page.locator('input[autocomplete="email"]').first().fill("admin@example.test");
  await page.locator('input[autocomplete="current-password"]').fill("E2e-only!Password-482");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Bancas", exact: true })).toBeVisible();
}

/** Logo sintético, desenhado no navegador: nenhuma marca real entra no repositório. */
async function drawLogo(page: Page) {
  const data = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 300; canvas.height = 200;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "white"; context.fillRect(0, 0, 300, 200);
    context.fillStyle = "navy"; context.fillRect(180, 20, 100, 60);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  return { name: "logo.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") };
}

test("logo da banca substitui o ícone nas provas e volta ao padrão quando removido", async ({ page }) => {
  await login(page);
  const csrf = (await page.context().cookies()).find((cookie) => cookie.name === "csrftoken")!.value;
  const headers = { "X-CSRFToken": csrf, Origin: "http://127.0.0.1:3100" };
  const content = "http://127.0.0.1:8100/api/backoffice/content";
  const created = async (path: string, data: object) => {
    const response = await page.request.post(`${content}${path}`, { headers, data });
    expect(response.status(), await response.text()).toBe(201);
    return response.json();
  };
  const banca = await created("/bancas/", { name: "Banca Logo E2E" });
  const exam = await created("/editorial/provas/", { title: "Prova com logo E2E", banca_catalog: banca.id, year: 2025, is_published: true });

  const edit = async () => {
    await page.goto(`/admin/bancas?search=${encodeURIComponent(banca.name)}`);
    await page.getByRole("table").getByRole("button", { name: banca.name, exact: true }).click();
    return page.getByRole("dialog");
  };
  let dialog = await edit();
  await dialog.getByLabel("Logo", { exact: true }).setInputFiles({ name: "x.png", mimeType: "image/png", buffer: Buffer.from("nao e imagem") });
  await dialog.getByRole("button", { name: "Salvar banca" }).click();
  await expect(dialog.getByText(/PNG, JPG ou WebP válida/)).toBeVisible();
  await dialog.getByLabel("Logo", { exact: true }).setInputFiles(await drawLogo(page));
  await dialog.getByRole("button", { name: "Salvar banca" }).click();
  await expect(page.getByText("Banca atualizada.")).toBeVisible();
  await expect(page.getByRole("table").locator('img[src*="/media/bancas/"]')).toBeVisible();

  const card = page.locator(`a[href="/exams/${exam.id}"]`);
  for (const path of ["/exams", `/exams/${exam.id}`]) {
    await page.goto(path);
    const logo = (path === "/exams" ? card : page.locator("main")).locator('img[src*="/media/bancas/"]').first();
    await expect(logo).toBeVisible();
    await expect.poll(() => logo.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
    expect(await logo.evaluate((node) => getComputedStyle(node.parentElement!).backgroundColor)).toBe("rgb(255, 255, 255)");
  }

  // No tema escuro, o título da prova precisa continuar legível ao lado do logo.
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  const title = page.getByRole("heading", { level: 1 });
  await expect.poll(() => title.evaluate((node) => {
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    canvas.fillStyle = getComputedStyle(node).color; canvas.fillRect(0, 0, 1, 1);
    return canvas.getImageData(0, 0, 1, 1).data[0];
  })).toBeGreaterThan(200);

  dialog = await edit();
  await dialog.getByLabel("Remover o logo atual").check();
  await dialog.getByRole("button", { name: "Salvar banca" }).click();
  await expect(page.getByText("Banca atualizada.")).toBeVisible();
  await page.goto("/exams");
  await expect(card.locator("svg").first()).toBeVisible();
  await expect(card.locator("img")).toHaveCount(0);
});
