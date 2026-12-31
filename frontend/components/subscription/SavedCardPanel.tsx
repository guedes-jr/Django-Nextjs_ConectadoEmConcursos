"use client";

import { type FormEvent, useState } from "react";
import { CreditCard } from "lucide-react";
import { CardFields, PayerFields, payerProblem } from "@/components/plans/CardFields";
import { reasonOf } from "@/components/plans/CheckoutPage";
import { type CardData, brandNames, brandOf, cardProblem, digits, removeCard, tokenizeForLater } from "@/lib/checkout";
import { type Overview, registerCard } from "@/lib/subscription";
import { panel, plain, primary } from "./shared";

const empty: CardData = { number: "", name: "", expiry: "", cvv: "" };

export function SavedCardPanel({ data, onSaved }: { data: Overview; onSaved: (card: Overview["saved_card"], text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [card, setCard] = useState(empty);
  const [payer, setPayer] = useState({ name: data.name, cpf: "", phone: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!data.saved_card && !data.card) return null;

  async function save(event: FormEvent) {
    event.preventDefault();
    const problem = cardProblem(card);
    if (problem) { document.getElementById(`cartao-${problem[0]}`)?.focus(); return setError(problem[1]); }
    const wrong = payerProblem(payer);
    if (wrong) return setError(wrong);
    setBusy(true); setError("");
    try {
      const brand = brandOf(card.number)!;
      let token: string;
      try { token = await tokenizeForLater(data.card!, card, digits(payer.cpf), brand); }
      catch { return setError("Não foi possível validar o cartão. Confira os dados e desative bloqueadores de anúncio nesta página."); }
      const saved = await registerCard({ payment_token: token, brand, last4: digits(card.number).slice(-4), customer: payer });
      setCard(empty); setOpen(false);
      onSaved(saved, "Cartão salvo. Nada foi cobrado.");
    } catch (reason) { setError(reasonOf(reason) || "Não foi possível salvar o cartão."); } finally { setBusy(false); }
  }
  async function forget() {
    setBusy(true); setError("");
    try { await removeCard(); setConfirming(false); onSaved(null, "Cartão removido."); }
    catch { setError("Não foi possível remover o cartão."); } finally { setBusy(false); }
  }

  return <section aria-label="Cartão de crédito" className={panel}>
    <h2 className="text-lg font-bold">Cartão de crédito</h2>
    {data.saved_card ? <p className="mt-3 flex items-center gap-3"><CreditCard aria-hidden className="shrink-0" /><span><strong>{brandNames[data.saved_card.brand]} final {data.saved_card.last4}</strong><span className="block text-sm">Usado só quando você confirmar um pagamento.</span></span></p>
      : <p className="mt-2 text-sm">Salve um cartão para pagar os próximos períodos sem digitar tudo de novo.</p>}
    {!open && <div className="mt-4 flex flex-wrap items-center gap-3">
      {data.card && <button type="button" disabled={busy} onClick={() => { setOpen(true); setConfirming(false); }} className={plain}>{data.saved_card ? "Trocar cartão" : "Adicionar cartão"}</button>}
      {data.saved_card && (confirming ? <><span className="text-sm">Remover este cartão?</span><button type="button" disabled={busy} onClick={() => void forget()} className={plain}>Sim, remover</button><button type="button" disabled={busy} onClick={() => setConfirming(false)} className="min-h-11 px-2 text-sm underline">Não</button></>
        : <button type="button" onClick={() => setConfirming(true)} className="min-h-11 px-2 text-sm underline">Remover cartão</button>)}
    </div>}
    {open && <form noValidate onSubmit={(event) => void save(event)} onChange={() => setError("")} className="mt-5 max-w-lg space-y-4">
      <CardFields card={card} onChange={setCard} />
      <h3 className="pt-2 font-semibold">Titular do cartão</h3>
      <PayerFields payer={payer} onChange={setPayer} />
      <p className="text-sm">O número e o CVV vão direto para a Efí, sem passar pelos nossos servidores. Guardamos a bandeira, os 4 últimos números, um código da Efí e seus dados de pagador, criptografados. Nada é cobrado agora; o banco confere o cartão no primeiro pagamento.</p>
      <div className="flex flex-wrap gap-3"><button disabled={busy} className={primary}>{busy ? "Salvando…" : "Salvar cartão"}</button><button type="button" disabled={busy} onClick={() => { setOpen(false); setCard(empty); setError(""); }} className={plain}>Voltar</button></div>
    </form>}
    {error && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{error}</p>}
  </section>;
}
