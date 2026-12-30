import { expect, test } from "@playwright/test";

test("login fields stand out from the card in both themes and the password can be shown", async ({ page }) => {
  await page.goto("/login");
  for (const dark of [false, true]) {
    await page.evaluate((value) => document.documentElement.classList.toggle("dark", value), dark);
    const field = page.getByLabel("E-mail", { exact: true }).first();
    await page.waitForTimeout(300);
    const [shell, card] = await field.evaluate((input) => {
      const color = (element: Element) => getComputedStyle(element).backgroundColor;
      return [color(input.parentElement!), color(input.closest(".rounded-3xl")!)];
    });
    expect(shell).not.toBe(card);
  }
  const password = page.locator('input[autocomplete="current-password"]');
  await password.fill("segredo");
  await page.getByRole("button", { name: "Mostrar senha" }).first().click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Ocultar senha" }).click();
  await expect(password).toHaveAttribute("type", "password");
});
