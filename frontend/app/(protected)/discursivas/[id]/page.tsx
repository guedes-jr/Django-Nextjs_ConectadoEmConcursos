"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { EstimateNotice } from "@/components/studies/EstimateNotice";
import { deleteEssay, type Essay, essayError, getEssay, retryEssay } from "@/lib/essays";

const card = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:p-6";
const muted = "text-sm text-slate-600 dark:text-slate-300";
const secondary = "inline-flex min-h-11 items-center rounded-xl border border-slate-300 px-5 text-sm font-semibold hover:bg-slate-100 disabled:opacity-60 dark:border-slate-600 dark:hover:bg-slate-800";

export default function EssayPage() {
  const id = Number(useParams<{ id: string }>().id);
  const router = useRouter();
  const [essay, setEssay] = useState<Essay | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => getEssay(id).then((item) => { setEssay(item); setError(null); }).catch((reason) => setError(essayError(reason))), [id]);
  useEffect(() => { void load(); }, [load]);
  const waiting = essay?.status === "processing";
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => void load(), 4000);
    return () => window.clearInterval(timer);
  }, [waiting, load]);

  async function act(action: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await action(); } catch (reason) { setError(essayError(reason)); } finally { setBusy(false); }
  }

  const result = essay?.status === "done" ? essay.result : null;
  return (
    <main className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-6 sm:py-9">
        <Link href="/discursivas" className="inline-flex min-h-11 items-center text-sm font-semibold text-blue-700 underline dark:text-blue-300">Voltar para Discursivas</Link>
        {error && <p role="alert" className="rounded-2xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-900 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-100">{error}</p>}
        {!essay && !error && <p role="status" className={muted}>Carregando…</p>}
        {waiting && <section role="status" className={card}><h1 className="text-2xl font-extrabold">Corrigindo seu texto…</h1><p className={`mt-2 ${muted}`}>Costuma levar até dois minutos. Você pode sair desta página: o resultado fica em Discursivas.</p></section>}
        {essay?.status === "failed" && (
          <section className={card}>
            <h1 className="text-2xl font-extrabold">Não foi possível corrigir</h1>
            <p className={`mt-2 ${muted}`}>O serviço de IA não respondeu como esperado. Seu texto está guardado e nenhuma correção foi descontada.</p>
            {essay.can_retry && <button type="button" disabled={busy} onClick={() => void act(async () => setEssay(await retryEssay(id)))} className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-blue-600 px-5 text-sm font-bold !text-white hover:bg-blue-700 disabled:opacity-60">Tentar de novo</button>}
          </section>
        )}

        {essay && result && (
          <>
            <section className={card}>
              <h1 className="text-lg font-bold">Nota estimada</h1>
              <p className="mt-1"><span className="text-5xl font-extrabold">{essay.score}</span><span className="text-xl font-semibold text-slate-600 dark:text-slate-300"> de 100</span></p>
              {result.summary && <p className="mt-3 break-words leading-7">{result.summary}</p>}
            </section>
            <EstimateNotice />
            <section className={card}>
              <h2 className="text-xl font-bold">Nota por critério</h2>
              <ul className="mt-4 space-y-5">{result.criteria.map((item) => (
                <li key={item.id}>
                  <div className="flex items-baseline justify-between gap-3"><span className="font-semibold">{item.name}</span><span className="shrink-0 font-semibold tabular-nums">{item.score} de {item.max}</span></div>
                  <div aria-hidden="true" className="mt-2 h-2 rounded-r bg-slate-200 dark:bg-slate-700"><div className="h-full rounded-r bg-blue-600 dark:bg-blue-500" style={{ width: `${(100 * item.score) / item.max}%` }} /></div>
                  {item.comment && <p className="mt-2 break-words text-sm leading-6 text-slate-700 dark:text-slate-200">{item.comment}</p>}
                </li>
              ))}</ul>
            </section>
            {result.improvements.length > 0 && (
              <section className={card}>
                <h2 className="text-xl font-bold">O que melhorar</h2>
                <ol className="mt-4 space-y-5">{result.improvements.map((item, index) => (
                  <li key={index} className="space-y-2 border-l-4 border-blue-500 pl-4">
                    <p className="break-words italic">“{item.excerpt}”</p>
                    <p className="break-words text-sm leading-6"><strong>Problema:</strong> {item.problem}</p>
                    {item.suggestion && <p className="break-words text-sm leading-6"><strong>Sugestão:</strong> {item.suggestion}</p>}
                  </li>
                ))}</ol>
              </section>
            )}
            {result.strengths.length > 0 && <section className={card}><h2 className="text-xl font-bold">Pontos fortes</h2><ul className="mt-3 list-disc space-y-2 pl-5 leading-7">{result.strengths.map((item, index) => <li key={index} className="break-words">{item}</li>)}</ul></section>}
          </>
        )}

        {essay && (
          <section className={card}>
            <h2 className="text-xl font-bold">Seu texto</h2>
            <p className={`mt-1 ${muted}`}>{essay.kind_label} · {essay.words} palavras</p>
            <p className="mt-4 whitespace-pre-line break-words text-sm leading-6"><strong>Enunciado:</strong> {essay.prompt}</p>
            <p className="mt-4 whitespace-pre-line break-words leading-7">{essay.text}</p>
            <button type="button" disabled={busy} onClick={() => { if (window.confirm("Excluir este texto e a correção? A correção usada não volta.")) void act(async () => { await deleteEssay(id); router.push("/discursivas"); }); }} className={`${secondary} mt-5`}>Excluir</button>
          </section>
        )}
      </div>
    </main>
  );
}
