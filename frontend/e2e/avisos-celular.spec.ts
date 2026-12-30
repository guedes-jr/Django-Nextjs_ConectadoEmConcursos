import { expect, test, type Page } from "@playwright/test";

// O Chromium sem janela reduzido responde sempre "negado" à permissão de avisos.
test.use({ channel: "chromium", serviceWorkers: "allow" });
test.skip(!process.env.E2E_PRODUCTION, "O service worker só existe no build de produção.");

/** O Chromium de teste não fala com o serviço do Google: a inscrição é simulada na página. */
async function fakePush(page: Page) {
  await page.addInitScript(() => {
    const encode = (buffer: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const build = (saved: { p256dh: string; key: string }) => ({
      endpoint: "https://fcm.googleapis.com/fcm/send/e2e",
      options: { applicationServerKey: Uint8Array.from(atob(saved.key.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0)).buffer },
      toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/e2e", keys: { p256dh: saved.p256dh, auth: "MDEyMzQ1Njc4OWFiY2RlZg" } }),
      unsubscribe: async () => { localStorage.removeItem("e2e-push"); return true; },
    });
    PushManager.prototype.getSubscription = async () => {
      const saved = localStorage.getItem("e2e-push");
      return (saved ? build(JSON.parse(saved)) : null) as PushSubscription | null;
    };
    PushManager.prototype.subscribe = async (options) => {
      const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
      const saved = { p256dh: encode(await crypto.subtle.exportKey("raw", pair.publicKey)), key: String(options?.applicationServerKey) };
      localStorage.setItem("e2e-push", JSON.stringify(saved));
      return build(saved) as unknown as PushSubscription;
    };
  });
}

async function login(page: Page, next: string) {
  await page.goto(`/login?next=${next}`);
  await page.locator('input[autocomplete="email"]').first().fill("student@example.test");
  await page.locator('input[autocomplete="current-password"]').fill("E2e-only!Password-482");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.waitForURL((url) => url.pathname === next);
}

test("aluno acompanha um concurso, ativa os avisos e ajusta no perfil", async ({ page, context }) => {
  await context.grantPermissions(["notifications"]);
  await fakePush(page);
  await login(page, "/concursos");
  await page.getByRole("article").filter({ hasText: "Tribunal do Edital E2E" }).getByRole("link", { name: /Ver concurso/ }).click();
  await page.getByRole("button", { name: "Avisar do prazo de inscrição" }).click();
  await expect(page.getByText("Falta ativar os avisos para receber o lembrete:")).toBeVisible();
  await page.getByRole("button", { name: "Ativar avisos neste aparelho" }).click();
  await expect(page.getByText(/Você será avisado neste aparelho/)).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Parar de acompanhar" })).toBeVisible();
  await expect(page.getByText(/Você será avisado neste aparelho/)).toBeVisible();

  await page.goto("/profile");
  const card = page.getByRole("region", { name: "Avisos no celular" });
  await expect(card.getByText("Avisos ativos neste aparelho.")).toBeVisible();
  const reviews = card.getByRole("switch", { name: "Revisões vencidas" });
  await reviews.click();
  await expect(reviews).not.toBeChecked();
  await page.reload();
  await expect(reviews).not.toBeChecked();
  await expect(card.getByRole("switch", { name: "Prazo de inscrição" })).toBeChecked();
  await card.getByRole("button", { name: "Desativar neste aparelho" }).click();
  await expect(card.getByRole("button", { name: "Ativar avisos neste aparelho" })).toBeVisible();
});

test("sair da conta desliga os avisos do aparelho", async ({ page, context }) => {
  await context.grantPermissions(["notifications"]);
  await fakePush(page);
  await login(page, "/profile");
  await page.getByRole("button", { name: "Ativar avisos neste aparelho" }).click();
  await expect(page.getByText("Avisos ativos neste aparelho.")).toBeVisible();
  await page.route("**/accounts/logout/", (route) => route.fulfill({ body: "saiu" }));
  const detached = page.waitForResponse((response) => response.url().endsWith("/api/push/subscription/") && response.request().method() === "DELETE");
  await page.getByRole("button", { name: "Abrir opções da conta" }).click();
  await page.getByRole("link", { name: "Sair" }).click();
  expect((await detached).ok()).toBe(true);
  await page.waitForURL("**/accounts/logout/");
});

test("permissão bloqueada e iPhone sem instalação mostram o que fazer", async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(Notification, "permission", { get: () => localStorage.getItem("e2e-permission") ?? "default" }); });
  await login(page, "/profile");
  await page.evaluate(() => localStorage.setItem("e2e-permission", "denied"));
  await page.reload();
  await expect(page.getByText(/Os avisos estão bloqueados neste navegador/)).toBeVisible();
  await page.addInitScript(() => {
    delete (window as { PushManager?: unknown }).PushManager;
    Object.defineProperty(navigator, "userAgent", { get: () => "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" });
  });
  await page.reload();
  await expect(page.getByText(/Adicionar à Tela de Início/)).toBeVisible();
});

test("o aviso recebido aparece com o texto e o destino certos", async ({ page, context }) => {
  await context.grantPermissions(["notifications"]);
  await page.goto("/login");
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  const client = await context.newCDPSession(page);
  const registration = new Promise<string>((resolve) => client.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => { if (registrations[0]) resolve(registrations[0].registrationId); }));
  await client.send("ServiceWorker.enable");
  await client.send("ServiceWorker.deliverPushMessage", {
    origin: new URL(page.url()).origin, registrationId: await registration,
    data: JSON.stringify({ title: "Hora de revisar", body: "Você tem 3 questões para revisar hoje.", url: "/questions?progress=review", tag: "review" }),
  });
  await expect.poll(() => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((item) => [item.title, item.body, item.data.url])))
    .toEqual([["Hora de revisar", "Você tem 3 questões para revisar hoje.", "/questions?progress=review"]]);
});
