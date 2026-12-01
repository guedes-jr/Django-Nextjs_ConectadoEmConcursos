"use client";

import { ArrowLeft, Clock3, Loader2, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef } from "react";

type Session = { operation: string; mode: string; level: number; correct: number; wrong: number; streak: number; best_streak: number; xp: number; finished: boolean };
type Question = { expression: string; hint: string; review: boolean; time_limit: number };
type Result = { correct: boolean; timeout: boolean; xp_gained: number; answer: number | string; steps: Record<string, string> };

type Props = {
  session: Session; operationName: string; modeName: string; question: Question | null; result: Result | null;
  input: string; setInput: (value: string) => void; remaining: number; progress: number; levelUp: boolean;
  busy: boolean; nextFailed: boolean; duration: number; durationRemaining: number; customMinutes: string;
  setCustomMinutes: (value: string) => void; setDuration: (minutes: number) => void;
  onSubmit: () => void; onLearn: () => void; onNext: () => void; onFinish: () => void; onBack: () => void;
  soundEnabled: boolean; onToggleSound: () => void; onKeySound: () => void;
  feedback: { xp: number; level: number | null } | null;
};

export function MentalGamePanel(p: Props) {
  const locked = p.busy || !!p.result?.correct;
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (p.question) inputRef.current?.focus(); }, [p.question]);
  const key = (value: string) => {
    p.onKeySound();
    if (value === "⌫") p.setInput(p.input.slice(0, -1));
    else if (value === "," || value === ".") {
      if (!/[.,]/.test(p.input)) p.setInput((p.input || "0") + value);
    } else p.setInput(p.input + value);
  };
  const action = "rounded-xl bg-blue-800 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-blue-900 disabled:opacity-50";
  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <button type="button" onClick={p.session.finished ? p.onBack : p.onFinish} disabled={p.busy} className={action}><ArrowLeft size={15} className="mr-1 inline" />{p.session.finished ? "Voltar" : "Sair"}</button>
      <p className="rounded-full bg-blue-800 px-4 py-2 text-sm font-bold text-white">{p.operationName} · <span className="text-amber-300">{p.modeName}</span> · Nível {p.session.level}</p>
      <button type="button" onClick={p.onToggleSound} aria-label={p.soundEnabled ? "Silenciar efeitos sonoros" : "Ativar efeitos sonoros"} aria-pressed={p.soundEnabled} title={p.soundEnabled ? "Silenciar efeitos sonoros" : "Ativar efeitos sonoros"} className={action}>{p.soundEnabled ? <Volume2 size={18} aria-hidden="true" /> : <VolumeX size={18} aria-hidden="true" />}</button>
    </div>
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,1fr)]">
      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-7">
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
          <span className="rounded-full bg-emerald-100 px-3 py-1 text-emerald-700">✓ {p.session.correct}</span>
          <span className="rounded-full bg-blue-100 px-3 py-1 text-blue-700">⚡ {p.session.xp} XP</span>
          <span className="rounded-full bg-amber-100 px-3 py-1 text-amber-700">Seq: {p.session.streak}</span>
          {p.question && p.question.time_limit > 0 && <span className="ml-auto rounded-full bg-slate-100 px-3 py-1 text-slate-700"><Clock3 size={13} className="mr-1 inline" />{p.remaining.toFixed(1)}s</span>}
        </div>
        {p.session.operation !== "sobrevivencia" && <div className="mt-4"><div className="flex justify-between text-xs font-semibold text-slate-500"><span>Progresso do nível</span><span>{p.progress}/5 · Nível {p.session.level}</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"><div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${Math.min(100, p.progress * 20)}%` }} /></div></div>}
        {p.question && p.question.time_limit > 0 && <div role="progressbar" aria-label="Tempo restante da conta" aria-valuemin={0} aria-valuemax={p.question.time_limit} aria-valuenow={Math.min(p.question.time_limit, Math.ceil(p.remaining))} className="mt-4 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"><div className={`h-full ${p.remaining <= 3 ? "bg-red-500" : "bg-blue-700"}`} style={{ width: `${Math.min(100, p.remaining / p.question.time_limit * 100)}%` }} /></div>}
        {p.question && <form onSubmit={(e) => { e.preventDefault(); p.onSubmit(); }} className="mt-4">
          <div className="relative rounded-2xl border border-slate-200 bg-slate-50 p-5 pt-14 text-center dark:border-slate-700 dark:bg-slate-800 sm:pt-5">
            {p.feedback && <div role="status" className="pointer-events-none absolute right-2 top-2 rounded-xl bg-amber-300 px-3 py-2 text-sm font-extrabold text-blue-950 shadow-md sm:right-4 sm:text-base">{p.feedback.level ? `Nível ${p.feedback.level}!` : "Excelente!"}<span className="ml-2">+{p.feedback.xp} XP</span></div>}
            {p.question.review && <p className="text-xs font-bold text-amber-600">Questão de revisão</p>}
            <p className="text-4xl font-black sm:text-5xl">{p.question.expression}</p>
            <label htmlFor="mental-answer" className="sr-only">Sua resposta</label>
            <input ref={inputRef} id="mental-answer" type="text" inputMode="decimal" autoFocus autoComplete="off" readOnly={locked} value={p.input} onChange={(e) => p.setInput(e.target.value)} placeholder="?" className="mt-4 w-48 max-w-full rounded-xl border-2 border-blue-700 bg-white px-3 py-2 text-center text-2xl font-bold outline-none focus:ring-2 focus:ring-blue-400 dark:bg-slate-900" />
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{p.question.hint}</p>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2" aria-label="Teclado numérico">{["7", "8", "9", "4", "5", "6", "1", "2", "3"].map((value) => <button key={value} type="button" disabled={locked} onClick={() => key(value)} className="rounded-xl bg-slate-100 py-3 text-xl font-extrabold hover:bg-blue-100 disabled:opacity-50 dark:bg-slate-800 dark:hover:bg-slate-700">{value}</button>)}</div>
          <div className="mt-2 grid grid-cols-4 gap-2">{[",", "0", ".", "⌫"].map((value) => <button key={value} type="button" aria-label={value === "⌫" ? "Apagar último caractere" : value} disabled={locked} onClick={() => key(value)} className="rounded-xl bg-slate-100 py-3 text-xl font-extrabold hover:bg-blue-100 disabled:opacity-50 dark:bg-slate-800 dark:hover:bg-slate-700">{value}</button>)}</div>
          <div className="mt-4 grid grid-cols-[auto_1fr] gap-2"><button type="button" onClick={p.onLearn} disabled={locked} className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-700 disabled:opacity-50">? Não sei</button><button disabled={locked || !p.input.trim()} className={action}>Confirmar ✓</button></div>
        </form>}
        {!p.question && !p.result && p.nextFailed && !p.session.finished && <button type="button" onClick={p.onNext} disabled={p.busy} className={`mt-5 ${action}`}>Tentar carregar a conta</button>}
        {p.result && (!p.result.correct || p.nextFailed) && <div aria-live="polite" className="mt-5 rounded-xl bg-slate-50 p-5 dark:bg-slate-800"><h3 className="font-bold">{p.result.correct ? "Acertou!" : `${p.result.timeout ? "Tempo esgotado · " : ""}Resposta: ${String(p.result.answer).replace(".", ",")}`}</h3>{!p.result.correct && Object.entries(p.result.steps).map(([key, value]) => <p key={key} className="mt-2 text-sm text-slate-600 dark:text-slate-300">{value}</p>)}{!p.session.finished && <button type="button" onClick={p.onNext} disabled={p.busy} className={`mt-4 ${action}`}>Próxima conta →</button>}</div>}
        {p.session.finished && <p className="mt-5 text-sm text-slate-500">Partida concluída · {p.session.correct} acertos · {p.session.wrong} erros · melhor sequência {p.session.best_streak}</p>}
        {p.busy && <Loader2 className="mx-auto mt-4 h-5 w-5 animate-spin text-blue-600" />}
      </section>
      <aside className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h2 className="font-extrabold">⏱ Duração do treino</h2><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Defina quanto tempo quer treinar. A contagem começa ao selecionar uma duração.</p>
        <div className="mt-3 flex flex-wrap gap-2">{[0, 1, 3, 5, 10].map((minutes) => <button type="button" key={minutes} disabled={p.session.finished} aria-pressed={p.duration === minutes} onClick={() => p.setDuration(minutes)} className={`rounded-full px-3 py-1.5 text-xs font-bold disabled:opacity-50 ${p.duration === minutes ? "bg-blue-800 text-white" : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"}`}>{minutes ? `${minutes}m` : "Livre"}</button>)}</div>
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); const value = Number(p.customMinutes); if (Number.isInteger(value) && value >= 1 && value <= 180) p.setDuration(value); }}><label htmlFor="mental-duration" className="sr-only">Minutos personalizados</label><input id="mental-duration" type="number" min="1" max="180" step="1" placeholder="Minutos personalizados" value={p.customMinutes} onChange={(e) => p.setCustomMinutes(e.target.value)} disabled={p.session.finished} className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800" /><button disabled={p.session.finished} className={action}>Aplicar</button></form>
        {p.duration > 0 && !p.session.finished && <p role="timer" className="mt-3 text-sm font-bold text-blue-700 dark:text-blue-300">Tempo de treino: {Math.floor(p.durationRemaining / 60)}:{String(p.durationRemaining % 60).padStart(2, "0")}</p>}
        <div className="mt-5 border-t border-slate-200 pt-5 dark:border-slate-700"><h3 className="font-extrabold">🧠 Dica de treino</h3><p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">Travou em alguma conta? Clique em “Não sei” para ver a resolução. A questão poderá voltar para revisão.</p></div>
        {!p.session.finished && <button type="button" disabled={p.busy} onClick={p.onFinish} className="mt-5 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-bold hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800">Encerrar treino e salvar XP</button>}
      </aside>
    </div>
  </div>;
}
