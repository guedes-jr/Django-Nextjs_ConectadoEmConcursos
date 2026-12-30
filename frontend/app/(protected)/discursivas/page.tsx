"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { EstimateNotice } from "@/components/studies/EstimateNotice";
import { essayError, type EssayOverview, getEssays, sendEssay } from "@/lib/essays";
import { formatDay } from "@/utils/format";

const card = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:p-6";
const muted = "text-sm text-slate-600 dark:text-slate-300";
const field = "mt-2 w-full rounded-xl border border-slate-300 bg-white p-3 text-base leading-7 text-slate-900 dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100";
const primary = "inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-600 px-5 text-sm font-bold !text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60";
const DRAFT = "essay-draft";
const EMPTY = { kind: "redacao", prompt: "", reference: "", text: "" };
// Temas nossos, para quem não tem uma prova à mão.
const THEMES = [
  "Os desafios da mobilidade urbana nas cidades brasileiras", "A inteligência artificial no serviço público: ganhos e riscos",
  "O papel do servidor público na confiança do cidadão no Estado", "Saúde mental no ambiente de trabalho",
  "O combate à desinformação e a liberdade de expressão", "O acesso à água e ao saneamento básico como direito",
  "A educação como caminho para reduzir desigualdades", "Segurança pública e participação da comunidade",
].map((theme) => `Redija um texto dissertativo-argumentativo sobre o seguinte tema: ${theme}. Apresente argumentos e proponha medidas.`);

