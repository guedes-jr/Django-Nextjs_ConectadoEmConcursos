import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const body = readFileSync("../deploy/nginx/manutencao.html", "utf8");

test("the maintenance page stands alone and returns to the site when it is ready", async ({ page }) => {
  let ready = false;
  const requests: string[] = [];
  await page.route("**/*", async (route) => {
    if (ready) return route.fulfill({ status: 200, contentType: "text/html", body: "<h1>Site de volta</h1>" });
    const { pathname } = new URL(route.request().url());
    if (!route.request().url().startsWith("data:")) requests.push(pathname);
    return route.fulfill(pathname.startsWith("/api/") ? { status: 503, body: "" } : { status: 503, contentType: "text/html", body });
  });
  await page.goto("/questions?page=2");
  await expect(page.getByRole("heading", { name: "Atualização em andamento" })).toBeVisible();
  await expect(page.getByRole("img", { name: /Robô/ })).toBeVisible();
  for (const width of [320, 768, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  }
  await page.getByRole("button", { name: "Tentar agora" }).click();
  await expect(page.getByRole("status")).toHaveText("Ainda não terminou. Tentaremos de novo em instantes.");
  // Nothing else from the site answers during an update.
  expect(requests.filter((path) => !["/questions", "/api/ready/", "/favicon.ico"].includes(path))).toEqual([]);
  ready = true;
  await expect(page.getByRole("heading", { name: "Site de volta" })).toBeVisible({ timeout: 12_000 });
  expect(new URL(page.url()).search).toBe("?page=2");
});
