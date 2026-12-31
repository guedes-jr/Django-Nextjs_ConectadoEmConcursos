import { expect, test, type Page } from "@playwright/test";

const widths = [320, 360, 390, 430, 768, 1024, 1366, 1920];
const publicPages = ["/", "/login", "/register", "/questoes", "/concursos-abertos", "/raio-x", "/privacidade"];
const studentPages = ["/dashboard", "/questions", "/exams", "/simulations", "/study", "/reports", "/statistics", "/people", "/chatIA", "/lousa", "/profile", "/plans", "/assinatura", "/concursos"];
const adminPages = ["/admin", "/admin/planos", "/admin/assinaturas", "/admin/questoes", "/admin/fila-questoes", "/admin/diagnostico", "/admin/acervo-provas", "/admin/relatorios/negocio"];

async function login(page: Page, email: string) {
  await page.goto("/login?next=/dashboard");
  await page.locator('input[autocomplete="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill("E2e-only!Password-482");
  await page.keyboard.press("Enter");
  await page.waitForURL((url) => url.pathname === "/dashboard");
}

async function check(page: Page, paths: string[]) {
  test.setTimeout(120_000);
  for (const path of paths) {
    await page.goto(path);
    await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => undefined);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), { message: `${path} em ${width}px passa da tela` }).toBeLessThanOrEqual(0);
    }
  }
}

test("public pages fit every screen width", async ({ page }) => check(page, publicPages));

test("student pages fit every screen width", async ({ page }) => {
  await login(page, "student@example.test");
  await check(page, studentPages);
});

test("admin pages fit every screen width", async ({ page }) => {
  await login(page, "admin@example.test");
  await check(page, adminPages);
});

test("on phones, fields do not trigger zoom and the theme button lives in the menu", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "student@example.test");
  await page.goto("/questions");
  const field = page.getByPlaceholder("Digite uma palavra ou expressão");
  await expect(field).toBeVisible();
  expect(await field.evaluate((element) => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16);
  await expect(page.locator(".theme-float")).toBeHidden();
  await page.getByRole("button", { name: "Abrir opções da conta" }).click();
  const theme = page.getByRole("button", { name: /Alternar tema/ });
  const before = await theme.getAttribute("aria-label");
  await theme.click();
  await expect(theme).not.toHaveAttribute("aria-label", before!);
});
