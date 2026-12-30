"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, BookOpen, CalendarCheck, CheckCircle2, Play, RotateCcw, Sparkles, Target } from "lucide-react";
import { startDay } from "@/lib/day";
import { getToday, practiceHref, type Today, type TodayTask } from "@/lib/studies";

const plural = (total: number, one: string, many: string) => `${total} ${total === 1 ? one : many}`;
const BLOCKS = { theory: "Teoria", questions: "Questões", review: "Revisão" } as const;
const ICONS = { review: RotateCcw, plan: CalendarCheck, weak: Target, new_topic: BookOpen, start: Sparkles };

function describe(task: TodayTask): { title: string; reason: string; href: string } {
  const subject = task.topic ?? task.discipline ?? "";
  switch (task.kind) {
    case "review":
      return {
        title: `Revisar ${plural(task.questions ?? 0, "questão", "questões")}`,
        reason: task.total! > task.questions! ? `Você tem ${task.total} revisões vencidas; comece por estas.` : "Chegou a hora de rever para não esquecer.",
        href: "/questions?progress=review",
      };
    case "plan":
      return {
        title: `${BLOCKS[task.block_kind!]} de ${task.discipline}`,
        reason: "Está no seu cronograma de hoje.",
        href: `/study/plan/${task.plan}`,
      };
    case "weak":
      return {
        title: `Reforçar ${subject}`,
        reason: `Você acertou ${task.accuracy}% ${task.topic ? "neste assunto" : "nos últimos 30 dias"}. Resolva ${task.questions} questões.`,
        href: practiceHref(task.discipline, task.topic),
      };
    case "new_topic":
      return { title: `Começar ${subject}`, reason: "Próximo assunto do seu edital ainda não iniciado.", href: practiceHref(task.discipline, task.topic) };
    case "start":
      return { title: "Resolver 10 questões", reason: "Um bom começo: seus resultados vão orientar as próximas tarefas.", href: "/questions" };
  }
}

export function TodayCard() {
  const [today, setToday] = useState<Today | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    getToday().then((data) => { if (active) setToday(data); }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);

  return (
    <section aria-labelledby="today-title" className="dashboard-panel rounded-2xl border p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="dashboard-eyebrow">Plano do dia</p>
          <h2 id="today-title" className="dashboard-heading mt-1 text-xl font-bold sm:text-2xl">O que estudar hoje</h2>
          {today && today.tasks.length > 0 && <p className="dashboard-muted mt-1 text-sm">{plural(today.tasks.length, "tarefa", "tarefas")} · cerca de {today.planned_minutes} min</p>}
        </div>
        {today?.target && (
          <Link href={`/concursos/${today.target.concurso}/edital/${today.target.syllabus}`} className="dashboard-quick-link max-w-full rounded-xl border px-4 py-2 text-sm">
            <span className="block truncate font-semibold">{today.target.title}</span>
            <span className="dashboard-muted block text-xs">{today.target.role}{today.target.days_left !== null && ` · ${today.target.days_left === 0 ? "a prova é hoje" : `${today.target.days_left === 1 ? "falta" : "faltam"} ${plural(today.target.days_left, "dia", "dias")}`}`}</span>
          </Link>
        )}
      </div>

      {!today && !failed && <p role="status" className="dashboard-muted mt-5 text-sm">Montando suas tarefas…</p>}
      {failed && <p role="alert" className="mt-5 text-sm">Não foi possível montar as tarefas de hoje. Atualize a página para tentar de novo.</p>}
      {today && today.tasks.length === 0 && (
        <div className="dashboard-empty mt-5 flex items-center gap-3 rounded-xl border p-5">
          <CheckCircle2 className="shrink-0 text-emerald-600" size={22} />
          <p className="text-sm">{today.answered_today > 0 ? "Tudo em dia por hoje. Bom trabalho!" : "Nenhuma tarefa para hoje."}</p>
        </div>
      )}
      {today && today.tasks.length > 0 && (
        <ol className="mt-5 grid gap-3 lg:grid-cols-2">
          {today.tasks.map((task, index) => {
            const { title, reason, href } = describe(task);
            const Icon = ICONS[task.kind];
            return (
              <li key={index} className="dashboard-activity flex flex-wrap items-center gap-3 rounded-xl border p-4 sm:flex-nowrap">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-blue-600 text-white"><Icon size={18} aria-hidden="true" /></span>
                <div className="min-w-0 flex-1 basis-40">
                  <h3 className="break-words text-sm font-semibold">{title}</h3>
                  <p className="dashboard-muted mt-0.5 text-xs">{reason} · {task.minutes} min</p>
                </div>
                <Link href={href} aria-label={`Começar: ${title}`} className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-sm font-semibold !text-white hover:bg-blue-700 max-sm:w-full max-sm:justify-center">Começar <ArrowRight size={15} aria-hidden="true" /></Link>
              </li>
            );
          })}
        </ol>
      )}
      {today && today.tasks.length > 1 && (
        <button type="button" onClick={() => startDay(today.tasks.map((task) => ({ title: describe(task).title, href: describe(task).href, minutes: task.minutes })))} className="mt-4 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-5 text-sm font-bold !text-white hover:bg-emerald-800 max-sm:w-full">
          <Play size={16} aria-hidden="true" /> Começar o dia
        </button>
      )}
      {today && today.left_blocks > 0 && <p className="dashboard-muted mt-3 text-xs">Seu cronograma tem mais {plural(today.left_blocks, "atividade", "atividades")} hoje. <Link href="/study" className="font-semibold underline">Ver cronograma</Link></p>}
      {today && !today.target && today.syllabi_available && (
        <p className="mt-4 text-sm">Vai fazer uma prova? <Link href="/concursos" className="dashboard-text-link font-semibold underline">Escolha seu concurso</Link> para receber tarefas do edital.</p>
      )}
    </section>
  );
}
