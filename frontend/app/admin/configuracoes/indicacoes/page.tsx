"use client";

import { FormEvent, useEffect, useState } from "react";
import { adminError } from "@/components/admin/useAdminListing";
import { getReferralSettings, saveReferralSettings, type ReferralSettings } from "@/lib/referrals";

const inputClass = "mt-1 block h-11 w-full rounded-lg border bg-transparent px-3";
const FIELDS = [
  ["reward_days", "Dias de recompensa", "Para quem convida e para quem chega.", 90],
  ["questions_required", "Questões que o convidado precisa responder", "Evita contas criadas só para ganhar dias.", 500],
  ["days_required", "Em quantos dias diferentes", "Respostas no mesmo dia contam uma vez.", 30],
  ["monthly_limit", "Limite de recompensas por aluno a cada 30 dias", "O que passar disso fica para depois.", 100],
] as const;

export default function ReferralSettingsPage() {
  const [data, setData] = useState<ReferralSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => { getReferralSettings().then(setData).catch((err) => setError(adminError(err, "Não foi possível carregar as indicações."))); }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!data) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const { enabled, plan, reward_days, questions_required, days_required, monthly_limit } = data;
      setData(await saveReferralSettings({ enabled, plan, reward_days, questions_required, days_required, monthly_limit }));
      setMessage(enabled ? "Programa salvo e ligado para os alunos." : "Programa salvo. Ele está desligado para os alunos.");
    } catch (err) { setError(adminError(err, "Não foi possível salvar as indicações.")); }
    finally { setBusy(false); }
  }

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6">
      <header><h1 className="text-2xl font-bold">Indicações</h1><p className="mt-2 text-sm text-slate-500">Quem convida e quem chega ganham dias de um plano pago. Nada é cobrado.</p></header>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-4 text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">{message}</p>}
      {!data && !error && <p role="status">Carregando indicações…</p>}
      {data && (
        <>
          <dl className="grid gap-3 sm:grid-cols-3">{([["Convidados", data.totals.invited], ["Concluíram", data.totals.qualified], ["Recompensas a quem convidou", data.totals.rewarded]] as const).map(([label, value]) => <div key={label} className="rounded-xl border bg-white p-4 dark:bg-slate-900"><dt className="text-sm text-slate-500">{label}</dt><dd className="text-2xl font-bold">{value}</dd></div>)}</dl>
          <form onSubmit={save} className="space-y-5 rounded-xl border bg-white p-5 dark:bg-slate-900">
            <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={data.enabled} onChange={(event) => setData({ ...data, enabled: event.target.checked })} />Ligar para os alunos</label>
            <label className="block text-sm font-medium">Plano da recompensa<select value={data.plan} onChange={(event) => setData({ ...data, plan: event.target.value })} className={inputClass}>{data.plans.map((plan) => <option key={plan.slug} value={plan.slug}>{plan.name}</option>)}</select></label>
            {FIELDS.map(([key, label, hint, max]) => (
              <label key={key} className="block text-sm font-medium">{label}<input type="number" required min={1} max={max} value={data[key] || ""} onChange={(event) => setData({ ...data, [key]: Number(event.target.value) })} className={inputClass} /><span className="mt-1 block text-xs font-normal text-slate-500">{hint}</span></label>
            ))}
            <button disabled={busy} className="min-h-11 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white disabled:opacity-50">Salvar</button>
          </form>
        </>
      )}
    </main>
  );
}
