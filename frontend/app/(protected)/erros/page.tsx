"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2 } from "lucide-react";

import { getMistakes, type Mistakes } from "@/lib/questions";

const redoHref = (discipline?: string, topic?: string) =>
  `/questions?${new URLSearchParams({ progress: "mistakes", ...(discipline && { discipline }), ...(topic && { topic }) })}`;
const count = (total: number) => `${total} ${total === 1 ? "questão" : "questões"}`;
const card = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:p-6";
const muted = "text-sm text-slate-600 dark:text-slate-300";
const primary = "inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-bold !text-white hover:bg-blue-700";

export default function MistakesPage() {
  const [data, setData] = useState<Mistakes | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    getMistakes().then((result) => { if (active) setData(result); }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);

  const empty = data && data.redo === 0;
  return (
    <main className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
     <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-6 sm:py-9">
      <header>
        <h1 className="text-3xl font-extrabold tracking-tight">Caderno de erros</h1>
        <p className={`mt-2 ${muted}`}>As questões que você errou entram aqui sozinhas. Cada uma sai depois que você acertar em dois dias diferentes.</p>
      </header>

      {!data && !failed && <p role="status" className={muted}>Carregando seus erros…</p>}
      {failed && <p role="alert" className={card}>Não foi possível carregar o caderno. Atualize a página para tentar de novo.</p>}

      {data && (
        <dl className="grid gap-3 sm:grid-cols-3">
          {[["Para refazer", data.redo, "Você errou e ainda não fixou"], ["Voltam amanhã", data.waiting, "Acertou hoje; falta confirmar em outro dia"], ["Aprendidas", data.learned, "Acertou em dois dias diferentes"]].map(([label, value, hint]) => (
            <div key={label} className={card}>
              <dt className="text-sm font-semibold">{label}</dt>
              <dd className="mt-1"><span className="text-3xl font-extrabold">{value}</span><span className={`mt-1 block ${muted}`}>{hint}</span></dd>
            </div>
          ))}
        </dl>
      )}

      {empty && (
        <section className={`${card} flex flex-wrap items-center gap-4`}>
          <CheckCircle2 className="shrink-0 text-emerald-600 dark:text-emerald-400" size={28} aria-hidden="true" />
          <p className="min-w-0 flex-1">{data.waiting > 0 ? "Nada para refazer agora. As questões que você acertou hoje voltam amanhã." : data.learned > 0 ? "Você não tem erros pendentes. Bom trabalho!" : "Seu caderno está vazio. Resolva questões e os erros aparecem aqui."}</p>
          <Link href="/questions" className={primary}>Resolver questões</Link>
        </section>
      )}

      {data && data.redo > 0 && (
        <>
          <Link href={redoHref()} className={primary}>{data.redo === 1 ? "Refazer 1 questão" : `Refazer todas (${data.redo})`} <ArrowRight size={17} aria-hidden="true" /></Link>
          <section aria-labelledby="by-subject" className="space-y-3">
            <h2 id="by-subject" className="text-xl font-bold">Por disciplina e assunto</h2>
            {data.disciplines.map((discipline) => (
              <article key={discipline.name} className={card}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0"><h3 className="break-words font-bold">{discipline.name}</h3><p className={muted}>{count(discipline.total)}</p></div>
                  <Link href={redoHref(discipline.name)} aria-label={`Refazer ${discipline.name}`} className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-blue-700 hover:underline dark:text-blue-300">Refazer <ArrowRight size={16} aria-hidden="true" /></Link>
                </div>
                {discipline.topics.length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {discipline.topics.map((topic) => (
                      <li key={topic.name}><Link href={redoHref(discipline.name, topic.name)} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-slate-100 px-3 text-sm hover:bg-blue-100 dark:bg-slate-800 dark:hover:bg-slate-700">{topic.name} <strong>{topic.total}</strong></Link></li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
          </section>
        </>
      )}
     </div>
    </main>
  );
}
