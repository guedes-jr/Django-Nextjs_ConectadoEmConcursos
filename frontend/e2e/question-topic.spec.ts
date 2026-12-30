import {test,expect,Page} from "@playwright/test";
async function login(page:Page,path:string){await page.goto(`/login?next=${encodeURIComponent(path)}`);await page.locator('input[autocomplete="email"]').first().fill("admin@example.test");await page.locator('input[autocomplete="current-password"]').fill("E2e-only!Password-482");await page.getByRole("button",{name:"Entrar",exact:true}).first().click();await expect(page).toHaveURL(url=>url.pathname===path);}

test("topic is registered with the question and filters the student list",async({page},testInfo)=>{
 const errors:string[]=[];page.on("pageerror",error=>errors.push(error.message));
 await login(page,"/admin/questoes");
 await page.getByRole("button",{name:"Nova questão",exact:true}).click();
 const dialog=page.getByRole("dialog");await dialog.getByLabel("Conteúdo do editor",{exact:true}).fill("Questão de crase E2E");
 await dialog.getByPlaceholder("Pesquisar banca").fill("FGV");await dialog.getByRole("button",{name:"FGV",exact:true}).click();
 await dialog.getByPlaceholder("Pesquisar disciplina").fill("Português");await dialog.getByRole("button",{name:"Português",exact:true}).click();
 await dialog.getByPlaceholder("Pesquisar ou criar assunto").fill("Crase E2E");await dialog.getByRole("button",{name:"Usar “Crase E2E”"}).click();
 await dialog.getByRole("textbox",{name:"Alternativa A",exact:true}).fill("Correta");await dialog.getByRole("textbox",{name:"Alternativa B",exact:true}).fill("Incorreta");
 await page.screenshot({path:testInfo.outputPath("cadastro.png")});
 await dialog.getByRole("button",{name:"Salvar e revisar publicação",exact:true}).click();
 await dialog.getByRole("button",{name:"Confirmar",exact:true}).click();await expect(dialog).toBeHidden();
 await page.getByLabel("Assunto",{exact:true}).fill("crase e2e");
 await expect(page.getByRole("status").filter({hasText:"1 registro encontrado"})).toBeVisible();
 await expect(page.getByText("Português › Crase E2E")).toBeVisible();

 await page.goto("/questions");
 const filters=page.getByRole("region",{name:"Filtros de questões"});
 await filters.getByLabel("Disciplina").selectOption("Português");
 await filters.getByLabel("Assunto").selectOption("Crase E2E");
 await expect(page.getByText("1 questão encontrada",{exact:true})).toBeVisible();
 await expect(page.getByRole("article").getByText("Crase E2E",{exact:true})).toBeVisible();
 await page.screenshot({path:testInfo.outputPath("aluno.png")});
 await filters.getByLabel("Disciplina").selectOption("");
 await expect(filters.getByLabel("Assunto")).toHaveValue("");
 await page.setViewportSize({width:390,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
 await page.screenshot({path:testInfo.outputPath("aluno-celular.png")});
 expect(errors).toEqual([]);
});
