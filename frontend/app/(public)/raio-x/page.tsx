import Link from "next/link";

import { BancaLogo } from "@/components/BancaLogo";
import { cardClass, PublicPage, SignupCard } from "@/components/public/PublicPage";
import { getXrayList, pageMetadata, plural, yearsLabel } from "@/lib/public";

export async function generateMetadata() {
  const data = await getXrayList();
  return pageMetadata({
    title: "Raio-X das bancas: o que mais cai em cada uma", path: "/raio-x", index: Boolean(data?.results.some((item) => item.exams > 1)),
    description: "Veja as disciplinas e os assuntos que mais caem nas provas de cada banca de concurso, por cargo, com base em provas reais.",
  });
}

export default async function XrayListPage() {
  const data = await getXrayList();
  return (
    <PublicPage crumbs={[{ label: "Início", href: "/" }, { label: "Raio-X das bancas", href: "/raio-x" }]}>
      <header>
        <h1 className="text-3xl font-extrabold tracking-tight">Raio-X das bancas</h1>
        <p className="mt-3 leading-7 text-slate-600 dark:text-slate-300">Veja quais disciplinas e assuntos mais caem nas provas de cada banca. Contamos as questões das provas reais do nosso banco.</p>
      </header>
      {data?.results.length ? (
        <ul className="grid gap-3 sm:grid-cols-2">
          {data.results.map((item) => (
            <li key={item.slug}>
              <Link href={`/raio-x/${item.slug}`} className={`${cardClass} flex h-full items-center gap-4 hover:!border-blue-500`}>
                <BancaLogo src={item.logo} />
                <span className="min-w-0"><span className="block font-semibold">{item.name}</span><span className="block text-sm text-slate-600 dark:text-slate-300">{plural(item.exams, "prova", "provas")} · {plural(item.questions, "questão", "questões")} · {yearsLabel(item.years)}</span></span>
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className={cardClass}>Ainda não há provas suficientes para montar o Raio-X.</p>}
      <SignupCard title="Treine o que mais cai" text="Com a conta grátis, você responde às questões da banca, confere a explicação e revisa o que errou." next="/questions" action="Criar conta grátis" />
    </PublicPage>
  );
}
