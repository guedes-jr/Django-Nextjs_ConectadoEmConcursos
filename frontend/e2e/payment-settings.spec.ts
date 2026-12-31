import { test, expect, Page } from "@playwright/test";

async function login(page: Page, user: string) {
  await page.goto("/login?next=%2Fadmin%2Fconfiguracoes%2Fpagamentos");
  await page.locator('input[autocomplete="email"]').first().fill(`${user}@example.test`);
  await page.locator('input[autocomplete="current-password"]').fill("E2e-only!Password-482");
  await page.getByRole("button", { name: "Entrar", exact: true }).first().click();
  await expect(page).toHaveURL(url => url.pathname === "/admin/configuracoes/pagamentos");
}

test("superadmin saves Efí credentials without exposing them on reload", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await login(page, "admin");
  await page.getByRole("tab", { name: "Efí" }).click();
  await page.getByLabel("Ambiente", { exact: true }).selectOption("sandbox");
  await page.getByLabel("Client ID", { exact: true }).fill("synthetic-client");
  await page.getByLabel("Client Secret", { exact: true }).fill("synthetic-secret");
  await page.getByLabel("URL pública de notificação").fill("https://example.test/api/billing/efi/notifications/");
  await page.getByRole("button", { name: "Salvar configuração", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Configuração salva" })).toBeVisible();
  await expect(page.getByLabel("Client Secret", { exact: true })).toHaveValue("");
  await page.getByLabel("Provedor para novas compras").selectOption("efi");
  await page.getByRole("button", { name: "Salvar venda dos planos" }).click();
  await expect(page.getByRole("status").filter({ hasText: "pela Efí" })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Provedor para novas compras")).toHaveValue("efi");
  await expect(page.getByLabel("Client ID", { exact: true })).toHaveAttribute("placeholder", /Salvo/);
  await expect(page.getByLabel("Client Secret", { exact: true })).toHaveValue("");
  await expect(page.getByRole("button", { name: "Testar conexão Efí salva" })).toBeEnabled();
  await page.goto("/platafom/pagamentos");
  await expect(page).toHaveURL(url => url.pathname === "/admin/configuracoes/pagamentos");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => (await page.locator("aside").boundingBox())?.x).toBeLessThanOrEqual(-255);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  for (const control of await page.locator("form input, form select, form fieldset").all()) {
    const box = await control.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 390).toBeTruthy();
  }
  await page.screenshot({ path: "/tmp/payment-settings-mobile.png", fullPage: true });
  expect(errors).toEqual([]);
});

test("ordinary staff cannot view or change payment credentials", async ({ page }) => {
  await login(page, "limited");
  await expect(page.getByRole("alert").filter({ hasText: /permissão/ })).toBeVisible();
  await expect(page.getByLabel("Client Secret", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Salvar configuração", exact: true })).toHaveCount(0);
});

test("each provider has its own tab and generates a standalone Pix", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await login(page, "admin");
  await page.setViewportSize({ width: 390, height: 844 });
  const shot = async (name: string) => {
    if (process.env.OUT) for (const theme of ["claro", "escuro"]) {
      await page.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), theme === "escuro");
      await page.waitForTimeout(250);
      await page.screenshot({ path: `${process.env.OUT}/${name}-${theme}.png`, fullPage: true });
    }
  };
  await page.getByRole("tab", { name: "Efí" }).click();
  await expect(page.getByRole("region", { name: "Pix avulso Efí" })).toContainText("certificado da API Pix");
  await shot("efi");

  await page.getByRole("tab", { name: "Stripe" }).click();
  await page.getByLabel("Chave secreta").fill("sk_test_synthetic123456");
  await page.getByRole("button", { name: "Salvar Stripe" }).click();
  await expect(page.getByRole("region", { name: "Pix avulso Stripe" }).getByLabel("CPF ou CNPJ")).toBeVisible();

  await page.getByRole("tab", { name: "Asaas" }).click();
  await page.getByLabel("Ambiente", { exact: true }).selectOption("sandbox");
  await page.getByLabel("Chave da API").fill("synthetic-asaas-key-0001");
  await page.getByLabel("Chave Pix da conta Asaas").fill("synthetic-pix-key");
  await page.getByRole("button", { name: "Salvar Asaas" }).click();
  const panel = page.getByRole("region", { name: "Pix avulso Asaas" });
  await expect(panel).toContainText("este Pix é de teste");
  await panel.getByLabel("Valor (R$)").fill("1.249,90");
  await panel.getByLabel("Descrição").fill("Aula particular");
  await panel.getByRole("button", { name: "Gerar Pix" }).click();
  const pix = panel.getByRole("group", { name: "Pix selecionado" });
  await expect(pix).toContainText(/R\$\s1\.249,90/);
  await expect(pix).toContainText("Aguardando pagamento");
  const qr = pix.getByRole("img", { name: "QR Code do Pix" });
  expect(await qr.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await pix.getByRole("button", { name: "Copiar código" }).click();
  await expect(panel).toContainText("Código copiado.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^000201/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await shot("asaas");
  // The synthetic provider confirms on the second check.
  await pix.getByRole("button", { name: "Verificar pagamento" }).click();
  await expect(pix).toContainText("Pago");
  await expect(qr).toHaveCount(0);
  await page.reload();
  await page.getByRole("tab", { name: "Asaas" }).click();
  await expect(page.getByLabel("Chave da API")).toHaveValue("");
  await expect(panel.getByRole("button", { name: /Abrir Pix de R\$\s1\.249,90/ })).toBeVisible();
});
