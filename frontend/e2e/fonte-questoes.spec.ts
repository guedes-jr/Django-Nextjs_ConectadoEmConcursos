import { expect, test } from "@playwright/test";

test("question texts always use Inter, even when pasted with another font", async ({ page }) => {
  const pasted = (text: string) => `<p style="font-family: Montserrat, serif"><font face="Times New Roman"><span style="font-family: Georgia">${text}</span></font></p>`;
  await page.route(/\/api\/questions\/\?/, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    Object.assign(body.results[0], { statement: `${pasted("Enunciado colado")}<pre>x = 1</pre>`, options: [pasted("Alternativa colada"), pasted("Outra alternativa")] });
    await route.fulfill({ response, json: body });
  });
  await page.goto("/login?next=/questions");
  await page.locator('input[autocomplete="email"]').first().fill("student@example.test");
  await page.locator('input[type="password"]').first().fill("E2e-only!Password-482");
  await page.keyboard.press("Enter");
  await page.waitForURL((url) => url.pathname === "/questions");
  for (const text of ["Enunciado colado", "Alternativa colada"]) {
    const item = page.getByText(text).first();
    await expect(item).toBeVisible();
    expect(await item.evaluate((element) => getComputedStyle(element).fontFamily)).toMatch(/^"?(__)?Inter/);
  }
  // Code keeps a fixed width.
  expect(await page.locator(".question-rich-content pre").first().evaluate((element) => getComputedStyle(element).fontFamily)).toContain("monospace");
  if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/fonte.png` });
});
