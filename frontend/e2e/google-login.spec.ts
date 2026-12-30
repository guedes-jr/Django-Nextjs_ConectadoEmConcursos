import { expect, test } from "@playwright/test";

const google = /Continue com sua conta Google/;

test("the Google button only appears when configured and failures return to the login", async ({ page }) => {
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("button", { name: google })).toHaveCount(0);

  await page.goto("http://127.0.0.1:8100/accounts/google/login/?next=/dashboard");
  await page.waitForURL(/\/login\?error=google_unavailable/);
  await expect(page.getByText("O login com Google está indisponível no momento. Entre com e-mail e senha.")).toBeVisible();

  await page.route("**/api/auth/providers/", (route) => route.fulfill({
    json: { google: true }, headers: { "access-control-allow-origin": "http://127.0.0.1:3100", "access-control-allow-credentials": "true" },
  }));
  await page.goto("/login");
  await expect(page.getByRole("button", { name: google }).first()).toBeVisible();
  // The card grows with the button; the whole form must stay reachable.
  await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeInViewport({ ratio: 1 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: test.info().outputPath("login-google.png") });
});
