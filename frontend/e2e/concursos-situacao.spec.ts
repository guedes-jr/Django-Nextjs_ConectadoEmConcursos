import { expect, test } from "@playwright/test";

test("lista mostra edital verticalizado e concurso vencido como encerrado", async ({ page }) => {
  await page.goto("/login?next=/concursos");
  await page.locator('input[autocomplete="email"]').first().fill("admin@example.test");
  await page.locator('input[autocomplete="current-password"]').fill("E2e-only!Password-482");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Concursos públicos", exact: true })).toBeVisible();
  const base = { organization: "Órgão", headline: "", roles: [], levels: [], state: "PE", region: "NORDESTE", official_url: "", banca_name: null, source_url: "", source: "manual", vacancies: null, max_salary: null };
  await page.route(/\/api\/concursos\/\?/, (route) => route.fulfill({ json: { count: 2, facets: null, results: [
    { ...base, id: 1, title: "Concurso aberto", status: "open", has_syllabus: true, deadline: "2099-01-19" },
    { ...base, id: 2, title: "Concurso vencido", status: "closed", has_syllabus: false, deadline: "2026-09-23" },
  ] } }));
  await page.reload();
  const open = page.getByRole("article").filter({ hasText: "Concurso aberto" });
  const closed = page.getByRole("article").filter({ hasText: "Concurso vencido" });
  await expect(open.getByText("Edital verticalizado")).toBeVisible();
  await expect(open.getByText("Inscrições até 19/01/2099")).toBeVisible();
  await expect(closed.getByText("Encerrado", { exact: true })).toBeVisible();
  await expect(closed.getByText("Inscrições encerradas em 23/09/2026")).toBeVisible();
  await expect(closed.getByText("Edital verticalizado")).toHaveCount(0);
});
