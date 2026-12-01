"use client";

import { useCallback, useEffect, useState } from "react";
import { http } from "@/lib/http";

const names: Record<string, string> = { soma: "Soma", subtracao: "Subtração", multiplicacao: "Multiplicação", divisao: "Divisão", tabuada: "Tabuada", tabuada_inversa: "Tabuada inversa" };
type Diagnostic = { total: number; average_seconds: number | null; pending: number; mastered: number; performance: { operation: string; correct: number; wrong: number; learn: number; rate: number | null; status: string }[] };

export function MentalDiagnostic() {
  const [data, setData] = useState<Diagnostic | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => { let active = true; http.get<Diagnostic>("/api/mental/diagnostic/").then((response) => { if (active) setData(response.data); }).catch(() => { if (active) setError(true); }); return () => { active = false; }; }, []);
  if (error) return <p role="alert" className="text-sm text-red-600">Não foi possível carregar o diagnóstico.</p>;
  if (!data) return <p className="text-sm text-slate-500">Carregando diagnóstico…</p>;
  const weakest = data.performance.filter((item) => item.rate !== null).sort((a, b) => (a.rate ?? 0) - (b.rate ?? 0))[0];
  return <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"><h2 className="text-xl font-bold">Diagnóstico da base matemática</h2><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Seu desempenho por operação, incluindo contas em que você pediu ajuda.</p><div className="mt-5 grid gap-3 sm:grid-cols-3">{[["Contas respondidas", data.total], ["Aguardando revisão", data.pending], ["Contas dominadas", data.mastered]].map(([label, value]) => <div key={label} className="rounded-xl bg-slate-50 p-4 dark:bg-slate-800"><p className="text-xs text-slate-500 dark:text-slate-400">{label}</p><p className="mt-1 text-xl font-bold">{value}</p></div>)}</div><div className="mt-5 grid gap-3 sm:grid-cols-2">{data.performance.map((item) => <div key={item.operation} className="rounded-xl border border-slate-200 p-4 dark:border-slate-700"><div className="flex justify-between gap-2"><strong>{names[item.operation]}</strong><span className="text-sm font-semibold text-blue-600 dark:text-blue-300">{item.rate === null ? "—" : `${item.rate}%`}</span></div><div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700"><div className="h-full rounded-full bg-blue-500 transition-all" style={{ width: `${item.rate ?? 0}%` }} /></div><p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{item.status} · {item.correct} acertos · {item.wrong} erros · {item.learn} pedidos de ajuda</p></div>)}</div><p className="mt-5 text-sm text-slate-600 dark:text-slate-300">{weakest ? `Continue praticando ${names[weakest.operation]} para fortalecer sua base.` : "Comece por soma ou tabuada e use ‘Não sei’ sempre que precisar de uma explicação."} {data.pending > 0 && `${data.pending} conta(s) voltarão nas próximas partidas para revisão.`}</p></section>;
}

type DuelQuestion = { expression: string; answer: number; options: number[] };
function generateDuel(): DuelQuestion {
  const random = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min;
  const op = random(0, 2); let a = random(3, 20); let b = random(2, 16);
  if (op === 1 && b > a) [a, b] = [b, a];
  if (op === 2) { a = random(2, 12); b = random(2, 12); }
  const answer = op === 0 ? a + b : op === 1 ? a - b : a * b;
  const options = new Set([answer]);
  while (options.size < 3) { const value = answer + random(-4, 4); if (value >= 0) options.add(value); }
  return { expression: `${a} ${["+", "−", "×"][op]} ${b}`, answer, options: Array.from(options).sort(() => Math.random() - 0.5) };
}

export function MentalDuel({ players, onBack }: { players: 2 | 3; onBack: () => void }) {
  const [question, setQuestion] = useState<DuelQuestion | null>(null);
  const [scores, setScores] = useState([0, 0, 0]);
  const [winner, setWinner] = useState<number | null>(null);
  const [message, setMessage] = useState("Quem acertar primeiro ganha um ponto!");
  useEffect(() => { setQuestion(generateDuel()); }, []);
  const respond = useCallback((player: number, answer: number) => {
    if (!question || winner !== null) return;
    if (answer !== question.answer) { setMessage(`Jogador ${player + 1} errou. Continuem tentando!`); return; }
    const next = [...scores]; next[player] += 1; setScores(next);
    if (next[player] >= 10) { setWinner(player); setMessage(`Jogador ${player + 1} venceu a disputa!`); }
    else { setMessage(`Jogador ${player + 1} pontuou!`); setQuestion(generateDuel()); }
  }, [question, scores, winner]);
  return <section className="space-y-4"><div className="flex items-center justify-between"><h2 className="text-xl font-bold">{players === 2 ? "⚔️ Duelo X1" : "⚡ Batalha Tripla X3"}</h2><button type="button" onClick={onBack} className="text-sm font-semibold text-blue-600 dark:text-blue-400">← Voltar</button></div><div className="rounded-3xl bg-[#143ba4] p-8 text-center text-white"><p className="text-xs font-bold uppercase tracking-wider text-amber-300">Primeiro a 10 pontos vence</p><p className="my-5 text-4xl font-black">{question?.expression ?? "…"} = ?</p><p aria-live="polite" className="text-sm text-blue-100">{message}</p>{winner !== null && <button type="button" onClick={() => { setScores([0, 0, 0]); setWinner(null); setQuestion(generateDuel()); setMessage("Nova partida iniciada!"); }} className="mt-5 rounded-xl bg-amber-300 px-5 py-2 font-bold text-blue-950">Jogar revanche</button>}</div><div className={`grid gap-4 ${players === 3 ? "md:grid-cols-3" : "sm:grid-cols-2"}`}>{Array.from({ length: players }, (_, i) => <div key={i} className="rounded-2xl border border-slate-200 bg-white p-5 text-center dark:border-slate-800 dark:bg-slate-900"><p className="font-bold">Jogador {i + 1}</p><p className="my-3 text-3xl font-extrabold text-blue-600 dark:text-blue-400">{scores[i]} pts</p><div className="grid grid-cols-3 gap-2">{question?.options.map((option) => <button key={option} type="button" disabled={winner !== null} onClick={() => respond(i, option)} className="rounded-xl bg-blue-50 py-3 font-bold text-blue-800 transition hover:bg-blue-100 disabled:opacity-50 dark:bg-slate-800 dark:text-blue-200 dark:hover:bg-slate-700">{option}</button>)}</div></div>)}</div><p className="text-center text-xs text-slate-500">Disputa local no mesmo dispositivo. Os pontos do duelo não entram no ranking individual.</p></section>;
}
