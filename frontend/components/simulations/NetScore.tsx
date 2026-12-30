import { netScore, type SimulationAnswer } from "@/lib/simulations";

type Answer = Pick<SimulationAnswer, "selected_answer" | "is_correct">;

/** Nota no critério da Cebraspe: cada erro anula um acerto. */
export function NetScore({ answers }: { answers: Answer[] }) {
  const { correct, wrong, net } = netScore(answers);
  return (
    <section aria-label="Nota no modo Cebraspe" className="rounded-2xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900">
      <h2 className="text-sm font-bold text-slate-600 dark:text-slate-300">Nota líquida (modo Cebraspe)</h2>
      <p className="mt-1 text-4xl font-extrabold tabular-nums text-slate-900 dark:text-slate-100">{net} <span className="text-lg font-semibold">de {answers.length}</span></p>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
        {correct} {correct === 1 ? "acerto" : "acertos"} − {wrong} {wrong === 1 ? "erro" : "erros"}. Questões em branco não descontam.
      </p>
      {wrong > 0 && <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Se tivesse deixado {wrong === 1 ? "o erro" : "os erros"} em branco, a nota seria {correct}.</p>}
    </section>
  );
}

export function NetScoreBadge({ answers }: { answers: Answer[] }) {
  return <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-200">Cebraspe: nota {netScore(answers).net}</span>;
}
