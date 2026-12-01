"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Brain, Clock3, Home, Loader2, Target, Trophy, UserRound, Zap } from "lucide-react";
import { http } from "@/lib/http";
import { AvatarPreset } from "@/components/profile/AvatarPreset";
import { MentalDiagnostic, MentalDuel } from "@/components/mental/MentalExtras";

type Session = { id: number; operation: string; mode: string; level: number; correct: number; wrong: number; streak: number; best_streak: number; xp: number; finished: boolean };
type Summary = { xp: number; correct: number; games: number; records: Record<string, number>; progress: Record<string, { level: number; correct_in_level: number }> };
type Question = { expression: string; hint: string; started_at: string; review: boolean; time_limit: number; remaining_seconds: number | null; deadline: number };
type Result = { correct: boolean; timeout: boolean; xp_gained: number; answer: number | string; steps: Record<string, string>; session: Session };
type Rank = { user_id: number; user__username: string; user__profile__avatar_preset: string; points: number; xp: number };

const operations = [
  ["soma", "Soma", "➕", "Treine somas e ganhe agilidade"], ["subtracao", "Subtração", "➖", "Pratique o raciocínio inverso"],
  ["multiplicacao", "Multiplicação", "✖️", "Domine a multiplicação mental"], ["divisao", "Divisão", "➗", "Encontre o resultado exato"],
  ["sobrevivencia", "Maratona de Cálculo", "🎯", "Uma mistura de desafios"], ["tabuada", "Mestre da Tabuada", "📐", "Pratique a tabuada"],
  ["tabuada_inversa", "Tabuada Inversa", "🧩", "Descubra o número que falta"],
] as const;
const modes = [["tranquilo", "Tranquilo", "Sem limite por conta"], ["velocidade", "Velocidade", "15 segundos por conta"], ["brutal", "Intensivo", "8 segundos por conta"]] as const;
const card = "rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900";

