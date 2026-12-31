"use client";

import { useState } from "react";
import { reasonOf } from "@/components/plans/CheckoutPage";
import { type Overview, scheduleChange } from "@/lib/subscription";
import type { BillingCycle } from "@/types/plans";
import { brl, cycleNames, day, panel, plain, primary } from "./shared";

export function ChangePlan({ data, asked, onChanged, onPay }: {
  data: Overview; asked: { plan: string | null; cycle: string | null };
  onChanged: (next: Overview, text: string) => void; onPay: (plan: string, cycle: BillingCycle) => void;
}) {
  const sub = data.subscription!;
  const wanted = data.options.find((item) => item.plan === asked.plan && item.cycle === asked.cycle);
  const [cycle, setCycle] = useState<BillingCycle>(wanted?.cycle ?? sub.cycle);
  const [plan, setPlan] = useState(wanted?.plan ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const rows = data.options.filter((item) => item.cycle === cycle);
  const choice = rows.find((item) => item.plan === plan && !item.current);
  const upgrade = choice?.now?.kind === "upgrade" && data.enabled ? choice.now : null;

  async function schedule() {
    setBusy(true); setError("");
    try {
      onChanged(await scheduleChange(choice!.plan, cycle), `Troca agendada: ${choice!.name} a partir de ${day(sub.current_period_end!)}.`);
      setPlan("");
    } catch (reason) { setError(reasonOf(reason) || "Não foi possível agendar a troca."); } finally { setBusy(false); }
  }

  return <section aria-label="Trocar de plano" className={panel}>
    <h2 className="text-lg font-bold">Trocar de plano</h2>
    <p className="mt-1 text-sm">Para um plano maior, a troca vale na hora e o que você não usou vira desconto. Para um menor, ela vale no próximo período.</p>
    <fieldset className="mt-4"><legend className="text-sm font-medium">Período</legend><div className="mt-2 flex flex-wrap gap-2">{(Object.keys(cycleNames) as BillingCycle[]).filter((key) => data.options.some((item) => item.cycle === key)).map((key) =>
      <label key={key} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-slate-300! px-4 dark:border-slate-600! text-sm font-semibold has-checked:border-blue-600! dark:has-checked:border-blue-400! has-checked:bg-blue-50 dark:has-checked:bg-blue-950"><input type="radio" name="periodo" checked={cycle === key} onChange={() => setCycle(key)} />{cycleNames[key]}</label>)}</div></fieldset>
    <fieldset className="mt-4"><legend className="text-sm font-medium">Plano</legend><div className="mt-2 grid gap-3 sm:grid-cols-2">{rows.map((item) =>
      <label key={item.plan} className={`flex items-center gap-3 rounded-xl border border-slate-300! p-4 dark:border-slate-600! has-checked:border-blue-600! dark:has-checked:border-blue-400! has-checked:bg-blue-50 dark:has-checked:bg-blue-950 ${item.current ? "opacity-70" : "cursor-pointer"}`}><input type="radio" name="novo-plano" disabled={item.current} checked={plan === item.plan && !item.current} onChange={() => setPlan(item.plan)} /><span><strong className="block">{item.name}</strong><span className="text-sm">{brl(item.price)}{item.current ? " · plano atual" : ""}</span></span></label>)}</div></fieldset>
    {choice && <div className="mt-5 rounded-xl bg-slate-100 p-4 text-sm dark:bg-slate-800">
      {upgrade && <><p className="font-semibold">Trocar agora por {brl(upgrade.amount)}</p><p className="mt-1">{brl(choice.price)} menos {brl(upgrade.credit)} do que você ainda não usou. Um novo período começa no dia do pagamento.</p></>}
      {choice.schedule && <p className={upgrade ? "mt-3" : ""}>{upgrade ? "Se preferir, agende" : "A troca pode ser agendada"} para {day(sub.current_period_end!)}. Seu plano atual continua até lá e nada é cobrado agora.</p>}
      <div className="mt-4 flex flex-wrap gap-3">
        {upgrade && <button type="button" disabled={busy} onClick={() => onPay(choice.plan, cycle)} className={primary}>Trocar agora</button>}
        {choice.schedule && <button type="button" disabled={busy} onClick={() => void schedule()} className={upgrade ? plain : primary}>Agendar troca</button>}
      </div>
    </div>}
    {error && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{error}</p>}
  </section>;
}
