import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";

import { BancaLogo } from "@/components/BancaLogo";
import { cardClass, linkClass, PublicPage, SignupCard } from "@/components/public/PublicPage";
import { concursoPath, getPublicConcurso, idFromSlug, pageMetadata } from "@/lib/public";
import { formatDay } from "@/utils/format";

type Props = { params: Promise<{ slug: string }> };
const SITUATION = { open: "Inscrições abertas", expected: "Previsto", closed: "Inscrições encerradas" };

async function read({ params }: Props) {
  const { slug } = await params;
  const id = idFromSlug(slug);
  const item = (id && (await getPublicConcurso(id))) || notFound();
  if (`${item.id}-${item.slug}` !== slug) permanentRedirect(concursoPath(item));
  return item;
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const item = await read(props);
  const facts = [item.headline, item.banca_name && `banca ${item.banca_name}`, item.deadline && `inscrições até ${formatDay(item.deadline)}`].filter(Boolean).join(", ");
  return pageMetadata({ title: item.title, description: `${item.title}${facts && `: ${facts}`}.${item.syllabi.length ? " Veja o conteúdo programático organizado por assunto." : ""}`.slice(0, 300), path: concursoPath(item), index: item.indexable });
}

export default async function PublicConcursoPage(props: Props) {
  const item = await read(props);
  const facts = [
    ["Órgão", item.organization], ["Banca", item.banca_name], ["Local", [item.state, item.region].filter(Boolean).join(" / ")], ["Vagas", item.vacancies],
    ["Salário de até", item.max_salary?.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })],
    [item.status === "closed" ? "Inscrições encerradas em" : "Inscrições até", item.deadline && formatDay(item.deadline)],
    ["Cargos", item.roles.join(", ")], ["Escolaridade", item.levels.join(", ")],
  ].filter(([, value]) => value);
  return (
    <PublicPage crumbs={[{ label: "Início", href: "/" }, { label: "Concursos abertos", href: "/concursos-abertos" }, { label: item.organization || item.title, href: concursoPath(item) }]}>
      <article className={`${cardClass} space-y-5`}>
        <div className="flex items-start gap-4">
          <BancaLogo src={item.banca_logo} size="lg" />
          <div className="min-w-0"><p className="text-sm font-semibold text-blue-700 dark:text-blue-300">{SITUATION[item.status]}</p><h1 className="mt-1 break-words text-2xl font-extrabold tracking-tight">{item.title}</h1></div>
        </div>
        <dl className="grid gap-4 text-sm sm:grid-cols-2">{facts.map(([label, value]) => <div key={label}><dt className="text-slate-600 dark:text-slate-300">{label}</dt><dd className="mt-0.5 font-semibold">{value}</dd></div>)}</dl>
        {item.description && <div className="break-words leading-7" dangerouslySetInnerHTML={{ __html: item.description }} />}
        {(item.official_url || item.source_url) && <p className="text-sm"><a href={item.official_url || item.source_url} target="_blank" rel="noopener noreferrer nofollow" className={linkClass}>{item.official_url ? "Página oficial do concurso" : "Fonte da informação"}</a></p>}
      </article>
      {item.syllabi.map((syllabus) => (
        <section key={syllabus.id} className={`${cardClass} space-y-5`}>
          <h2 className="text-xl font-bold">Conteúdo programático: {syllabus.role}</h2>
          {syllabus.disciplines.map((discipline) => (
            <div key={discipline.name}><h3 className="font-semibold">{discipline.name}</h3><ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-slate-700 dark:text-slate-200">{discipline.items.map((name, index) => <li key={index}>{name}</li>)}</ul></div>
          ))}
        </section>
      ))}
      {item.xray && <p className={cardClass}><Link href={`/raio-x/${item.xray}`} className={linkClass}>Raio-X da banca {item.banca_name}: veja o que mais cai nas provas</Link></p>}
      <SignupCard
        title={item.syllabi.length ? "Estude por este edital" : "Prepare-se para este concurso"}
        text={item.syllabi.length ? "Com a conta grátis, você pratica com questões de cada assunto do edital e recebe tarefas todos os dias." : "Com a conta grátis, você resolve questões de concursos e recebe um aviso no celular antes do fim das inscrições."}
        next={`/concursos/${item.id}`} action="Criar conta grátis" />
    </PublicPage>
  );
}
