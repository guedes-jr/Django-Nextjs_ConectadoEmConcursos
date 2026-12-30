import Link from "next/link";

import { cardClass, linkClass, PublicPage, SignupCard } from "@/components/public/PublicPage";
import { getPublicOverview, pageMetadata } from "@/lib/public";

export const generateMetadata = async () => pageMetadata({
  title: "Questões de concursos por disciplina", path: "/questoes",
  description: "Questões de provas de concursos públicos organizadas por disciplina, banca e ano. Veja os enunciados e responda grátis com explicação.",
});

export default async function PublicQuestionsPage() {
  const data = await getPublicOverview();
  return (
    <PublicPage crumbs={[{ label: "Início", href: "/" }, { label: "Questões", href: "/questoes" }]}>
      <header>
        <h1 className="text-3xl font-extrabold tracking-tight">Questões de concursos por disciplina</h1>
        <p className="mt-3 leading-7 text-slate-600 dark:text-slate-300">São {data?.count ?? 0} questões de provas reais abertas para consulta. Escolha uma disciplina para ver os enunciados.</p>
      </header>
      <ul className="grid gap-3 sm:grid-cols-2">
        {data?.disciplines.map((item) => (
          <li key={item.slug}>
            <Link href={`/questoes/disciplina/${item.slug}`} className={`${cardClass} flex items-center justify-between gap-3 hover:!border-blue-500`}>
              <span className="font-semibold">{item.name}</span>
              <span className="shrink-0 text-sm text-slate-600 dark:text-slate-300">{item.count} questões</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className={cardClass}><Link href="/raio-x" className={linkClass}>Raio-X das bancas: veja o que mais cai nas provas de cada uma</Link></p>
      <SignupCard title="Responda e veja a explicação" text="Com a conta grátis, você responde às questões, confere a explicação e recebe revisões do que errou." next="/questions" action="Criar conta grátis" />
    </PublicPage>
  );
}
