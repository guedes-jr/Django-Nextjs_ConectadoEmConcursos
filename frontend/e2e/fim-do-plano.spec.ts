import { expect, test } from "@playwright/test";

test("a student near the end of the paid period is warned and can renew", async ({ page }) => {
  const end = new Date(Date.now() + 3 * 86_400_000).toISOString();
  // The period comes from the payment provider, so only these two answers are simulated.
  await page.route("**/api/study-alerts/", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), plan_ending: { plan: "Padrão", days: 3, ended: false, trial: false } } });
  });
  let requested: unknown = null;
  await page.route("**/api/subscription/", async (route) => {
    if (route.request().method() === "POST") {
      requested = route.request().postDataJSON();
      return route.fulfill({ status: 503, json: { detail: "Novas cobranças estão desativadas." }, headers: { "access-control-allow-origin": "http://127.0.0.1:3100", "access-control-allow-credentials": "true" } });
    }
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), gateway: "efi", current_period_end: end, can_renew: true } });
  });
  await page.goto("/login?next=/dashboard");
  await page.locator('input[autocomplete="email"]').first().fill("subscriber@example.test");
  await page.locator('input[autocomplete="current-password"]').fill("E2e-only!Password-482");
  await page.getByRole("button", { name: "Entrar", exact: true }).first().click();
  await expect(page).toHaveURL((url) => url.pathname === "/dashboard");
  await page.getByRole("button", { name: "Abrir alertas de estudo" }).click();
  const warning = page.getByRole("link", { name: "Seu plano Padrão termina em 3 dias. Renovar" });
  await expect(warning).toBeVisible();
  if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/aviso.png` });
  await warning.click();
  const renew = page.getByRole("button", { name: "Renovar agora e somar ao período atual" });
  await expect(renew).toBeVisible();
  if (process.env.OUT) await page.getByRole("region", { name: "Sua assinatura" }).screenshot({ path: `${process.env.OUT}/renovar.png` });
  await renew.click();
  await expect(page.getByText("Novas cobranças estão desativadas.")).toBeVisible();
  expect(requested).toEqual({ plan: "padrao", cycle: "mensal" });
});
