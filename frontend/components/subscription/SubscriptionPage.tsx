"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { reasonOf } from "@/components/plans/CheckoutPage";
import { CancelDialog } from "@/components/subscription/CancelDialog";
import { ChangePlan } from "@/components/subscription/ChangePlan";
import { PaymentHistory } from "@/components/subscription/PaymentHistory";
import { SavedCardPanel } from "@/components/subscription/SavedCardPanel";
import { type Overview, getOverview, reactivatePlan, unscheduleChange } from "@/lib/subscription";
import { brl, cycleNames, day, panel, plain, primary } from "@/components/subscription/shared";

export default function SubscriptionPage() {
  const router = useRouter(), params = useSearchParams();
  const [data, setData] = useState<Overview | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => { setFailed(false); getOverview().then(setData, () => setFailed(true)); }, []);
  useEffect(load, [load]);

  const apply = (next: Overview, text: string) => {
    setData(next); setMessage(text); setError("");
    window.dispatchEvent(new Event("assinatura-atualizada"));
  };
  async function run(action: () => Promise<Overview>, text: string) {
    setBusy(true); setError(""); setMessage("");
    try { apply(await action(), text); } catch (reason) { setError(reasonOf(reason) || "Não foi possível concluir. Atualize a página e tente de novo."); } finally { setBusy(false); }
  }
  const checkout = (plan: string, cycle: string) => router.push(`/plans/pagamento?plano=${plan}&ciclo=${cycle}`);

  const shell = "min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-50";
  if (!data) return <main className={`${shell} p-6`}>{failed ? <p role="alert">Não foi possível carregar sua assinatura. <button type="button" onClick={load} className="underline">Tentar de novo</button></p> : <p role="status">Carregando assinatura…</p>}</main>;

  const sub = data.subscription;
  const active = Boolean(sub?.access_active && sub.current_period_end), trial = Boolean(sub?.on_trial), paid = active && !trial;
  const mine = paid && (sub!.gateway === "efi" || sub!.gateway === "asaas" || sub!.gateway === "stripe");
  const free = !active && !(sub?.access_active && Number(sub.plan.prices.mensal) > 0);
  const status = trial ? "Teste grátis" : free ? "Plano grátis" : sub!.cancel_at_period_end ? "Cancelada" : "Ativa";
  const following = sub?.next ?? null;
  const days = sub?.current_period_end ? Math.max(0, Math.ceil((new Date(sub.current_period_end).getTime() - Date.now()) / 86400000)) : 0;

  return <main className={shell}><div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-8">
    <h1 className="text-2xl font-extrabold sm:text-3xl">Minha assinatura</h1>
    {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">{error}</p>}
    <p role="status" className={message ? "rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100" : "sr-only"}>{message}</p>

    <section aria-label="Plano atual" className={panel}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-sm text-slate-600 dark:text-slate-400">Plano atual</p><h2 className="text-xl font-bold">{free ? "Grátis" : sub!.plan.name}</h2></div>
        <span className={`rounded-full px-3 py-1 text-sm font-semibold ${status === "Ativa" ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100" : status === "Cancelada" ? "bg-amber-100 text-amber-950 dark:bg-amber-900 dark:text-amber-50" : "bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100"}`}>{status}</span>
      </div>
      {active && <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-3">
        {paid && <div><dt className="text-slate-600 dark:text-slate-400">Período</dt><dd className="font-semibold">{cycleNames[sub!.cycle]}</dd></div>}
        <div><dt className="text-slate-600 dark:text-slate-400">Acesso até</dt><dd className="font-semibold">{day(sub!.current_period_end!)}</dd></div>
        <div><dt className="text-slate-600 dark:text-slate-400">Tempo restante</dt><dd className="font-semibold">{days === 1 ? "1 dia" : `${days} dias`}</dd></div>
      </dl>}
      <p className="mt-4 text-sm">{sub?.cancel_at_period_end && active ? "Você continua com acesso até o fim do período. Depois, volta ao plano grátis e mantém seu histórico de estudos."
        : sub?.gateway === "stripe" && mine ? "Esta assinatura renova automaticamente."
        : paid ? "Nada é cobrado automaticamente. Avisamos nos últimos cinco dias para você decidir se quer renovar."
        : trial ? "Ao terminar o teste, você volta ao plano grátis. Nada será cobrado." : "Assine para liberar todos os recursos."}</p>
      {following && <p className="mt-3 rounded-lg bg-blue-50 p-3 text-sm text-blue-950 dark:bg-blue-950 dark:text-blue-100">{following.starts_at
        ? <>O plano <strong>{following.name}</strong> ({cycleNames[following.cycle].toLowerCase()}) já está pago e começa em {day(following.starts_at)}.</>
        : <>Próximo período: <strong>{following.name}</strong> ({cycleNames[following.cycle].toLowerCase()}). Você paga só quando for renovar. <button type="button" disabled={busy} onClick={() => void run(unscheduleChange, "Troca desfeita. Seu plano continua o mesmo.")} className="min-h-8 font-semibold underline">Desfazer troca</button></>}</p>}
      {data.refund && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">Reembolso de {brl(data.refund.amount)} pedido em {day(data.refund.requested_at)}. Nossa equipe vai processar e o andamento aparece no histórico abaixo.</p>}
      <div className="mt-5 flex flex-wrap gap-3">
        {sub?.can_renew && !sub.cancel_at_period_end && data.enabled && <button type="button" disabled={busy} onClick={() => checkout(following?.plan ?? sub.plan.slug, following?.cycle ?? sub.cycle)} className={primary}>Renovar agora</button>}
        {(free || trial) && <Link href="/plans" className={`${primary} inline-flex items-center`}>Ver planos</Link>}
        {mine && sub!.cancel_at_period_end && sub!.gateway !== "stripe" && <button type="button" disabled={busy} onClick={() => void run(reactivatePlan, "Cancelamento desfeito. Sua assinatura continua ativa.")} className={primary}>Manter minha assinatura</button>}
        {mine && !following?.starts_at && (!sub!.cancel_at_period_end || data.withdrawal) && <button type="button" disabled={busy} onClick={() => setCanceling(true)} className={plain}>{sub!.cancel_at_period_end ? "Pedir reembolso" : "Cancelar assinatura"}</button>}
        {following?.starts_at && data.withdrawal && <button type="button" disabled={busy} onClick={() => setCanceling(true)} className={plain}>Desistir da troca paga</button>}
      </div>
    </section>

    {paid && sub!.gateway === "efi" && !following?.starts_at && <ChangePlan data={data} asked={{ plan: params.get("plano"), cycle: params.get("ciclo") }} onChanged={apply} onPay={checkout} />}
    <SavedCardPanel data={data} onSaved={(card, text) => apply({ ...data, saved_card: card }, text)} />
    <PaymentHistory rows={data.history} />
    {canceling && sub && <CancelDialog data={data} onClose={() => setCanceling(false)} onDone={(next, text) => { setCanceling(false); apply(next, text); }} />}
  </div></main>;
}
