"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { isAxiosError } from "axios";
import { clearStudyTarget, getSyllabus, practiceHref, setStudyTarget, setTheory, type SyllabusDetail, type SyllabusItem, type SyllabusStatus } from "@/lib/studies";

const STATUS: Record<SyllabusStatus, { label: string; className: string }> = {
  mastered: { label: "Dominado", className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" },
  reinforce: { label: "Reforçar", className: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" },
  in_progress: { label: "Em andamento", className: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200" },
  not_started: { label: "Não iniciado", className: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300" },
};
const card = "rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100";

function message(error: unknown, fallback: string) {
  const data = isAxiosError(error) ? error.response?.data : null;
  const first = data && typeof data === "object" ? Object.values(data)[0] : null;
  return typeof first === "string" ? first : fallback;
}

function Practice({ item }: { item: SyllabusItem }) {
  const topics = item.topics.filter((topic) => topic.questions > 0);
  if (!topics.length) return <span className="text-xs text-slate-500 dark:text-slate-400">Sem questões ainda</span>;
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1">
      {topics.map((topic) => (
        <Link key={`${topic.discipline}-${topic.name}`} href={practiceHref(topic.discipline, topic.name)} aria-label={`Praticar ${topic.name}`} className="inline-flex min-h-9 items-center text-sm font-semibold text-blue-600 underline underline-offset-2 dark:text-blue-400">
          {topics.length > 1 ? topic.name : "Praticar"} ({topic.questions})
        </Link>
      ))}
    </span>
  );
}

export default function SyllabusPage() {
  const { id, syllabus: syllabusId } = useParams<{ id: string; syllabus: string }>();
  const [data, setData] = useState<SyllabusDetail | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [examDate, setExamDate] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await getSyllabus(Number(syllabusId));
      setData(result);
      setExamDate(result.target?.exam_date ?? "");
      setError("");
    } catch { setError("Não foi possível carregar este edital. Ele pode estar indisponível."); }
  }, [syllabusId]);
  useEffect(() => { void load(); }, [load]);

  const groups = useMemo(() => {
    const result = new Map<string, SyllabusItem[]>();
    data?.items.forEach((item) => result.set(item.discipline, [...(result.get(item.discipline) ?? []), item]));
    return [...result];
  }, [data]);

  async function choose(event: FormEvent) {
    event.preventDefault();
    setSaving(true); setNotice("");
    try {
      const target = await setStudyTarget(Number(syllabusId), examDate || null);
      setData((current) => current && { ...current, target });
      setNotice("Pronto! As tarefas do Painel agora seguem este edital.");
    } catch (reason) { setNotice(message(reason, "Não foi possível salvar. Tente novamente.")); }
    finally { setSaving(false); }
  }

  async function stop() {
    setSaving(true); setNotice("");
    try {
      await clearStudyTarget();
      setData((current) => current && { ...current, target: null });
      setNotice("Você deixou de seguir este edital. Seu progresso foi mantido.");
    } catch { setNotice("Não foi possível salvar. Tente novamente."); }
    finally { setSaving(false); }
  }

  async function markTheory(item: SyllabusItem, done: boolean) {
    const apply = (value: boolean) => setData((current) => current && { ...current, items: current.items.map((row) => row.id !== item.id ? row : {
      ...row, theory_done: value, status: row.answered ? row.status : value ? "in_progress" : "not_started",
    }) });
    apply(done); setNotice("");
    try { await setTheory(item.id, done); }
    catch (reason) { apply(!done); setNotice(message(reason, "Não foi possível marcar a teoria.")); }
  }

  const mastered = data?.items.filter((item) => item.status === "mastered").length ?? 0;
  const percent = data?.items.length ? Math.round((mastered / data.items.length) * 100) : 0;

  return (
    <main className="min-h-screen bg-slate-50 p-4 py-8 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto max-w-5xl space-y-6">
        <Link href={`/concursos/${id}`} className="mb-4 inline-block text-sm text-blue-600 underline dark:text-blue-400">Voltar para o concurso</Link>
        {error && <p role="alert">{error} <button type="button" className="underline" onClick={() => void load()}>Tentar novamente</button></p>}
        {!data && !error && <p role="status">Carregando edital…</p>}
        {data && <>
          <header className={`${card} space-y-4`}>
            <div>
              <p className="text-sm font-semibold text-blue-600 dark:text-blue-400">Edital verticalizado</p>
              <h1 className="mt-1 text-2xl font-bold">{data.concurso.title}</h1>
              <p className="mt-1 text-slate-600 dark:text-slate-300">{data.role}</p>
            </div>
            {data.progress_enabled ? (
              <div>
                <div className="flex justify-between text-sm"><span>{mastered} de {data.items.length} assuntos dominados</span><span className="font-semibold">{percent}%</span></div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="progressbar" aria-label="Assuntos dominados" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}><div className="h-full rounded-full bg-emerald-600" style={{ width: `${percent}%` }} /></div>
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Dominado: 10 questões ou mais com 80% de acerto. Reforçar: 5 ou mais com menos de 60%. Vale sua última resposta em cada questão.</p>
              </div>
            ) : (
              <p className="rounded-xl bg-blue-50 p-4 text-sm text-blue-900 dark:bg-blue-950 dark:text-blue-100">Acompanhe teoria, questões e acertos em cada assunto com um plano pago. <Link href="/plans" className="font-semibold underline">Ver planos</Link></p>
            )}
            <form onSubmit={choose} className="flex flex-wrap items-end gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
              <label className="text-sm font-medium">Data da prova (opcional)<input type="date" value={examDate} onChange={(event) => setExamDate(event.target.value)} className="mt-1 block h-11 rounded-lg border border-slate-300 bg-white px-3 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:[color-scheme:dark]" /></label>
              <button type="submit" disabled={saving} className="min-h-11 rounded-lg bg-blue-600 px-5 font-semibold text-white hover:bg-blue-700 disabled:opacity-60">{data.target ? "Salvar data" : "Estudar por este edital"}</button>
              {data.target && <button type="button" disabled={saving} onClick={() => void stop()} className="min-h-11 px-2 text-sm underline disabled:opacity-60">Deixar de seguir</button>}
            </form>
            {notice && <p role="status" className="text-sm font-medium text-blue-800 dark:text-blue-200">{notice}</p>}
          </header>

          {groups.map(([discipline, items]) => (
            <section key={discipline} aria-label={discipline} className={card}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-bold">{discipline}</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">{data.progress_enabled ? `${items.filter((item) => item.status === "mastered").length} de ${items.length} dominados` : `${items.length} ${items.length === 1 ? "assunto" : "assuntos"}`}</p>
              </div>
              <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                    <p className="min-w-0 flex-1 basis-60 break-words text-sm font-medium">{item.name}</p>
                    {item.status && <>
                      <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(item.theory_done)} onChange={(event) => void markTheory(item, event.target.checked)} aria-label={`Teoria estudada: ${item.name}`} className="h-4 w-4 accent-blue-600" /> Teoria</label>
                      <span className="w-32 text-sm tabular-nums text-slate-600 dark:text-slate-300">{item.answered ? `${item.answered} ${item.answered === 1 ? "questão" : "questões"} · ${item.accuracy}%` : "0 questões"}</span>
                      <span className={`w-28 rounded-full px-2.5 py-1 text-center text-xs font-semibold ${STATUS[item.status].className}`}>{STATUS[item.status].label}</span>
                    </>}
                    <span className="sm:w-36"><Practice item={item} /></span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>}
      </div>
    </main>
  );
}
