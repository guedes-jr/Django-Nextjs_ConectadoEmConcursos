"use client";

import { useEffect, useState } from "react";
import { Copy, MessageCircle } from "lucide-react";
import { getMyReferrals, studyGoal, type MyReferrals } from "@/lib/referrals";

const card = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:p-6";
const muted = "text-sm text-slate-600 dark:text-slate-300";
const STATUS = { studying: "Começou a estudar", qualified: "Concluiu; sua recompensa está a caminho", rewarded: "Recompensa recebida" };

export default function ReferPage() {
  const [data, setData] = useState<MyReferrals | null>(null);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => { getMyReferrals().then(setData).catch(() => setFailed(true)); }, []);

  const link = data?.enabled ? `${window.location.origin}/convite/${data.code}` : "";
  const text = data?.enabled ? `Estou estudando para concursos no Conectado em Concursos. Com o meu convite, você ganha ${data.days} dias do plano ${data.plan}: ${link}` : "";
  async function copy() {
    try { await navigator.clipboard.writeText(link); setMessage("Link copiado."); }
    catch { setMessage("Não foi possível copiar. Selecione o link e copie manualmente."); }
  }

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6 sm:py-9">
        <h1 className="text-3xl font-extrabold tracking-tight">Indique amigos</h1>
        {!data && !failed && <p role="status" className={muted}>Carregando seu convite…</p>}
        {failed && <p role="alert" className={card}>Não foi possível carregar seu convite. Atualize a página para tentar de novo.</p>}
        {data && !data.enabled && <p className={card}>O programa de indicação não está disponível no momento.</p>}
        {data?.enabled && (
          <>
            <section className={`${card} space-y-4`}>
              <h2 className="text-xl font-bold">Vocês dois ganham {data.days} dias do plano {data.plan}</h2>
              <p className={muted}>Seu amigo cria a conta pelo seu link e responde a {studyGoal(data)}. Os dias são somados sozinhos, para os dois. Você pode ganhar até {data.monthly_limit} vezes a cada 30 dias.</p>
              <label className="block text-sm font-semibold">Seu link de convite
                <input readOnly value={link} onFocus={(event) => event.target.select()} className="mt-2 h-11 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 font-normal dark:!border-slate-600 dark:bg-slate-800" />
              </label>
              <div className="flex flex-wrap gap-3">
                <button type="button" onClick={() => void copy()} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-bold !text-white hover:bg-blue-700"><Copy size={17} aria-hidden="true" /> Copiar link</button>
                <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-bold !text-white hover:bg-emerald-800"><MessageCircle size={17} aria-hidden="true" /> Enviar pelo WhatsApp</a>
              </div>
              <p role="status" className={muted}>{message}</p>
            </section>
            <section className={card}>
              <h2 className="text-xl font-bold">Seus convidados</h2>
              {data.invited.length === 0 ? <p className={`mt-2 ${muted}`}>Ninguém entrou pelo seu link ainda.</p> : (
                <ul className="mt-3 divide-y divide-slate-200 dark:divide-slate-700">
                  {data.invited.map((person, index) => <li key={index} className="flex flex-wrap justify-between gap-2 py-3"><span className="font-semibold">{person.name}</span><span className={muted}>{STATUS[person.status]}</span></li>)}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
