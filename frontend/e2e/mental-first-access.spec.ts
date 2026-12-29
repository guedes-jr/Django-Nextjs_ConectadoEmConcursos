import {test,expect} from "@playwright/test";

test("mental calculator welcome opens only on its own page and is remembered",async({page})=>{
 await page.goto("/login?next=%2Fquestions");
 await page.locator('input[autocomplete="email"]').first().fill("student@example.test");
 await page.locator('input[autocomplete="current-password"]').fill("E2e-only!Password-482");
 await page.getByRole("button",{name:"Entrar",exact:true}).first().click();
 await expect(page).toHaveURL(url=>url.pathname==="/questions");
 await expect(page.getByText(/^\d+ quest(ão encontrada|ões encontradas)$/)).toBeVisible();
 const welcome=page.getByRole("dialog",{name:"Bem-vindo ao Cálculo Mental!"});
 await expect(welcome).toHaveCount(0);
 await page.goto("/calculadora-mental");
 await expect(welcome).toBeVisible();
 await welcome.getByRole("button",{name:/Entrar no Cálculo Mental/}).click();
 await expect(welcome).toBeHidden();
 const profile=page.waitForResponse(response=>response.url().endsWith("/api/me/")&&response.ok());
 await page.reload();await profile;
 await expect(page.getByRole("main").first()).toBeVisible();
 await expect(welcome).toHaveCount(0);
});
