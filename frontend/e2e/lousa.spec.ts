import { test, expect, Page } from "@playwright/test";

const canvas = (page: Page) => page.locator("canvas.interactive");
const drafts = (page: Page) => page.locator("aside").getByRole("button").filter({ hasText: "Rascunho" });

type Saved = { id: number; data: { elements: { type: string; isDeleted: boolean }[]; appState: Record<string, unknown> } };
async function saved(page: Page): Promise<Saved[]> {
  return (await page.request.get("http://127.0.0.1:8100/api/sketches/")).json();
}
const shapes = (sketch: Saved) => sketch.data.elements.filter(element => !element.isDeleted).length;

async function openBoard(page: Page) {
  await page.goto("/login?next=%2Flousa");
  await page.locator('input[autocomplete="email"]').first().fill("subscriber@example.test");
  await page.locator('input[autocomplete="current-password"]').fill("E2e-only!Password-482");
  await page.getByRole("button", { name: "Entrar", exact: true }).first().click();
  await expect(page).toHaveURL(url => url.pathname === "/lousa");
  await expect(canvas(page)).toBeVisible();
  // Tests share one database: start without drafts.
  const csrf = (await page.context().cookies()).find(cookie => cookie.name === "csrftoken")!.value;
  for (const sketch of await saved(page)) await page.request.delete(`http://127.0.0.1:8100/api/sketches/${sketch.id}/`, { headers: { "X-CSRFToken": csrf, Origin: "http://127.0.0.1:3100" } });
  await page.goto("/lousa");
  await expect(canvas(page)).toBeVisible();
}

async function drawRectangle(page: Page, offset = 0) {
  await page.getByTestId("toolbar-rectangle").locator("..").click();
  const box = (await canvas(page).boundingBox())!;
  await page.mouse.move(box.x + 300 + offset, box.y + 250);
  await page.mouse.down();
  await page.mouse.move(box.x + 400 + offset, box.y + 340, { steps: 5 });
  await page.mouse.up();
}

async function leave(page: Page) {
  await page.getByRole("link", { name: "Painel", exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === "/dashboard");
}

test("a saved draft reopens from history, the list and a reload, and stays editable", async ({ page }) => {
  await openBoard(page);
  await drawRectangle(page);
  await expect(page).toHaveURL(/\/lousa\?id=\d+$/);
  const [draft] = await saved(page);
  expect(draft.data.appState).not.toHaveProperty("collaborators");

  await leave(page);
  await page.goBack();
  await expect(canvas(page)).toBeVisible();
  await expect(page.getByText("Não foi possível abrir esta página")).toHaveCount(0);

  await page.goto("/lousa");
  await drafts(page).click();
  await expect(page).toHaveURL(new RegExp(`id=${draft.id}$`));
  await expect(canvas(page)).toBeVisible();

  await page.reload();
  await expect(canvas(page)).toBeVisible();
  await expect(page.getByPlaceholder("Título")).toHaveValue("Rascunho");
  // The restored drawing must be on the board: a new shape adds to it.
  await page.waitForTimeout(500);
  await drawRectangle(page, 150);
  await expect.poll(async () => (await saved(page)).map(shapes)).toEqual([2]);
});

test("drafts saved with runtime state by earlier versions still open", async ({ page }) => {
  await openBoard(page);
  await drawRectangle(page);
  await expect(page).toHaveURL(/id=\d+$/);
  const [draft] = await saved(page);
  const csrf = (await page.context().cookies()).find(cookie => cookie.name === "csrftoken")!.value;
  const response = await page.request.patch(`http://127.0.0.1:8100/api/sketches/${draft.id}/`, {
    headers: { "X-CSRFToken": csrf, Origin: "http://127.0.0.1:3100" },
    data: { data: { ...draft.data, appState: { ...draft.data.appState, collaborators: {} } } },
  });
  expect(response.status()).toBe(200);
  await page.goto("/lousa");
  await drafts(page).click();
  await expect(page).toHaveURL(/id=\d+$/);
  await page.waitForTimeout(500);
  await expect(canvas(page)).toBeVisible();
  await expect(page.getByText("Não foi possível abrir esta página")).toHaveCount(0);
});

test("opening the board creates no draft and leaving right away keeps the drawing", async ({ page }) => {
  await openBoard(page);
  await page.waitForTimeout(1500);
  expect(await saved(page)).toHaveLength(0);
  await drawRectangle(page);
  await leave(page);
  await expect.poll(async () => (await saved(page)).map(shapes)).toEqual([1]);
  expect(new URL(page.url()).search).toBe("");
});
