"use client";

import { type InputHTMLAttributes, useState } from "react";
import CreditCard3D from "@/components/plans/CreditCard3D";
import { type CardData, brandOf, digits, formatCard, formatCpf, formatExpiry, formatPhone, validCpf } from "@/lib/checkout";

export const control = "mt-1 block h-12 w-full min-w-0 rounded-lg border border-slate-300! bg-transparent px-3 text-base dark:border-slate-500!";
export type Payer = { name: string; cpf: string; phone: string };

export function Input({ label, hint, ...input }: { label: string; hint?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return <div><label className="block text-sm font-medium">{label}<input {...input} className={control} /></label>{hint && <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{hint}</p>}</div>;
}

export function payerProblem(payer: Payer) {
  if (!/\S+\s+\S+/.test(payer.name)) return "Informe nome e sobrenome.";
  if (!validCpf(payer.cpf)) return "Confira o CPF.";
  if (digits(payer.phone).length < 10) return "Informe o telefone com DDD.";
  return "";
}

export function PayerFields({ payer, onChange }: { payer: Payer; onChange: (payer: Payer) => void }) {
  return <>
    <Input label="Nome completo" autoComplete="name" required maxLength={120} value={payer.name} onChange={(event) => onChange({ ...payer, name: event.target.value })} />
    <div className="grid gap-4 sm:grid-cols-2"><Input label="CPF" inputMode="numeric" required placeholder="000.000.000-00" value={payer.cpf} onChange={(event) => onChange({ ...payer, cpf: formatCpf(event.target.value) })} />
      <Input label="Celular com DDD" type="tel" autoComplete="tel-national" required placeholder="(00) 00000-0000" value={payer.phone} onChange={(event) => onChange({ ...payer, phone: formatPhone(event.target.value) })} /></div>
  </>;
}

/** Cartão 3D que vira no CVV. Os dados ficam só no navegador, até irem direto para a Efí. */
export function CardFields({ card, onChange }: { card: CardData; onChange: (card: CardData) => void }) {
  const [flipped, setFlipped] = useState(false);
  return <>
    <CreditCard3D card={card} flipped={flipped} />
    <Input id="cartao-number" label="Número do cartão" inputMode="numeric" autoComplete="cc-number" placeholder="0000 0000 0000 0000" value={card.number} onChange={(event) => onChange({ ...card, number: formatCard(event.target.value) })} />
    <Input id="cartao-name" label="Nome impresso no cartão" autoComplete="cc-name" maxLength={60} value={card.name} onChange={(event) => onChange({ ...card, name: event.target.value })} />
    <div className="grid grid-cols-2 gap-4"><Input id="cartao-expiry" label="Validade" inputMode="numeric" autoComplete="cc-exp" placeholder="MM/AA" value={card.expiry} onChange={(event) => onChange({ ...card, expiry: formatExpiry(event.target.value) })} />
      <Input id="cartao-cvv" label="CVV" type="password" inputMode="numeric" autoComplete="cc-csc" placeholder={brandOf(card.number) === "amex" ? "4 números" : "3 números"} value={card.cvv} onFocus={() => setFlipped(true)} onBlur={() => setFlipped(false)} onChange={(event) => onChange({ ...card, cvv: digits(event.target.value).slice(0, 4) })} /></div>
  </>;
}
