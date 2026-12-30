"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { listConcursoSyllabi } from "@/lib/studies";

export function ConcursoSyllabi({ concurso }: { concurso: number }) {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof listConcursoSyllabi>>>([]);
  useEffect(() => {
    let active = true;
    listConcursoSyllabi(concurso).then((data) => { if (active) setRows(data); }).catch(() => { /* A página do concurso continua útil sem o edital. */ });
    return () => { active = false; };
  }, [concurso]);
  if (!rows.length) return null;
  return (
    <section className="space-y-3 rounded-2xl border border-blue-200 bg-blue-50 p-5 text-slate-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-slate-100">
      <h2 className="text-lg font-bold">Estudar para este concurso</h2>
      <p className="text-sm text-slate-600 dark:text-slate-300">Escolha o cargo para ver o edital organizado por assunto.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {rows.map((row) => (
          <Link key={row.id} href={`/concursos/${concurso}/edital/${row.id}`} className="rounded-xl border border-slate-200 bg-white p-4 hover:border-blue-400 dark:border-slate-700 dark:bg-slate-900">
            <span className="block font-semibold">{row.role}</span>
            <span className="text-sm text-slate-500 dark:text-slate-400">{row.disciplines} {row.disciplines === 1 ? "disciplina" : "disciplinas"} · {row.items} {row.items === 1 ? "assunto" : "assuntos"}</span>
            <span className="mt-2 block text-sm font-semibold text-blue-600 dark:text-blue-400">Abrir edital →</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