export default function MentalCalculatorPage() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [operation, setOperation] = useState("soma");
  const [mode, setMode] = useState("velocidade");
  const [session, setSession] = useState<Session | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [input, setInput] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [ranking, setRanking] = useState<Rank[]>([]);
  const [tab, setTab] = useState<"home" | "diagnostic" | "ranking">("home");
  const [duel, setDuel] = useState<2 | 3 | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [remaining, setRemaining] = useState(0);
  const [levelUp, setLevelUp] = useState(false);
  const [nextFailed, setNextFailed] = useState(false);
  const timeoutSent = useRef(false);
  const requestInFlight = useRef(false);
  const load = useCallback(async () => { try { const response = await http.get<Summary>("/api/mental/summary/"); setSummary(response.data); } catch { setError("Não foi possível carregar seu progresso."); } }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (tab !== "ranking") return; http.get<Rank[]>("/api/mental/ranking/", { params: { operation, mode } }).then((response) => setRanking(response.data)).catch(() => setError("Não foi possível carregar o ranking.")); }, [tab, operation, mode]);

  async function next(id: number) {
    const response = await http.post<Omit<Question, "deadline">>(`/api/mental/sessions/${id}/question/`);
    timeoutSent.current = false; setQuestion({ ...response.data, deadline: Date.now() + (response.data.remaining_seconds ?? 0) * 1000 }); setResult(null); setInput(""); setError(""); setNextFailed(false);
  }
  async function start() {
    setBusy(true); setError("");
    try { const response = await http.post<Session>("/api/mental/sessions/", { operation, mode }); setSession(response.data); await next(response.data.id); }
    catch { setNextFailed(true); setError("Não foi possível iniciar a próxima conta. Tente novamente."); } finally { setBusy(false); }
  }
  async function submit(learn = false, expired = false) {
    if (!session || !question || requestInFlight.current || (!input.trim() && !learn && !expired)) return;
    if (!learn && !expired && !/^-?\d+(?:[.,]\d+)?$/.test(input.trim())) { setError("Digite um número válido, usando vírgula ou ponto para decimais."); return; }
    requestInFlight.current = true;
    setBusy(true); setError("");
    try { const response = await http.post<Result>(`/api/mental/sessions/${session.id}/answer/`, { answer: input, learn }); setLevelUp(response.data.session.level > session.level); setResult(response.data); setSession(response.data.session); setQuestion(null); void load(); }
    catch { setError("Não foi possível registrar a resposta. Tente novamente."); } finally { requestInFlight.current = false; setBusy(false); }
  }
  async function finish() {
    if (!session || busy) return;
    setBusy(true); try { const response = await http.post<Session>(`/api/mental/sessions/${session.id}/finish/`); setSession(response.data); setQuestion(null); await load(); } catch { setError("Não foi possível encerrar a partida."); } finally { setBusy(false); }
  }
  useEffect(() => {
    if (!question || !session || session.mode === "tranquilo") return;
    const tick = () => setRemaining(Math.max(0, (question.deadline - Date.now()) / 1000));
    tick(); const timer = window.setInterval(tick, 100); return () => window.clearInterval(timer);
  }, [question, session]);
  useEffect(() => {
    if (!question || !session || !question.time_limit || remaining > 0 || timeoutSent.current || busy) return;
    const delay = Math.max(0, question.deadline - Date.now()) + 300;
    const timer = window.setTimeout(() => { timeoutSent.current = true; void submit(false, true); }, delay);
    return () => window.clearTimeout(timer);
  });
  useEffect(() => {
    if (!result?.correct || !session || session.finished) return;
    const timer = window.setTimeout(() => { setBusy(true); void next(session.id).catch(() => { setNextFailed(true); setError("Não foi possível carregar a próxima conta. Tente novamente."); }).finally(() => setBusy(false)); }, levelUp ? 1500 : 700);
    return () => window.clearTimeout(timer);
  }, [result, session, levelUp]);
  const selected = operations.find((item) => item[0] === operation);
  const currentProgress = session ? summary?.progress?.[session.operation] : undefined;
  return <main className="min-h-screen bg-slate-50 px-4 py-7 text-slate-900 dark:bg-slate-950 dark:text-slate-100 sm:px-6">
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-widest text-blue-600 dark:text-blue-400">Treino de raciocínio</p><h1 className="mt-1 text-2xl font-extrabold sm:text-3xl">Cálculo Mental</h1></div>{!session && !duel && <span className="rounded-full bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-200">⚡ {summary?.xp ?? 0} XP</span>}</header>
      {!session && !duel && <nav className="flex flex-wrap items-center gap-1 rounded-2xl bg-[#143ba4] p-2 text-blue-100 shadow-sm dark:bg-slate-900 dark:ring-1 dark:ring-slate-800" aria-label="Navegação de cálculo mental">
        {([{ id: "home", label: "Início", icon: Home }, { id: "diagnostic", label: "Diagnóstico", icon: Brain }, { id: "ranking", label: "Ranking", icon: Trophy }] as const).map(({ id, label, icon: Icon }) => <button key={id} type="button" aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)} className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 ${tab === id ? "bg-amber-300 text-blue-950" : "text-blue-100 hover:bg-white/10 hover:text-white"}`}><Icon size={16} aria-hidden="true" />{label}</button>)}
        <button type="button" onClick={() => { setTab("home"); setOperation("sobrevivencia"); setMode("velocidade"); window.setTimeout(() => document.getElementById("mental-modes")?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" }), 0); }} className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2.5 text-sm font-semibold text-blue-100 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"><Target size={16} aria-hidden="true" /> Maratona</button>
        <Link href="/profile" className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2.5 text-sm font-semibold text-blue-100 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"><UserRound size={16} aria-hidden="true" /> Perfil</Link>
      </nav>}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-200">{error}</p>}
      {!session && !duel && tab === "home" && <>
        <section className="rounded-3xl bg-[#143ba4] p-7 text-white shadow-lg sm:p-9"><div className="flex flex-wrap items-center justify-between gap-6"><div><h2 className="text-2xl font-extrabold">Treine sua mente, conquiste seus objetivos.</h2><p className="mt-2 text-sm text-blue-100">Escolha um desafio e acompanhe sua evolução a cada partida.</p></div><Brain className="h-16 w-16 text-sky-200" /></div><div className="mt-7 grid grid-cols-3 gap-3">{[["XP acumulado", summary?.xp], ["Partidas", summary?.games], ["Acertos", summary?.correct]].map(([label, value]) => <div key={label} className="rounded-xl bg-white/10 p-3"><p className="text-xs text-blue-100">{label}</p><p className="mt-1 text-xl font-bold text-amber-300">{value ?? "—"}</p></div>)}</div></section>
        <section><h2 className="text-xl font-bold">Escolha seu desafio</h2><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Selecione uma modalidade para começar.</p><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{operations.map(([id, name, icon, description]) => <button key={id} type="button" onClick={() => setOperation(id)} aria-pressed={operation === id} className={`${card} p-5 text-left transition hover:-translate-y-0.5 hover:shadow-md ${operation === id ? "ring-2 ring-blue-500" : ""}`}><span className="text-2xl">{icon}</span><h3 className="mt-3 font-bold">{name}</h3><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{description}</p><p className="mt-3 text-xs font-semibold text-blue-600 dark:text-blue-400">{id === "sobrevivencia" ? `Recorde: ${summary?.records[id] ?? 0} acertos` : `Nível ${summary?.progress?.[id]?.level ?? 1}/100 · ${summary?.progress?.[id]?.correct_in_level ?? 0}/5 acertos`}</p></button>)}</div></section>
        <section id="mental-modes" className={`${card} p-5`}><h2 className="font-bold">Modo de jogo · {selected?.[1]}</h2><div className="mt-3 grid gap-2 sm:grid-cols-3">{modes.map(([id, name, desc]) => <button key={id} type="button" onClick={() => setMode(id)} aria-pressed={mode === id} className={`rounded-xl border p-3 text-left transition ${mode === id ? "border-blue-500 bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-200" : "border-slate-200 dark:border-slate-700"}`}><span className="block font-semibold">{name}</span><span className="text-xs opacity-75">{desc}</span></button>)}</div><button type="button" onClick={() => void start()} disabled={busy} className="mt-4 rounded-xl bg-blue-700 px-6 py-3 font-bold text-white transition hover:bg-blue-800 disabled:opacity-60">Começar treino →</button></section>
        <section className={`${card} p-5`}><h2 className="font-bold">Jogue com amigos</h2><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Dispute no mesmo dispositivo. O primeiro a alcançar 10 pontos vence.</p><div className="mt-4 flex flex-wrap gap-3"><button type="button" onClick={() => setDuel(2)} className="rounded-xl bg-blue-50 px-4 py-3 font-semibold text-blue-800 transition hover:bg-blue-100 dark:bg-slate-800 dark:text-blue-200">⚔️ Duelo X1 · 2 jogadores</button><button type="button" onClick={() => setDuel(3)} className="rounded-xl bg-blue-50 px-4 py-3 font-semibold text-blue-800 transition hover:bg-blue-100 dark:bg-slate-800 dark:text-blue-200">⚡ Batalha X3 · 3 jogadores</button></div></section>
      </>}
      {!session && !duel && tab === "diagnostic" && <MentalDiagnostic />}
      {duel && <MentalDuel players={duel} onBack={() => setDuel(null)} />}
      {!session && !duel && tab === "ranking" && <section className={`${card} p-5`}><h2 className="flex items-center gap-2 text-xl font-bold"><Trophy className="text-amber-500" /> Ranking de cálculo</h2><div className="mt-4 flex flex-wrap gap-2"><select aria-label="Modalidade" value={operation} onChange={(e) => setOperation(e.target.value)} className="rounded-lg border border-slate-300 bg-transparent p-2 dark:border-slate-700">{operations.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select><select aria-label="Modo" value={mode} onChange={(e) => setMode(e.target.value)} className="rounded-lg border border-slate-300 bg-transparent p-2 dark:border-slate-700">{modes.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></div><div className="mt-4 space-y-2">{ranking.length ? ranking.map((row, index) => <div key={row.user_id} className="flex items-center gap-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-800"><strong className="w-7 text-slate-500">{index + 1}º</strong><AvatarPreset id={row.user__profile__avatar_preset} className="h-10 w-10" /><span className="flex-1 font-semibold">{row.user__username}</span><span className="text-sm font-bold text-blue-600 dark:text-blue-300">{row.points} acertos</span></div>) : <p className="py-8 text-center text-sm text-slate-500">Nenhuma partida neste ranking ainda.</p>}</div></section>}
      {session && <section className={`${card} mx-auto max-w-2xl p-5 sm:p-8`}><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">{operations.find((item) => item[0] === session.operation)?.[1]} · {modes.find((item) => item[0] === session.mode)?.[1]}</p><h2 className="mt-1 text-xl font-bold">{session.finished ? "Partida concluída" : `Nível ${session.level}`}</h2></div><button type="button" onClick={() => session.finished ? (setSession(null), setResult(null)) : void finish()} className="flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-blue-600"><ArrowLeft size={16} /> {session.finished ? "Voltar" : "Encerrar"}</button></div><div className="mt-5 grid grid-cols-3 gap-2 text-center">{[["Acertos", session.correct], ["Sequência", session.streak], ["XP", session.xp]].map(([label, value]) => <div key={label} className="rounded-xl bg-slate-100 p-3 dark:bg-slate-800"><p className="text-xs text-slate-500 dark:text-slate-400">{label}</p><p className="text-xl font-bold">{value}</p></div>)}</div>
        {question && <><div className="mt-8 text-center">{question.review && <p className="mb-2 text-sm font-semibold text-amber-600 dark:text-amber-400">Questão de revisão</p>}{session.mode !== "tranquilo" && <p className="flex items-center justify-center gap-1 text-sm font-semibold text-blue-600 dark:text-blue-300"><Clock3 size={16} /> {remaining.toFixed(1)}s</p>}<p className="mt-3 text-sm text-slate-500">Qual é o resultado?</p><p className="mt-3 text-4xl font-extrabold sm:text-5xl">{question.expression}</p><p className="mt-3 text-xs text-slate-500">{question.hint}</p></div><form onSubmit={(e) => { e.preventDefault(); void submit(false, Boolean(question.time_limit && remaining <= 0)); }} className="mt-7"><label htmlFor="mental-answer" className="sr-only">Sua resposta</label><input id="mental-answer" type="text" inputMode="decimal" autoFocus value={input} onChange={(e) => setInput(e.target.value)} className="w-full rounded-xl border border-slate-300 bg-transparent p-3 text-center text-2xl font-bold outline-none focus:ring-2 focus:ring-blue-500 dark:border-slate-700" placeholder="?" /><button disabled={busy} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-700 p-3 font-bold text-white transition hover:bg-blue-800 disabled:opacity-60"><Zap size={18} /> Conferir resposta</button></form><button type="button" disabled={busy} onClick={() => void submit(true)} className="mt-4 w-full text-sm font-semibold text-blue-600 dark:text-blue-400">Não sei, quero aprender</button></>}
        {session.operation !== "sobrevivencia" && !session.finished && <div className="mt-6" aria-label={`Progresso do nível: ${currentProgress?.correct_in_level ?? 0} de 5 acertos`}><div className="flex justify-between text-xs font-semibold text-slate-500 dark:text-slate-400"><span>Progresso do nível {session.level}</span><span>{currentProgress?.correct_in_level ?? 0}/5 acertos</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full rounded-full bg-blue-500 transition-all" style={{ width: `${Math.min(100, (currentProgress?.correct_in_level ?? 0) * 20)}%` }} /></div></div>}
        {question && question.time_limit > 0 && <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="progressbar" aria-label="Tempo restante" aria-valuemin={0} aria-valuemax={question.time_limit} aria-valuenow={Math.ceil(remaining)}><div className={`h-full transition-[width] duration-100 ${remaining <= 3 ? "bg-red-500" : "bg-blue-500"}`} style={{ width: `${Math.min(100, remaining / question.time_limit * 100)}%` }} /></div>}
        {!question && !result && nextFailed && !session.finished && <button type="button" disabled={busy} onClick={() => { setBusy(true); void next(session.id).catch(() => setError("Não foi possível carregar a conta. Tente novamente.")).finally(() => setBusy(false)); }} className="mt-5 rounded-xl bg-blue-700 px-5 py-2.5 font-bold text-white disabled:opacity-60">Tentar carregar a conta</button>}
        {result && <div aria-live="polite" className="mt-7 rounded-xl bg-slate-50 p-5 dark:bg-slate-800"><h3 className="font-bold">{result.correct ? `${levelUp ? `Nível ${session.level} desbloqueado! · ` : ""}Acertou! +${result.xp_gained} XP` : result.timeout ? `Tempo esgotado · resposta: ${String(result.answer).replace(".", ",")}` : `Resposta: ${String(result.answer).replace(".", ",")}`}</h3>{!result.correct && Object.entries(result.steps).map(([key, value]) => <p key={key} className="mt-2 text-sm text-slate-600 dark:text-slate-300">{value}</p>)}{!session.finished && (!result.correct || nextFailed) && <button type="button" disabled={busy} onClick={() => { setBusy(true); void next(session.id).catch(() => setError("Não foi possível carregar a próxima conta.")).finally(() => setBusy(false)); }} className="mt-4 rounded-xl bg-blue-700 px-5 py-2.5 font-bold text-white disabled:opacity-60">Próxima conta →</button>}</div>}
        {session.finished && <p className="mt-5 text-sm text-slate-500">{session.correct} acertos · {session.wrong} erros · melhor sequência {session.best_streak}</p>}{busy && <Loader2 className="mx-auto mt-4 h-5 w-5 animate-spin text-blue-600" />}</section>}
    </div>
  </main>;
}
