"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowRight, Check, X } from "lucide-react";
import { endDay, nextStep, readDay } from "@/lib/day";

/** Barra que acompanha o aluno de uma tarefa à outra depois de "Começar o dia". */
export function DayGuide() {
  const pathname = usePathname();
  const [day, setDay] = useState<ReturnType<typeof readDay>>(null);
  useEffect(() => { setDay(readDay()); }, [pathname]);
  if (!day || pathname === "/lousa" || pathname === "/chatIA") return null;

  const step = day.steps[day.index];
  const next = day.steps[day.index + 1];
  const away = pathname !== step.href.split("?")[0];
  return (
    <section aria-label="Tarefas do dia" className="sticky top-0 z-40 border-b border-blue-200 bg-blue-50 px-4 py-2.5 text-slate-900 dark:border-blue-900 dark:bg-slate-900 dark:text-slate-100">
      <div className="mx-auto flex max-w-7xl items-center gap-2 sm:gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-slate-600 dark:text-slate-300">Tarefa {day.index + 1} de {day.steps.length} · cerca de {step.minutes} min</p>
          <p className="truncate text-sm font-semibold">{step.title}</p>
          {away && <a href={step.href} className="inline-flex min-h-8 items-center text-sm font-semibold text-blue-700 underline dark:text-blue-300">Voltar à tarefa</a>}
        </div>
        <button type="button" onClick={() => nextStep(day)} title={next ? `A seguir: ${next.title}` : undefined} className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-sm font-semibold !text-white hover:bg-blue-700">
          {next ? <>Próxima tarefa <ArrowRight size={16} aria-hidden="true" /></> : <>Concluir o dia <Check size={16} aria-hidden="true" /></>}
        </button>
        <button type="button" onClick={() => { endDay(); setDay(null); }} aria-label="Sair das tarefas do dia" title="Sair das tarefas do dia" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-blue-100 dark:text-slate-300 dark:hover:bg-slate-800"><X size={18} aria-hidden="true" /></button>
      </div>
    </section>
  );
}
