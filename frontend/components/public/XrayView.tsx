import Link from "next/link";
import { notFound } from "next/navigation";

import { BancaLogo } from "@/components/BancaLogo";
import { cardClass, linkClass, PublicPage, SignupCard } from "@/components/public/PublicPage";
import { getXray, pageMetadata, plural, type Xray, yearsLabel } from "@/lib/public";

export async function readXray(banca: string, role = "") { return (await getXray(banca, role)) || notFound(); }

const pathOf = (data: Xray) => `/raio-x/${data.slug}${data.role ? `/${data.role.slug}` : ""}`;
const percent = (value: number) => `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;

export function xrayMetadata(data: Xray) {
  const top = data.disciplines.slice(0, 3).map((item) => item.name).join(", ");
  return pageMetadata({
    title: `O que mais cai nas provas ${data.role ? `de ${data.role.name} da ` : "da banca "}${data.name}`, path: pathOf(data), index: data.indexable,
    description: `Disciplinas e assuntos que mais caem: ${top}. Levantamento em ${plural(data.questions, "questão", "questões")} de ${plural(data.exams.length, "prova", "provas")} (${yearsLabel(data.years)}).`,
  });
}

/** Barra de uma cor só; o valor fica sempre escrito ao lado, então ela é decorativa para leitores de tela. */
function Bar({ value, max }: { value: number; max: number }) {
  return <div aria-hidden="true" className="mt-2 h-2"><div className="h-full rounded-r bg-blue-600 dark:bg-blue-500" style={{ width: `${Math.max(1, (100 * value) / max)}%` }} /></div>;
}

export function XrayView({ data }: { data: Xray }) {
  const { disciplines, exams, role } = data;
  const several = exams.length > 1;
  const withTopics = disciplines.filter((item) => item.topics.length > 0);
  const crumbs = [{ label: "Início", href: "/" }, { label: "Raio-X das bancas", href: "/raio-x" }, { label: data.name, href: `/raio-x/${data.slug}` }];
  if (role) crumbs.push({ label: role.name, href: pathOf(data) });
  const practice = (discipline: string) => `/questions?${new URLSearchParams({ discipline, banca: data.filter })}`;
  // Provas só contadas não têm questões para treinar.
  const trainable = disciplines.find((item) => item.stored > 0);
  return (
    <PublicPage crumbs={crumbs}>
      <header className="flex items-start gap-4">
        <BancaLogo src={data.logo} size="lg" />
        <div className="min-w-0">
          <h1 className="break-words text-3xl font-extrabold tracking-tight">O que mais cai: {data.name}{role && ` — ${role.name}`}</h1>
          <p className="mt-3 leading-7 text-slate-600 dark:text-slate-300">Contamos {plural(data.questions, "questão", "questões")} de {plural(exams.length, "prova", "provas")} ({yearsLabel(data.years)}).</p>
        </div>
      </header>
      {!several && <p className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm leading-6 text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">Este levantamento tem uma única prova. Ele mostra como ela foi, mas não indica uma tendência da banca.</p>}

      {data.roles.length > 0 && (
        <nav aria-label="Escolha o cargo" className="flex flex-wrap gap-2 text-sm">
          {[{ slug: "", name: "Todos os cargos", exams: 0 }, ...data.roles].map((item) => {
            const active = item.slug === (role?.slug ?? "");
            return <Link key={item.slug} href={`/raio-x/${data.slug}${item.slug && `/${item.slug}`}`} aria-current={active ? "page" : undefined} className={`inline-flex min-h-11 items-center rounded-lg border px-4 font-semibold ${active ? "border-blue-700! bg-blue-700! text-white!" : "border-slate-300 bg-white hover:border-blue-500 dark:border-slate-700 dark:bg-slate-900"}`}>{item.name}{item.exams > 0 && ` (${item.exams})`}</Link>;
          })}
        </nav>
      )}

      <section className={cardClass}>
        <h2 className="text-xl font-bold">Disciplinas com mais questões</h2>
        <ol className="mt-5 space-y-5">
          {disciplines.map((item) => (
            <li key={item.name}>
              <div className="flex items-baseline justify-between gap-3"><span className="min-w-0 break-words font-semibold">{item.name}</span><span className="shrink-0 font-semibold tabular-nums">{percent(item.percent)}</span></div>
              <Bar value={item.count} max={disciplines[0].count} />
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">{plural(item.count, "questão", "questões")}{several && ` · em ${item.exams} de ${exams.length} provas`}</p>
            </li>
          ))}
        </ol>
        {data.others > 0 && <p className="mt-5 text-sm text-slate-600 dark:text-slate-300">Outras disciplinas somam {plural(data.others, "questão", "questões")}.</p>}
      </section>

      {withTopics.map((item) => (
        <section key={item.name} className={cardClass}>
          <h2 className="text-xl font-bold">Assuntos de {item.name} que mais caem</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Entre {plural(item.classified, "questão classificada", "questões classificadas")} por assunto. A classificação é nossa, não da banca.</p>
          <ol className="mt-5 space-y-4">
            {item.topics.map((topic) => (
              <li key={topic.name}>
                <div className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0 break-words font-semibold">{topic.name}</span><span className="shrink-0 tabular-nums">{plural(topic.count, "questão", "questões")} · {percent(topic.percent)}</span></div>
                <Bar value={topic.count} max={item.topics[0].count} />
              </li>
            ))}
          </ol>
          <p className="mt-5 text-sm"><a href={practice(item.name)} rel="nofollow" className={linkClass}>Treinar {item.name} da banca {data.name}</a></p>
        </section>
      ))}

      {trainable
        ? <SignupCard title={`Treine para a ${data.name}`} text="Com a conta grátis, você responde às questões desta banca, confere a explicação e revisa o que errou." next={practice(trainable.name)} action="Criar conta grátis" />
        : <SignupCard title={`Treine ${disciplines[0].name}`} text="Com a conta grátis, você pratica a disciplina com questões de outras bancas, confere a explicação e revisa o que errou." next={`/questions?${new URLSearchParams({ discipline: disciplines[0].name })}`} action="Criar conta grátis" />}

      <section className={cardClass}>
        <h2 className="text-xl font-bold">Provas analisadas</h2>
        <ul className="mt-4 space-y-3 text-sm leading-6">
          {exams.map((exam, index) => <li key={index}><span className="break-words font-semibold">{exam.title}</span><br /><span className="text-slate-600 dark:text-slate-300">{[exam.role, exam.year, plural(exam.questions, "questão", "questões")].filter(Boolean).join(" · ")}</span>{exam.source_url && <> · <a href={exam.source_url} target="_blank" rel="noopener noreferrer nofollow" className={linkClass}>Ver no site oficial</a></>}</li>)}
        </ul>
        <p className="mt-4 text-sm leading-6 text-slate-600 dark:text-slate-300">Entram só provas com pelo menos 30 questões contadas. Nas provas com link oficial, contamos as disciplinas sem reproduzir as questões. Questões anuladas ou ainda não cadastradas podem faltar. O próximo edital sempre vale mais que o histórico.</p>
      </section>
    </PublicPage>
  );
}
