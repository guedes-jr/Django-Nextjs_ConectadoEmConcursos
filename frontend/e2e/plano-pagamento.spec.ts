import { type Browser, type Page, expect, test } from "@playwright/test";
import { generateKeyPairSync } from "node:crypto";

const API = "http://127.0.0.1:8100";
async function login(page: Page, user: string, next: string) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.locator('input[autocomplete="email"]').first().fill(`${user}@example.test`);
  await page.locator('input[autocomplete="current-password"]').fill("E2e-only!Password-482");
  await page.getByRole("button", { name: "Entrar", exact: true }).first().click();
  await expect(page).toHaveURL((url) => url.pathname === next.split("?")[0]);
}
async function sales(browser: Browser, enabled: boolean) {
  const context = await browser.newContext(), page = await context.newPage();
  await login(page, "admin", "/dashboard");
  const token = (await context.cookies(API)).find((cookie) => cookie.name === "csrftoken")!.value;
  const headers = { "X-CSRFToken": token, Origin: "http://127.0.0.1:3100" };
  const put = (path: string, data: object) => page.request.put(`${API}/api/backoffice/settings/payments/${path}`, { headers, data });
  const general = await put("", { gateway: "efi", enabled, sandbox: false, notification_url: "https://example.test/api/billing/efi/notifications/", client_id: "synthetic-client-id", client_secret: "synthetic-client-secret" });
  expect(general.ok(), await general.text()).toBeTruthy();
  const account = await put("providers/efi/", { pix_key: "", payee_code: "a".repeat(32) });
  expect(account.ok(), await account.text()).toBeTruthy();
  await context.close();
}

