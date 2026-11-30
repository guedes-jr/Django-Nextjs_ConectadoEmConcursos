"use client";

import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Delete, Flame, RotateCcw, Sparkles, Trophy, Zap } from "lucide-react";

type Operation = "+" | "−" | "×" | "÷";
type Challenge = { left: number; right: number; operation: Operation; answer: number };
type Progress = { xp: number; bestStreak: number; streak: number; solved: number };

const STORAGE_KEY = "conectado-calculadora-mental-v1";
const emptyProgress: Progress = { xp: 0, bestStreak: 0, streak: 0, solved: 0 };

function randomInt(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function createChallenge(): Challenge {
  const operations: Operation[] = ["+", "−", "×", "÷"];
  const operation = operations[randomInt(0, operations.length - 1)];
  if (operation === "+") {
    const left = randomInt(12, 99);
    const right = randomInt(11, 99);
    return { left, right, operation, answer: left + right };
  }
  if (operation === "−") {
    const first = randomInt(25, 120);
    const second = randomInt(5, first - 1);
    return { left: first, right: second, operation, answer: first - second };
  }
  if (operation === "×") {
    const left = randomInt(2, 12);
    const right = randomInt(2, 15);
    return { left, right, operation, answer: left * right };
  }
  const right = randomInt(2, 12);
  const answer = randomInt(2, 15);
  return { left: right * answer, right, operation, answer };
}

export default function MentalCalculatorPage() {
  const [challenge, setChallenge] = useState<Challenge>(() => createChallenge());
  const [input, setInput] = useState("");
  const [progress, setProgress] = useState<Progress>(emptyProgress);
  const [feedback, setFeedback] = useState("Resolva a conta e ganhe XP.");
  const [feedbackKind, setFeedbackKind] = useState<"idle" | "right" | "wrong">("idle");
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) setProgress({ ...emptyProgress, ...JSON.parse(saved) });
    } catch {
      // A ferramenta continua funcionando mesmo sem acesso ao armazenamento local.
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress)); } catch { /* ignore */ }
  }, [hydrated, progress]);

  const nextChallenge = useCallback(() => {
    setChallenge(createChallenge());
    setInput("");
    setFeedbackKind("idle");
    setFeedback("Resolva a conta e ganhe XP.");
  }, []);

  const submit = useCallback(() => {
    if (!input || feedbackKind === "right") return;
    if (Number(input) === challenge.answer) {
      const combo = progress.streak + 1;
      const gained = 10 + Math.min(combo - 1, 10) * 2;
      setProgress((current) => ({
        xp: current.xp + gained,
        streak: current.streak + 1,
        bestStreak: Math.max(current.bestStreak, current.streak + 1),
        solved: current.solved + 1,
      }));
      setFeedbackKind("right");
      setFeedback(`Acertou! +${gained} XP${combo >= 3 ? ` · combo x${combo}` : ""}`);
      window.setTimeout(nextChallenge, 650);
    } else {
      setProgress((current) => ({ ...current, streak: 0 }));
      setFeedbackKind("wrong");
      setFeedback("Quase! Tente outra vez — sua sequência recomeça.");
      setInput("");
    }
  }, [challenge.answer, feedbackKind, input, nextChallenge, progress.streak]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (/^\d$/.test(event.key)) setInput((current) => current.length < 6 ? current + event.key : current);
      if (event.key === "Backspace") setInput((current) => current.slice(0, -1));
      if (event.key === "Enter") submit();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [submit]);

  const level = Math.floor(progress.xp / 250) + 1;
  const xpIntoLevel = progress.xp % 250;
  const pad = (value: string) => setInput((current) => current.length < 6 ? current + value : current);

  return (
    <main className="min-h-[calc(100dvh-64px)] overflow-hidden bg-[#160b3d] px-4 py-7 text-white sm:px-6 sm:py-10">
      <div className="pointer-events-none fixed inset-0 opacity-70 [background-image:radial-gradient(circle_at_15%_22%,rgba(115,96,255,.28),transparent_18rem),radial-gradient(circle_at_88%_75%,rgba(53,221,164,.16),transparent_20rem)]" />
      <div className="relative mx-auto max-w-xl">
        <div className="mb-7 flex items-center justify-between gap-4">
          <div><p className="flex items-center gap-2 text-xs font-black uppercase tracking-[.18em] text-violet-200"><Sparkles size={15} /> Utilitários</p><h1 className="mt-1 text-2xl font-black tracking-tight sm:text-3xl">Calculadora mental</h1></div>
          <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-2 text-right shadow-lg backdrop-blur"><p className="text-[10px] font-bold uppercase tracking-wider text-violet-200">Nível</p><p className="text-xl font-black text-amber-300">{level}</p></div>
        </div>

        <section className="rounded-[2rem] border border-violet-300/20 bg-[#241150]/90 p-5 shadow-2xl shadow-black/30 backdrop-blur sm:p-7">
          <div className="grid grid-cols-3 gap-3">
            <Stat icon={<Zap size={18} />} label="XP total" value={progress.xp.toLocaleString("pt-BR")} tone="text-amber-300" />
            <Stat icon={<Flame size={18} />} label="Sequência" value={String(progress.streak)} tone="text-orange-300" />
            <Stat icon={<Trophy size={18} />} label="Recorde" value={String(progress.bestStreak)} tone="text-emerald-300" />
          </div>
          <div className="mt-5"><div className="mb-2 flex justify-between text-xs font-bold text-violet-200"><span>{xpIntoLevel} / 250 XP</span><span>próximo nível</span></div><div className="h-3 overflow-hidden rounded-full bg-[#12072e] p-0.5"><div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-lime-300 transition-all duration-500" style={{ width: `${(xpIntoLevel / 250) * 100}%` }} /></div></div>

          <div className="my-8 text-center"><p className="text-xs font-bold uppercase tracking-[.2em] text-violet-300">Qual é o resultado?</p><p className="mt-3 text-5xl font-black tracking-tight text-white drop-shadow-[0_5px_0_rgba(0,0,0,.2)] sm:text-6xl">{challenge.left} {challenge.operation} {challenge.right}</p></div>
          <div aria-live="polite" className={`min-h-16 rounded-2xl border px-4 py-3 text-center ${feedbackKind === "right" ? "border-emerald-300/50 bg-emerald-400/15 text-emerald-200" : feedbackKind === "wrong" ? "border-rose-300/50 bg-rose-400/15 text-rose-100" : "border-violet-300/20 bg-[#160b3d] text-violet-200"}`}><p className="text-2xl font-black tracking-wider text-white">{input || "?"}</p><p className="mt-0.5 text-xs font-semibold">{feedback}</p></div>

          <div className="mt-5 grid grid-cols-3 gap-2.5">{["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((number) => <Key key={number} onClick={() => pad(number)}>{number}</Key>)}<Key onClick={() => setInput("")} label="Limpar">C</Key><Key onClick={() => pad("0")}>0</Key><Key onClick={() => setInput((current) => current.slice(0, -1))} label="Apagar"><Delete size={20} /></Key></div>
          <button type="button" onClick={submit} className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-b from-emerald-300 to-emerald-500 px-5 py-4 text-base font-black text-emerald-950 shadow-[0_5px_0_#159b62] transition hover:brightness-110 active:translate-y-0.5 active:shadow-[0_2px_0_#159b62]"><Zap size={19} fill="currentColor" /> Conferir resposta</button>
          <div className="mt-5 flex items-center justify-between text-xs text-violet-300"><span>{progress.solved} contas resolvidas</span><button type="button" onClick={nextChallenge} className="flex items-center gap-1 font-bold transition hover:text-white"><RotateCcw size={14} /> Pular conta</button></div>
        </section>
      </div>
    </main>
  );
}

function Stat({ icon, label, value, tone }: { icon: ReactNode; label: string; value: string; tone: string }) {
  return <div className="rounded-2xl border border-white/10 bg-[#190c3d] p-3"><div className={`mb-2 ${tone}`}>{icon}</div><p className="text-lg font-black leading-none">{value}</p><p className="mt-1 text-[10px] font-bold uppercase tracking-wide text-violet-300">{label}</p></div>;
}

function Key({ children, onClick, label }: { children: ReactNode; onClick: () => void; label?: string }) {
  return <button type="button" aria-label={label} onClick={onClick} className="grid h-14 place-items-center rounded-xl border border-violet-300/20 bg-[#321a67] text-lg font-black shadow-[0_3px_0_#180b3b] transition hover:bg-[#43237e] active:translate-y-0.5 active:shadow-none">{children}</button>;
}
