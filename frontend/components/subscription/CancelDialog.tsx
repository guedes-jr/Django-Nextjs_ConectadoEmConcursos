"use client";

import { useState } from "react";
import { reasonOf } from "@/components/plans/CheckoutPage";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { type Overview, type Reason, cancelPlan, reasons } from "@/lib/subscription";
import { brl, day, plain, primary } from "./shared";

export function CancelDialog({ data, onClose, onDone }: { data: Overview; onClose: () => void; onDone: (next: Overview, text: string) => void }) {
  const sub = data.subscription!, refund = data.withdrawal;
  // Já cancelada, ou com a troca paga: só resta a opção com reembolso.
  const onlyRefund = sub.cancel_at_period_end || Boolean(sub.next?.starts_at);
  const [step, setStep] = useState<"when" | "reason">("when");
  const [when, setWhen] = useState<"end" | "now">(onlyRefund ? "now" : "end");
  const [reason, setReason] = useState<Reason | "">("");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const until = day(sub.current_period_end!);
  const after = refund?.returns_to_previous ? "Seu plano anterior volta a valer." : "Seu acesso pago termina agora.";

  async function confirm() {
    setBusy(true); setError("");
    try {
      const next = await cancelPlan({ when, reason, comment });
      onDone(next, when === "now" ? `Pedido de reembolso de ${brl(refund!.amount)} registrado. ${after}` : `Assinatura cancelada. Seu acesso continua até ${until}.`);
    } catch (problem) { setError(reasonOf(problem) || "Não foi possível cancelar. Atualize a página e tente de novo."); } finally { setBusy(false); }
  }
  const option = "flex cursor-pointer items-start gap-3 rounded-xl border border-slate-300! p-4 dark:border-slate-600! text-left has-checked:border-blue-600! dark:has-checked:border-blue-400! has-checked:bg-blue-50 dark:has-checked:bg-blue-950";

  return <Dialog open onOpenChange={(value) => { if (!value && !busy) onClose(); }}><DialogContent className="max-h-[92vh] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-50">
    <DialogHeader><DialogTitle>{onlyRefund ? "Pedir reembolso" : "Cancelar assinatura"}</DialogTitle><DialogDescription className="text-slate-600 dark:text-slate-300">{step === "when" ? "Escolha como quer encerrar." : "Última etapa. O motivo é opcional."}</DialogDescription></DialogHeader>
    {step === "when" ? <div className="space-y-3">
      {!onlyRefund && <label className={option}><input type="radio" name="quando" className="mt-1" checked={when === "end"} onChange={() => setWhen("end")} /><span className="text-sm"><strong className="block text-base">No fim do período</strong>Você usa o plano até {until} e pode mudar de ideia até lá.</span></label>}
      {refund && <label className={option}><input type="radio" name="quando" className="mt-1" checked={when === "now"} onChange={() => setWhen("now")} /><span className="text-sm"><strong className="block text-base">Agora, com reembolso de {brl(refund.amount)}</strong>{after} Disponível até {day(refund.until)}, 7 dias após a compra.</span></label>}
    </div> : <div className="space-y-4">
      <label className="block text-sm font-medium">Por que você está cancelando?<select value={reason} onChange={(event) => setReason(event.target.value as Reason | "")} className="mt-1 block h-12 w-full rounded-lg border border-slate-300! bg-white px-3 text-base dark:border-slate-500! dark:bg-slate-900"><option value="">Prefiro não dizer</option>{Object.entries(reasons).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label className="block text-sm font-medium">Quer contar mais?<textarea rows={3} maxLength={500} value={comment} onChange={(event) => setComment(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300! bg-transparent p-3 text-base dark:border-slate-500!" /></label>
      <p className="text-sm">{when === "now" ? `${after} Vamos devolver ${brl(refund!.amount)} pela mesma forma de pagamento, depois de conferir o pedido.` : `Seu acesso continua até ${until}. Depois, você volta ao plano grátis e mantém seu histórico de estudos.`}</p>
    </div>}
    {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
    <div className="flex flex-wrap justify-end gap-3">
      <button type="button" disabled={busy} onClick={step === "when" ? onClose : () => setStep("when")} className={plain}>{step === "when" ? "Manter assinatura" : "Voltar"}</button>
      <button type="button" disabled={busy} onClick={step === "when" ? () => setStep("reason") : () => void confirm()} className={primary}>{busy ? "Enviando…" : step === "when" ? "Continuar" : "Confirmar cancelamento"}</button>
    </div>
  </DialogContent></Dialog>;
}