test.describe.serial("plan checkout", () => {
  test.beforeAll(({ browser }) => sales(browser, true));
  test.afterAll(({ browser }) => sales(browser, false));

  test("a student pays step by step with Pix, boleto and a card that flips, without the number reaching our server", async ({ page }) => {
    test.setTimeout(90_000);
    let token = "dead".padEnd(40, "0");
    const { publicKey } = generateKeyPairSync("rsa", { modulusLength: 4096, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
    const external: string[] = [];
    // Synthetic Efí for the browser library: no request leaves this machine.
    await page.route(/sejaefi|efipay|clearsale|fpcs-monitor/, (route) => {
      const url = route.request().url(), headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      external.push(url);
      const data = url.includes("pubkey") ? publicKey : url.endsWith("/salt") ? "synthetic-salt"
        : url.includes("init-secure-payment") ? { identifier: "f81d4fae-7dec-11d0-a765-00a0c91e6bf6", tds_method_content: "" }
        : { payment_token: token, card_mask: "XXXXXXXXXXXX1111" };
      return url.includes("clearsale") || url.includes("fpcs") ? route.fulfill({ status: 200, body: "" }) : route.fulfill({ headers, json: { code: 200, data } });
    });
    const ours: string[] = [];
    page.on("request", (request) => { if (request.url().startsWith(API)) ours.push(`${request.url()} ${request.postData() ?? ""}`); });
    const shot = async (name: string) => {
      if (process.env.OUT) for (const theme of ["claro", "escuro"]) {
        await page.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), theme === "escuro");
        await page.waitForTimeout(900);
        await page.screenshot({ path: `${process.env.OUT}/${name}-${theme}.png`, fullPage: true });
      }
    };
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, "payer", "/dashboard");
    const subscribe = page.getByRole("banner").getByRole("link", { name: "Assinar agora" });
    await expect(subscribe).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    if (process.env.OUT) for (const [width, theme] of [[390, "claro"], [390, "escuro"], [1280, "claro"], [1440, "escuro"]] as const) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), theme === "escuro");
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${process.env.OUT}/topo-${width}-${theme}.png`, clip: { x: 0, y: 0, width, height: 90 } });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await subscribe.click();
    await expect(page).toHaveURL(/\/plans$/);
    await expect(page.getByRole("heading", { name: "Escolha um dos nossos planos" })).toBeVisible();
    await page.getByRole("button", { name: "Assinar", exact: true }).first().click();
    await expect(page).toHaveURL(/\/plans\/pagamento\?plano=padrao&ciclo=mensal/);
    await expect(page.getByRole("radio", { name: /Pix/ })).toBeChecked();
    await shot("1-forma");
    const next = page.getByRole("button", { name: "Continuar" });

    await next.click();
    await page.getByLabel("Nome completo").fill("Ana Souza");
    await page.getByLabel("CPF").fill("11111111111");
    await page.getByLabel("Celular com DDD").fill("79999991234");
    await next.click();
    await expect(page.getByRole("alert").filter({ hasText: "Confira o CPF." })).toBeVisible();
    await page.getByLabel("CPF").fill("52998224725");
    await next.click();
    await page.getByRole("button", { name: "Gerar Pix" }).click();
    await expect(page.getByRole("img", { name: "QR Code do Pix" })).toBeVisible();
    await expect(page.getByLabel("Pix copia e cola")).toHaveValue(/^000201/);
    await shot("2-pix");
    await page.reload();
    await expect(page.getByLabel("Pix copia e cola")).toHaveValue(/^000201/);

    await page.getByRole("button", { name: "Escolher outra forma" }).click();
    await page.getByRole("radio", { name: /Boleto/ }).check();
    await next.click();
    await page.getByLabel("Nome completo").fill("Ana Souza");
    await page.getByLabel("CPF").fill("52998224725");
    await page.getByLabel("Celular com DDD").fill("79999991234");
    await page.getByLabel("CEP").fill("49000000");
    await page.getByLabel("Rua").fill("Rua A");
    await page.getByLabel("Número").fill("10");
    await page.getByLabel("Bairro").fill("Centro");
    await page.getByLabel("Cidade").fill("Aracaju");
    await page.getByLabel("Estado").selectOption("SE");
    await next.click();
    await page.getByRole("button", { name: "Gerar boleto" }).click();
    await expect(page.getByLabel("Linha digitável")).toHaveValue(/^00000\.00000/);
    await expect(page.getByRole("link", { name: "Abrir boleto em PDF" })).toHaveAttribute("href", /sejaefi/);

    await page.getByRole("button", { name: "Escolher outra forma" }).click();
    await page.getByRole("radio", { name: /Cartão de crédito/ }).check();
    await next.click();
    await next.click();
    const preview = page.getByTestId("cartao-3d");
    await page.getByLabel("Número do cartão").fill("4111111111111112");
    await next.click();
    await expect(page.getByRole("alert").filter({ hasText: "Confira o número do cartão." })).toBeVisible();
    await page.getByLabel("Número do cartão").fill("4111111111111111");
    await page.getByLabel("Nome impresso no cartão").fill("ANA SOUZA");
    await page.getByLabel("Validade").fill("1235");
    await expect(preview).toContainText("Visa");
    await expect(preview).toHaveAttribute("data-flipped", "false");
    await shot("3-cartao");
    await page.getByLabel("CVV").fill("123");
    await expect(preview).toHaveAttribute("data-flipped", "true");
    await shot("4-verso");
    await page.getByRole("checkbox", { name: /Salvar cartão/ }).check();
    await expect(preview).toHaveAttribute("data-flipped", "false");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await next.click();
    await expect(page.getByText("Visa final 1111, à vista")).toBeVisible();
    await shot("5-revisao");
    await page.getByRole("button", { name: /Pagar R\$/ }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Cartão sem limite." })).toBeVisible();
    await expect(page.getByLabel("CVV")).toHaveValue("");

    token = "abcd".padEnd(40, "0");
    await page.getByLabel("CVV").fill("123");
    await next.click();
    await page.getByRole("button", { name: /Pagar R\$/ }).click();
    await expect(page.getByRole("heading", { name: "Pagamento confirmado" })).toBeVisible();
    await expect(page.getByText(/Acesso até/)).toBeVisible();
    await shot("6-confirmado");
    await page.getByRole("link", { name: "Começar a estudar" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("button", { name: "Abrir opções da conta" })).toBeVisible();
    await expect(subscribe).toHaveCount(0);

    expect(external.some((url) => url.includes("tokenizer.sejaefi.com.br/card"))).toBeTruthy();
    for (const request of ours) expect(request.replace(/\s/g, "")).not.toMatch(/4111111111111111|"cvv"/);

    // The same period cannot be bought twice; the page explains it before asking for any data.
    await page.goto("/plans/pagamento?plano=padrao&ciclo=mensal");
    await expect(page.getByRole("alert").filter({ hasText: "período pago ainda está vigente" })).toBeVisible();
    await page.getByRole("link", { name: "Ver minha assinatura" }).click();

    // Minha assinatura: status, history and card.
    const current = page.getByRole("region", { name: "Plano atual" }), change = page.getByRole("region", { name: "Trocar de plano" });
    const cardPanel = page.getByRole("region", { name: "Cartão de crédito" }), history = page.getByRole("region", { name: "Histórico de pagamentos" });
    await expect(current.getByRole("heading", { name: "Padrão" })).toBeVisible();
    await expect(current.getByText("Ativa", { exact: true })).toBeVisible();
    await expect(history.getByRole("listitem")).toHaveCount(1);
    await expect(history.getByText("Pago", { exact: true })).toBeVisible();
    await expect(cardPanel.getByText("Visa final 1111")).toBeVisible();
    await shot("7-assinatura");
    await cardPanel.getByRole("button", { name: "Trocar cartão" }).click();
    await page.getByLabel("Número do cartão").fill("5555555555554444");
    await page.getByLabel("Nome impresso no cartão").fill("ANA SOUZA");
    await page.getByLabel("Validade").fill("1235");
    await page.getByLabel("CVV").fill("123");
    await expect(page.getByTestId("cartao-3d")).toHaveAttribute("data-flipped", "true");
    await page.getByLabel("Nome completo").fill("Ana Souza");
    await page.getByLabel("CPF").fill("52998224725");
    await page.getByLabel("Celular com DDD").fill("79999991234");
    await shot("8-cadastro-cartao");
    await page.getByRole("button", { name: "Salvar cartão" }).click();
    await expect(page.getByText("Cartão salvo. Nada foi cobrado.")).toBeVisible();
    await expect(cardPanel.getByText("Mastercard final 4444")).toBeVisible();

    // Schedule a change, undo it, then upgrade now with the unused days as a discount.
    await change.getByRole("radio", { name: /Avançado/ }).check();
    await expect(change.getByText(/Trocar agora por R\$/)).toBeVisible();
    await shot("9-troca");
    await change.getByRole("button", { name: "Agendar troca" }).click();
    await expect(current.getByText(/Próximo período/)).toBeVisible();
    await current.getByRole("button", { name: "Desfazer troca" }).click();
    await expect(current.getByText(/Próximo período/)).toHaveCount(0);
    await page.goto("/plans");
    await page.getByRole("button", { name: "Assinar", exact: true }).last().click();
    await expect(page).toHaveURL(/\/assinatura\?plano=avancado/);
    await change.getByRole("button", { name: "Trocar agora" }).click();
    await expect(page.getByText("Desconto do que você não usou")).toBeVisible();
    await expect(page.getByRole("radio", { name: /Mastercard final 4444/ })).toBeChecked();
    await next.click();
    await page.getByRole("button", { name: /Pagar R\$/ }).click();
    await expect(page.getByRole("heading", { name: "Seu plano Avançado está ativo" })).toBeVisible();

    // Give the upgrade up within 7 days: the previous plan returns and an admin approves the refund.
    await page.goto("/assinatura");
    await expect(history.getByText(/Desconto da troca/)).toBeVisible();
    await current.getByRole("button", { name: "Cancelar assinatura" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("radio", { name: /Agora, com reembolso/ }).check();
    if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/10-cancelar-escuro.png` });
    await dialog.getByRole("button", { name: "Continuar" }).click();
    await dialog.getByLabel(/Por que você/).selectOption("price");
    await dialog.getByLabel("Quer contar mais?").fill("Prefiro o plano menor");
    await dialog.getByRole("button", { name: "Confirmar cancelamento" }).click();
    await expect(page.getByText(/Pedido de reembolso de R\$/)).toBeVisible();
    await expect(current.getByRole("heading", { name: "Padrão" })).toBeVisible();
    await expect(history.getByText("Reembolso em andamento")).toBeVisible();
    await shot("11-reembolso");

    // Cancel the remaining plan at the end of the period, change one's mind, cancel again.
    for (const keep of [true, false]) {
      await current.getByRole("button", { name: "Cancelar assinatura" }).click();
      await dialog.getByRole("button", { name: "Continuar" }).click();
      await dialog.getByRole("button", { name: "Confirmar cancelamento" }).click();
      await expect(current.getByText("Cancelada", { exact: true })).toBeVisible();
      if (keep) await current.getByRole("button", { name: "Manter minha assinatura" }).click();
      if (keep) await expect(current.getByText("Ativa", { exact: true })).toBeVisible();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await cardPanel.getByRole("button", { name: "Remover cartão" }).click();
    await cardPanel.getByRole("button", { name: "Sim, remover" }).click();
    await expect(page.getByText("Cartão removido.")).toBeVisible();
    for (const request of ours) expect(request.replace(/\s/g, "")).not.toMatch(/4111111111111111|5555555555554444|"cvv"/);
  });

  test("an administrator refunds the card and the student sees it", async ({ browser, page }) => {
    await login(page, "admin", "/admin/assinaturas");
    const refunds = page.getByRole("region", { name: "Cancelamentos e reembolsos" });
    await expect(refunds.getByText("Preço: Prefiro o plano menor")).toBeVisible();
    if (process.env.OUT) await refunds.screenshot({ path: `${process.env.OUT}/12-admin.png` });
    await refunds.getByRole("button", { name: "Estornar no cartão" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Confirmar" }).click();
    await expect(refunds.getByText("Estorno enviado à Efí.", { exact: false })).toBeVisible();
    await refunds.getByRole("button", { name: "Já devolvi pela Efí" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Confirmar" }).click();
    await expect(refunds.getByRole("button", { name: "Já devolvi pela Efí" })).toHaveCount(0);

    const context = await browser.newContext(), student = await context.newPage();
    await login(student, "payer", "/assinatura");
    await expect(student.getByRole("region", { name: "Histórico de pagamentos" }).getByText("Reembolsado", { exact: true })).toBeVisible();
    await expect(student.getByRole("region", { name: "Plano atual" }).getByRole("heading", { name: "Padrão" })).toBeVisible();
    await context.close();
  });
});
