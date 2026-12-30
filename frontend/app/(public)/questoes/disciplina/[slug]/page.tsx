import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Pagination, PublicPage, SignupCard } from "@/components/public/PublicPage";
import { QuestionLinks } from "@/components/public/QuestionLinks";
import { getPublicDiscipline, pageMetadata, pageNumber } from "@/lib/public";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ pagina?: string | string[] }> };

async function read({ params, searchParams }: Props) {
  const [{ slug }, { pagina }] = await Promise.all([params, searchParams]);
  const page = pageNumber(pagina);
  return (page && (await getPublicDiscipline(slug, page))) || notFound();
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { discipline, page, pages } = await read(props);
  const suffix = page > 1 ? ` — página ${page} de ${pages}` : "";
  return pageMetadata({
    title: `Questões de ${discipline.name} para concursos${suffix}`, path: `/questoes/disciplina/${discipline.slug}${page > 1 ? `?pagina=${page}` : ""}`,
    description: `${discipline.count} questões de ${discipline.name} de provas de concursos públicos, com banca e ano. Responda grátis e veja a explicação${suffix}.`,
  });
}

export default async function PublicDisciplinePage(props: Props) {
  const { discipline, page, pages, results } = await read(props);
  const path = `/questoes/disciplina/${discipline.slug}`;
  return (
    <PublicPage crumbs={[{ label: "Início", href: "/" }, { label: "Questões", href: "/questoes" }, { label: discipline.name, href: path }]}>
      <header>
        <h1 className="text-3xl font-extrabold tracking-tight">Questões de {discipline.name}</h1>
        <p className="mt-3 text-slate-600 dark:text-slate-300">{discipline.count} questões de provas de concursos públicos.</p>
      </header>
      <QuestionLinks items={results} />
      <Pagination page={page} pages={pages} path={path} />
      <SignupCard title={`Treine ${discipline.name} com explicação`} text="Com a conta grátis, você responde às questões, confere a explicação e acompanha seus acertos." next={`/questions?discipline=${encodeURIComponent(discipline.name)}`} action="Criar conta grátis" />
    </PublicPage>
  );
}