export default function EssaysPage() {
  const router = useRouter();
  const [data, setData] = useState<EssayOverview | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try { const saved = JSON.parse(localStorage.getItem(DRAFT) ?? "null"); if (saved) setForm({ ...EMPTY, ...saved }); } catch { /* Rascunho inválido: começa vazio. */ }
    getEssays().then(setData).catch((reason) => setError(essayError(reason)));
  }, []);
  const change = (values: Partial<typeof EMPTY>) => setForm((current) => {
    const next = { ...current, ...values };
    try { localStorage.setItem(DRAFT, JSON.stringify(next)); } catch { /* Sem espaço: continua sem salvar. */ }
    return next;
  });
  async function submit() {
    setBusy(true); setError(null);
    try {
      const essay = await sendEssay(form);
      localStorage.removeItem(DRAFT);
      router.push(`/discursivas/${essay.id}`);
    } catch (reason) { setError(essayError(reason)); setBusy(false); }
  }

  const words = form.text.trim() ? form.text.trim().split(/\s+/).length : 0;
  const kind = data?.kinds.find((item) => item.id === form.kind);
  const credits = data?.credits;
  return (
    <main className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-6 sm:py-9">
        <header>
          <h1 className="text-3xl font-extrabold tracking-tight">Discursivas</h1>
          <p className={`mt-2 ${muted}`}>Escreva sua redação ou resposta e receba uma nota estimada por critério, com sugestões de melhoria.</p>
        </header>
        <EstimateNotice />
        {error && <p role="alert" className="rounded-2xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-900 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-100">{error}</p>}
        {!data && !error && <p role="status" className={muted}>Carregando…</p>}

        {credits && credits.limit === 0 && (
          <section className={card}>
            <h2 className="text-xl font-bold">Correção disponível no plano Avançado</h2>
            <p className={`mt-2 ${muted}`}>O plano inclui correções todos os meses. Suas correções anteriores continuam disponíveis abaixo.</p>
            <Link href="/plans" className={`${primary} mt-4`}>Ver planos</Link>
          </section>
        )}
        {credits && credits.limit > 0 && (
          <form className={`${card} space-y-5`} onSubmit={(event) => { event.preventDefault(); void submit(); }}>
            <p role="status" className="text-sm font-semibold">{credits.left} de {credits.limit} {credits.limit === 1 ? "correção disponível" : "correções disponíveis"} neste mês · renova em {formatDay(credits.renews_on)}</p>
            <fieldset>
              <legend className="font-semibold">Tipo de prova</legend>
              <div className="mt-2 flex flex-wrap gap-4">{data.kinds.map((item) => <label key={item.id} className="flex min-h-11 items-center gap-2"><input type="radio" name="kind" className="h-5 w-5" checked={form.kind === item.id} onChange={() => change({ kind: item.id })} />{item.label}</label>)}</div>
              {kind && <p className={muted}>Critérios: {kind.criteria.map((item) => `${item.name} (${item.max})`).join(" · ")}</p>}
            </fieldset>
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2"><label htmlFor="essay-prompt" className="font-semibold">Enunciado</label>
                {form.kind === "redacao" && <button type="button" onClick={() => { if (!form.prompt.trim() || THEMES.includes(form.prompt)) change({ prompt: THEMES[(THEMES.indexOf(form.prompt) + 1) % THEMES.length] }); }} disabled={Boolean(form.prompt.trim()) && !THEMES.includes(form.prompt)} className="min-h-11 text-sm font-semibold text-blue-700 underline disabled:opacity-50 dark:text-blue-300">Sugerir um tema</button>}</div>
              <textarea id="essay-prompt" rows={4} required minLength={data.limits.prompt[0]} maxLength={data.limits.prompt[1]} value={form.prompt} onChange={(event) => change({ prompt: event.target.value })} className={field} placeholder="Cole aqui o que a prova pede" />
            </div>
            <div>
              <label htmlFor="essay-text" className="font-semibold">Seu texto</label>
              <textarea id="essay-text" rows={14} required minLength={data.limits.text[0]} maxLength={data.limits.text[1]} value={form.text} onChange={(event) => change({ text: event.target.value })} aria-describedby="essay-count" className={field} />
              <p id="essay-count" className={muted}>{words} {words === 1 ? "palavra" : "palavras"} · mínimo de {data.limits.text[0]} caracteres ({form.text.length} até agora). O rascunho fica salvo neste navegador.</p>
            </div>
            <details>
              <summary className="cursor-pointer font-semibold">Tenho o padrão de resposta da banca (opcional)</summary>
              <label htmlFor="essay-reference" className={`mt-2 block ${muted}`}>Com ele, a correção compara sua resposta com o que a banca esperava.</label>
              <textarea id="essay-reference" rows={5} maxLength={data.limits.reference[1]} value={form.reference} onChange={(event) => change({ reference: event.target.value })} className={field} />
            </details>
            <p className={muted}>Ao enviar, o enunciado e o seu texto são processados por um serviço externo de inteligência artificial, sem o seu nome ou e-mail. Não escreva dados pessoais. <Link href="/privacidade" className="underline">Política de privacidade</Link></p>
            {!data.available && <p className="text-sm font-semibold">A correção está indisponível no momento. Seu rascunho continua salvo.</p>}
            <button disabled={busy || !data.available || !credits.left} className={primary}>{busy ? "Enviando…" : credits.left ? "Enviar para correção" : "Sem correções neste mês"}</button>
          </form>
        )}

        {data && data.results.length > 0 && (
          <section aria-labelledby="essay-history" className="space-y-3">
            <h2 id="essay-history" className="text-xl font-bold">Minhas correções</h2>
            <ul className="space-y-3">{data.results.map((item) => (
              <li key={item.id}><Link href={`/discursivas/${item.id}`} className={`${card} flex items-center justify-between gap-4 hover:!border-blue-500`}>
                <span className="min-w-0"><span className="block break-words font-semibold">{item.excerpt}</span><span className={muted}>{item.kind_label} · {formatDay(item.created_at.slice(0, 10))}</span></span>
                <span className="shrink-0 text-right text-sm font-semibold">{item.status === "done" ? <><span className="block text-xl font-extrabold">{item.score}/100</span>estimada</> : item.status === "processing" ? "Em correção" : "Não corrigida"}</span>
              </Link></li>
            ))}</ul>
          </section>
        )}
      </div>
    </main>
  );
}
