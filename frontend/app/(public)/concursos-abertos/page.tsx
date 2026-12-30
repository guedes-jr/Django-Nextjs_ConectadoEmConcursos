import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { cardClass, Pagination, PublicPage, SignupCard } from "@/components/public/PublicPage";
import { getOpenConcursos, pageMetadata, pageNumber } from "@/lib/public";
import { formatDay } from "@/utils/format";

const SIZE = 30;
const PATH = "/concursos-abertos";
type Props = { searchParams: Promise<{ pagina?: string | string[] }> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const page = pageNumber((await searchParams).pagina) ?? notFound();
  return pageMetadata({
    title: `Concursos abertos${page > 1 ? ` — página ${page}` : ""}`, path: page > 1 ? `${PATH}?pagina=${page}` : PATH,
    description: "Concursos públicos com inscrições abertas em todo o Brasil: órgão, vagas, salário e prazo de inscrição, atualizados todos os dias.",
  });
}

export default async function OpenConcursosPage({ searchParams }: Props) {
  const page = pageNumber((await searchParams).pagina) ?? notFound();
  const data = await getOpenConcursos(page, SIZE);
  if (!data || (page > 1 && data.results.length === 0)) notFound();
  return (
    <PublicPage crumbs={[{ label: "Início", href: "/" }, { label: "Concursos abertos", href: PATH }]}>
      <header>
        <h1 className="text-3xl font-extrabold tracking-tight">Concursos abertos</h1>
        <p className="mt-3 leading-7 text-slate-600 dark:text-slate-300">{data.count} {data.count === 1 ? "concurso" : "concursos"} com inscrições abertas em todo o Brasil.</p>
      </header>
      <ul className="space-y-3">
        {data.results.map((item) => (
          <li key={item.id}>
            <Link href={`${PATH}/${item.id}`} prefetch={false} className={`${cardClass} block hover:!border-blue-500`}>
              {item.has_syllabus && <span className="mb-2 inline-block rounded-full bg-violet-100 px-2.5 py-1 text-xs font-semibold text-violet-900 dark:bg-violet-950 dark:text-violet-200">Edital verticalizado</span>}
              <span className="block font-semibold leading-6">{item.title}</span>
              <span className="mt-1 block text-sm text-slate-600 dark:text-slate-300">{[item.state || item.region, item.headline, item.deadline && `Inscrições até ${formatDay(item.deadline)}`].filter(Boolean).join(" · ")}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Pagination page={page} pages={Math.ceil(data.count / SIZE)} path={PATH} />
      <SignupCard title="Não perca o prazo" text="Com a conta grátis, você acompanha os concursos que interessam e recebe um aviso no celular antes do fim das inscrições." next="/concursos" action="Criar conta grátis" />
    </PublicPage>
  );
}
